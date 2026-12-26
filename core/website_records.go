package core

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/lumm2509/pocketbomb/tools/search"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
)

// websiteMaxLists is the limit of different lists of records of a single page.
const websiteMaxLists = 50

// errWebsitePrivateCollection is returned for the collections that only the staff can read.
var errWebsitePrivateCollection = errors.New("isn't public (its List and View API rules must allow the guests)")

var errWebsiteTooManyLists = fmt.Errorf("a page can't have more than %d different lists of records", websiteMaxLists)

// websiteQuery is a search of records. The visitors only get the ones that they can access.
type websiteQuery struct {
	theme.Query

	// Params are the values of the filter placeholders.
	Params dbx.Params

	// Page is the number of the page (the first one by default).
	Page int

	// WithTotal counts the records of all pages.
	WithTotal bool

	// Ids are the ids of the records (empty for all).
	Ids []string

	// Values are the exact values of some fields by their path.
	Values map[string]string

	// Search is an additional filter.
	Search       string
	SearchParams dbx.Params
}

// websiteList is the result of a [websiteQuery].
type websiteList struct {
	records []map[string]any
	total   int

	// semantic indicates that the records were searched by their meaning.
	semantic bool
}

// collectionNames returns the names available in the "collections" variable of the themes.
func (w *Website) collectionNames() []string {
	collections, _ := w.app.Store().Get(StoreKeyCachedCollections).([]*Collection)
	names := make([]string, 0, len(collections))
	for _, c := range collections {
		if !c.System {
			names = append(names, c.Name)
		}
	}
	return names
}

// cached returns the result of the load function, that is called only once for
// each different key of the page. The key must have everything that changes the result.
func (r *websiteRender) cached(key any, load func() (*websiteList, error)) (*websiteList, error) {
	raw, err := json.Marshal(key)
	if err != nil {
		return nil, err
	}
	if list := r.lists[string(raw)]; list != nil {
		return list, nil
	}
	if len(r.lists) >= websiteMaxLists {
		return &websiteList{}, r.report(errWebsiteTooManyLists)
	}

	list, err := load()
	if err != nil {
		if err := r.report(err); err != nil {
			return nil, err
		}
		list = &websiteList{}
	}
	r.lists[string(raw)] = list

	return list, nil
}

// list is the same as [websiteRender.find] but the result is cached.
func (r *websiteRender) list(q websiteQuery) (*websiteList, error) {
	return r.cached(q, func() (*websiteList, error) { return r.find(q) })
}

// records returns the records of a "records" setting or of the "collections" variable.
func (r *websiteRender) records(q theme.Query) ([]map[string]any, error) {
	list, err := r.list(websiteQuery{Query: q})
	if err != nil {
		return nil, err
	}
	return list.records, nil
}

// sourceRecord returns the first record of the template source, optionally with a specific id
// (nil if there isn't any).
func (r *websiteRender) sourceRecord(tpl *theme.Template, id string) (map[string]any, error) {
	q := websiteQuery{Query: sourceQuery(tpl)}
	q.Limit = 1
	if id != "" {
		q.Ids = []string{id}
	}

	list, err := r.find(q)
	if err != nil || len(list.records) == 0 {
		return nil, err
	}

	return list.records[0], nil
}

// matchRecord returns the record whose page has the provided path (nil if there isn't any).
func (r *websiteRender) matchRecord(tpl *theme.Template, path string) (map[string]any, error) {
	for _, values := range tpl.Match(path) {
		q := websiteQuery{Query: sourceQuery(tpl), Values: values}
		q.Limit = 10 // the values aren't always unique

		list, err := r.find(q)
		if err != nil {
			return nil, err
		}
		for _, record := range list.records {
			// also ensures that all route fields are visible
			if recordPath, err := tpl.Path(record); err == nil && recordPath == path {
				return record, nil
			}
		}
	}

	return nil, nil
}

func sourceQuery(tpl *theme.Template) theme.Query {
	return theme.Query{Collection: tpl.Source.Collection, Filter: tpl.Source.Filter, Sort: "id", Expand: tpl.Source.Expand}
}

func (q *websiteQuery) fail(err error) error {
	return fmt.Errorf("collection %q: %w", q.Collection, err)
}

// access returns the API rules that the records must match for the current visitor.
func (r *websiteRender) access(collection *Collection) ([]string, error) {
	if collection.System {
		return nil, errWebsitePrivateCollection
	}

	rules := []string{}
	for action, rule := range map[string]*string{PermissionActionList: collection.ListRule, PermissionActionView: collection.ViewRule} {
		access := r.visit.Info.CollectionAccess(r.website.app, collection, action)
		if !access.Allowed || (rule == nil && !access.BypassRules) {
			return nil, errWebsitePrivateCollection
		}
		if !access.BypassRules && *rule != "" && !slices.Contains(rules, *rule) {
			rules = append(rules, *rule)
		}
	}
	return rules, nil
}

// provider returns the query of the records that are accessible by the visitor.
func (r *websiteRender) provider(q websiteQuery) (*Collection, *search.Provider, error) {
	collection, err := r.website.app.FindCachedCollectionByNameOrId(q.Collection)
	if err != nil {
		return nil, nil, q.fail(errors.New("doesn't exist"))
	}
	query := r.website.app.RecordQuery(collection).WithContext(r.ctx)
	resolver := NewRecordFieldResolver(r.website.app, collection, r.visit.Info, true)

	rules, err := r.access(collection)
	if err != nil {
		return nil, nil, q.fail(err)
	}
	for _, rule := range rules {
		if err := addWebsiteFilter(query, resolver, rule, nil); err != nil {
			return nil, nil, q.fail(err)
		}
	}

	// the same restrictions of the client filters
	resolver.SetAllowHiddenFields(false)
	resolver.SetDenySecretFields(true)
	resolver.SetJoinCollectionCheck(ClientFilterJoinCheck(r.website.app, r.visit.Info))

	if err := q.addTo(query, collection, resolver); err != nil {
		return nil, nil, q.fail(err)
	}

	provider := search.NewProvider(resolver).Query(query).SkipTotal(!q.WithTotal).Page(max(1, q.Page)).PerPage(q.Limit)
	if !collection.IsView() {
		provider.CountCol("_rowid_")
	}
	if q.Sort != "" {
		provider.Sort(search.ParseSortFromString(q.Sort))
	}

	return collection, provider, nil
}

func addWebsiteFilter(query *dbx.SelectQuery, resolver search.FieldResolver, filter string, params dbx.Params) error {
	if filter == "" {
		return nil
	}
	expr, err := search.FilterData(filter).BuildExpr(resolver, params)
	if err != nil {
		return err
	}
	query.AndWhere(expr)
	return nil
}

// addTo adds the conditions of the query.
func (q *websiteQuery) addTo(query *dbx.SelectQuery, collection *Collection, resolver search.FieldResolver) error {
	for _, field := range []string{"@collection.", "@request."} {
		if strings.Contains(q.Filter, field) || strings.Contains(q.Sort, field) {
			return fmt.Errorf("the filter and sort can't use %s", field)
		}
	}
	if len(q.Filter) > search.MaxFilterLength {
		return search.ErrFilterLengthLimit
	}

	if len(q.Ids) > 0 {
		// with own names because the ones of dbx would collide when this is used as a subquery
		names, params := make([]string, len(q.Ids)), dbx.Params{}
		for i, id := range q.Ids {
			name := "websiteId" + strconv.Itoa(i)
			names[i], params[name] = "{:"+name+"}", id
		}
		query.AndWhere(dbx.NewExp("[["+collection.Name+".id]] IN ("+strings.Join(names, ",")+")", params))
	}

	for name, value := range q.Values {
		field := collection.Fields.GetByName(name)
		multi, _ := field.(MultiValuer)
		if field != nil && !field.GetHidden() && (multi == nil || !multi.IsMultiple()) {
			// a plain comparison to be able to use the field index
			query.AndWhere(dbx.HashExp{collection.Name + "." + name: value})
		} else if err := addWebsiteFilter(query, resolver, name+" ?= {:value}", dbx.Params{"value": value}); err != nil {
			return err
		}
	}

	if err := addWebsiteFilter(query, resolver, q.Filter, q.Params); err != nil {
		return err
	}
	return addWebsiteFilter(query, resolver, q.Search, q.SearchParams)
}

// find returns the records and fields that are accessible by the visitor.
func (r *websiteRender) find(q websiteQuery) (*websiteList, error) {
	_, provider, err := r.provider(q)
	if err != nil {
		return nil, err
	}

	records := []*Record{}
	found, err := provider.Exec(&records)
	if err != nil {
		return nil, q.fail(err)
	}

	if q.Expand != "" && len(records) > 0 {
		expands := strings.Split(q.Expand, ",")
		for path, err := range r.website.app.ExpandRecords(records, expands, r.expandFetch) {
			r.warn(fmt.Sprintf("collection %q: failed to expand %q: %s", q.Collection, path, err.Error()))
		}
	}
	if err := r.enrich(records); err != nil {
		return nil, q.fail(err)
	}

	result := &websiteList{records: make([]map[string]any, len(records)), total: found.TotalItems}
	for i, record := range records {
		if result.records[i], err = theme.Normalize(record.PublicExport()); err != nil {
			return nil, q.fail(err)
		}
	}

	return result, nil
}

func (r *websiteRender) expandFetch(collection *Collection, ids []string) ([]*Record, error) {
	app := r.website.app

	info := *r.visit.Info
	info.Context = RequestInfoContextExpand

	access := info.CollectionAccess(app, collection, PermissionActionView)
	if collection.System || !access.Allowed || (collection.ViewRule == nil && !access.BypassRules) {
		return nil, errWebsitePrivateCollection
	}

	records, err := app.FindRecordsByIds(collection.Id, ids, func(q *dbx.SelectQuery) error {
		if access.BypassRules || *collection.ViewRule == "" {
			return nil
		}
		resolver := NewRecordFieldResolver(app, collection, &info, true)
		expr, err := search.FilterData(*collection.ViewRule).BuildExpr(resolver)
		if err != nil {
			return err
		}
		q.AndWhere(expr)
		return resolver.UpdateQuery(q)
	})
	if err != nil {
		return nil, err
	}

	return records, r.enrich(records)
}

// enrich triggers the hooks that could hide some of the fields.
func (r *websiteRender) enrich(records []*Record) error {
	app := r.website.app

	for _, record := range records {
		if auth := r.visit.Info.Auth; auth != nil && auth.Id == record.Id && auth.Collection().Id == record.Collection().Id {
			record.IgnoreEmailVisibility(true) // its own record
		}

		event := new(RecordEnrichEvent)
		event.App = app
		event.Record = record
		event.RequestInfo = r.visit.Info

		if err := app.OnRecordEnrich().Trigger(event, func(e *RecordEnrichEvent) error { return nil }); err != nil {
			return err
		}
	}

	return nil
}
