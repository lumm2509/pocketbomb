package core

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/tools/dbutils"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
)

const (
	websiteSearchMaxLength = 200
	websiteSearchMaxWords  = 6
	websiteSearchMaxFields = 8

	// websiteEmbedTimeout is lower than the render one to have time for the search by text.
	websiteEmbedTimeout = 2 * time.Second
	websiteEmbedCache   = 24 * time.Hour

	// websiteSimilarVectors is the max number of vectors of the source record that are compared.
	websiteSimilarVectors = 8
)

// newWebsiteSearchTag returns the {% search 'collection', query: request.query.q %} tag.
func newWebsiteSearchTag() *theme.Tag {
	return &theme.Tag{
		Name:        "search",
		Description: "Records found by their meaning (if the collection has vectors) or by their text: search.items",
		Argument:    "collection",
		Options: []theme.TagOption{
			{Name: "query", Description: "Searched text.", Required: true},
			{Name: "fields", Description: "Comma separated fields of the search by text."},
			{Name: "guests", Description: "true to allow the guests to search by meaning. Each new search is a paid request."},
			websiteOptionFilter, websiteOptionExpand, websiteOptionLimit, websiteOptionAs,
		},
		Placeholders: websiteOptionFilter.Name,
		Render:       renderWebsiteSearch,
	}
}

func renderWebsiteSearch(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	s := websiteSearch{Query: newWebsiteTagQuery(call), Text: strings.TrimSpace(call.Text("query")), Fields: call.Text("fields")}
	s.Guests, _ = call.Option("guests").(bool)

	list := &websiteList{}
	if s.Text != "" {
		var err error
		if list, err = r.cached(s, func() (*websiteList, error) { return r.search(s) }); err != nil {
			return err
		}
	}
	call.SetResult(map[string]any{
		"items": call.Records(list.records), "terms": s.Text, "performed": s.Text != "", "semantic": list.semantic,
	})
	return nil
}

// newWebsiteSimilarTag returns the {% similar record %} tag.
func newWebsiteSimilarTag() *theme.Tag {
	return &theme.Tag{
		Name:        "similar",
		Description: "Records with a similar meaning, that must have vectors: similar.items",
		Argument:    "record",
		Options: []theme.TagOption{
			{Name: "collection", Description: "Collection to search in (the one of the record by default)."},
			websiteOptionFilter, websiteOptionExpand, websiteOptionLimit, websiteOptionAs,
		},
		Placeholders: websiteOptionFilter.Name,
		Render:       renderWebsiteSimilar,
	}
}

func renderWebsiteSimilar(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	record, _ := call.Argument().(map[string]any)
	sourceId, sourceCollection := theme.Text(record["id"]), theme.Text(record["collectionId"])

	q := newWebsiteTagQuery(call)
	if q.Collection = call.Text("collection"); q.Collection == "" {
		q.Collection = sourceCollection
	}

	list := &websiteList{}
	if sourceId != "" && sourceCollection != "" { // e.g. an empty relation
		var err error
		list, err = r.cached([]any{"similar", q, sourceCollection, sourceId}, func() (*websiteList, error) {
			return r.similar(q, sourceCollection, sourceId)
		})
		if err != nil {
			return err
		}
	}
	call.SetResult(map[string]any{"items": call.Records(list.records)})
	return nil
}

// -------------------------------------------------------------------

// websiteSearch is a search of the records of a query.
type websiteSearch struct {
	Query  websiteQuery
	Text   string
	Fields string // comma separated, for the search by text
	Guests bool   // aka. they can also search by meaning
}

func (r *websiteRender) search(s websiteSearch) (*websiteList, error) {
	if runes := []rune(s.Text); len(runes) > websiteSearchMaxLength {
		s.Text = string(runes[:websiteSearchMaxLength])
	}

	matches, ok, err := r.searchByMeaning(s)
	if err != nil {
		return nil, err
	}
	if ok {
		list, err := r.findMatches(s.Query, matches)
		if err == nil {
			list.semantic = true
		}
		return list, err
	}

	return r.searchByText(s)
}

// findMatches returns the records of the matches, the closest first.
func (r *websiteRender) findMatches(q websiteQuery, matches []*VectorMatch) (*websiteList, error) {
	if len(matches) == 0 {
		return &websiteList{}, nil
	}

	positions := make(map[string]int, len(matches))
	q.Ids = make([]string, len(matches))
	for i, m := range matches {
		q.Ids[i] = m.RecordId
		positions[m.RecordId] = i
	}
	q.Limit = len(q.Ids)

	list, err := r.find(q)
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(list.records, func(a, b map[string]any) int {
		return positions[theme.Text(a["id"])] - positions[theme.Text(b["id"])]
	})

	return list, nil
}

// searchByText returns the records that have all words in any of the fields.
func (r *websiteRender) searchByText(s websiteSearch) (*websiteList, error) {
	collection, err := r.website.app.FindCachedCollectionByNameOrId(s.Query.Collection)
	if err != nil {
		return nil, s.Query.fail(errors.New("doesn't exist"))
	}

	fields := websiteSearchFields(collection, s.Fields)
	if len(fields) == 0 {
		return nil, s.Query.fail(errors.New("doesn't have text fields to search in"))
	}

	// the wildcards would change how the values are compared
	words := strings.Fields(strings.ReplaceAll(s.Text, "%", " "))
	words = words[:min(len(words), websiteSearchMaxWords)]
	if len(words) == 0 {
		return &websiteList{}, nil
	}

	conditions, params := make([]string, len(words)), dbx.Params{}
	for i, word := range words {
		name := "word" + strconv.Itoa(i)
		params[name] = word
		options := make([]string, len(fields))
		for j, field := range fields {
			options[j] = field + " ~ {:" + name + "}"
		}
		conditions[i] = "(" + strings.Join(options, " || ") + ")"
	}

	q := s.Query
	q.Search, q.SearchParams = strings.Join(conditions, " && "), params

	return r.find(q)
}

// websiteSearchFields returns the provided comma separated fields, by default the visible text ones.
func websiteSearchFields(collection *Collection, names string) []string {
	fields := []string{}
	if names != "" {
		for name := range strings.SplitSeq(names, ",") {
			fields = append(fields, strings.TrimSpace(name))
		}
	} else {
		for _, f := range collection.Fields {
			if !f.GetHidden() && f.GetName() != FieldNameId && (f.Type() == FieldTypeText || f.Type() == FieldTypeEditor) {
				fields = append(fields, f.GetName())
			}
		}
	}
	return fields[:min(len(fields), websiteSearchMaxFields)]
}

// searchByMeaning returns false if the search must be by text, e.g. because the visitor isn't allowed to make paid requests.
func (r *websiteRender) searchByMeaning(s websiteSearch) ([]*VectorMatch, bool, error) {
	app := r.website.app

	if r.visit.Allow == nil || (r.visit.Info.Auth == nil && !s.Guests) {
		return nil, false, nil
	}

	collection, allowed, err := r.allowedIds(s.Query)
	if err != nil {
		return nil, false, err
	}

	exists := 0
	err = app.ConcurrentDB().Select("(1)").From(VectorsTableName).
		AndWhere(dbx.HashExp{"collection": collection.Id}).Limit(1).WithContext(r.ctx).Row(&exists)
	if err != nil || exists == 0 {
		return nil, false, r.ctx.Err()
	}

	embedded, err := r.website.embedText(r.ctx, s.Text, func() bool { return r.visit.allows(WebsiteLimitSearch, collection) })
	if err != nil {
		if !errors.Is(err, errWebsiteSearchLimit) && !errors.Is(err, ErrVectorsNotConfigured) && r.ctx.Err() == nil {
			r.warn("the search by meaning failed: " + err.Error())
		}
		return nil, false, r.ctx.Err()
	}

	matches, err := searchVectors(app, r.ctx, collection, allowed, embedded, s.Query.Limit)

	return matches, err == nil, err
}

// similar returns the records with the closest contents to the ones of the source record.
func (r *websiteRender) similar(q websiteQuery, sourceCollectionId string, sourceId string) (*websiteList, error) {
	app := r.website.app

	// the source must be accessible too
	source := websiteQuery{Query: theme.Query{Collection: sourceCollectionId, Limit: 1}, Ids: []string{sourceId}}
	sourceCollection, sourceIds, err := r.allowedIds(source)
	if err != nil {
		return nil, err
	}
	collection, allowed, err := r.allowedIds(q)
	if err != nil {
		return nil, err
	}

	sourceSQL, allowedSQL := sourceIds.Build(), allowed.Build()

	matches := []*VectorMatch{}
	err = app.ConcurrentDB().
		Select("v.record", "1 - min(vec_distance_cosine([[v.vector]], [[s.vector]])) AS [[score]]").
		From(VectorsTableName+" v").
		InnerJoin(
			"(SELECT [[space]], [[vector]] FROM {{"+VectorsTableName+"}} WHERE [[collection]] = {:sourceCollection} AND [[record]] = {:sourceRecord}"+
				" AND [[record]] IN ("+sourceSQL.SQL()+") ORDER BY [[id]] LIMIT "+strconv.Itoa(websiteSimilarVectors)+") s",
			dbx.NewExp("[[s.space]] = [[v.space]]", sourceSQL.Params()),
		).
		AndWhere(dbx.HashExp{"v.collection": collection.Id}).
		AndWhere(dbx.NewExp("NOT ([[v.collection]] = {:sourceCollection} AND [[v.record]] = {:sourceRecord})", dbx.Params{
			"sourceCollection": sourceCollection.Id, "sourceRecord": sourceId,
		})).
		AndWhere(dbx.NewExp("[[v.record]] IN ("+allowedSQL.SQL()+")", allowedSQL.Params())).
		GroupBy("v.record").
		OrderBy("score DESC", "v.record").
		Limit(int64(q.Limit)).
		WithContext(r.ctx).
		All(&matches)
	if err != nil {
		return nil, err
	}

	return r.findMatches(q, matches)
}

// allowedIds returns the query of the ids that the visitor can access.
func (r *websiteRender) allowedIds(q websiteQuery) (*Collection, *dbx.SelectQuery, error) {
	q.Sort, q.Expand = "", ""
	collection, provider, err := r.provider(q)
	if err != nil {
		return nil, nil, err
	}
	query, err := provider.BuildQuery()
	if err != nil {
		return nil, nil, fmt.Errorf("collection %q: %w", q.Collection, err)
	}
	return collection, query.Select("[[" + dbutils.AliasOrIdentifier(collection.Name) + ".id]]"), nil
}

// -------------------------------------------------------------------

var errWebsiteSearchLimit = errors.New("too many searches by meaning")

// embedText returns the vector of a searched text. The allow function is called only before a paid request.
func (w *Website) embedText(ctx context.Context, text string, allow func() bool) (*embeddedContents, error) {
	provider, options, err := w.base.resolveEmbeddings()
	if err != nil {
		return nil, err
	}

	text = strings.ToLower(strings.Join(strings.Fields(text), " "))
	key := provider.Name + "|" + options.Model + "|" + strconv.Itoa(options.Dimensions) + "|" + text
	if cached, ok := w.embeds.get(key); ok {
		return cached, nil
	}
	if !allow() {
		return nil, errWebsiteSearchLimit
	}

	ctx, cancel := context.WithTimeout(ctx, websiteEmbedTimeout)
	defer cancel()

	embedded, err := w.base.embed(ctx, llm.EmbedPurposeQuery, []llm.EmbedContent{{Text: text}})
	if err != nil {
		return nil, err
	}
	w.embeds.set(key, embedded, websiteEmbedCache)

	return embedded, nil
}
