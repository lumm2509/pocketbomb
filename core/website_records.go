package core

import (
	"errors"
	"fmt"
	"maps"
	"strings"

	"github.com/lumm2509/pocketbomb/tools/list"
	"github.com/lumm2509/pocketbomb/tools/search"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
)

// errWebsitePrivateCollection is returned for the collections that can't be read by a guest.
var errWebsitePrivateCollection = errors.New("isn't public (its List and View API rules must allow the guests)")

// records returns the public records of a "records" setting
// (the result is reused by all pages of the build, e.g. for the header).
func (b *websiteBuild) records(q theme.Query) ([]map[string]any, error) {
	if cached, ok := b.queries[q]; ok {
		maps.Copy(b.deps, cached.deps)
		return cached.records, nil
	}

	outer := b.deps
	b.deps = map[string]struct{}{}
	defer func() {
		maps.Copy(outer, b.deps)
		b.deps = outer
	}()

	b.deps[q.Collection] = struct{}{}

	records, err := b.find(q.Collection, q.Filter, q.Sort, q.Expand, nil, 1, q.Limit)
	if err != nil {
		if b.strict {
			return nil, err
		}
		// e.g. the collection was deleted or it isn't public anymore
		b.warn("%s", err.Error())
		records = nil
	}

	b.queries[q] = websiteQueryResult{records: records, deps: maps.Clone(b.deps)}

	return records, nil
}

// sourceRecords returns the records that have their own page (optionally limited to the provided ids).
func (b *websiteBuild) sourceRecords(tpl *theme.Template, ids []string, page int, perPage int) ([]map[string]any, error) {
	records, err := b.find(tpl.Source.Collection, tpl.Source.Filter, "id", tpl.Source.Expand, ids, page, perPage)
	if err != nil && !b.strict {
		// the pages of a collection that isn't public anymore must be removed
		b.warn("templates/%s.json: %s", tpl.FileName, err.Error())
		return nil, nil
	}

	return records, err
}

// find returns the records and fields that are accessible by a guest.
func (b *websiteBuild) find(nameOrId string, filter string, sort string, expand string, ids []string, page int, perPage int) ([]map[string]any, error) {
	app := b.website.app

	fail := func(err error) error {
		return fmt.Errorf("collection %q: %w", nameOrId, err)
	}

	collection, err := app.FindCachedCollectionByNameOrId(nameOrId)
	if err != nil {
		return nil, fail(errors.New("doesn't exist"))
	}
	if collection.System || collection.ListRule == nil || collection.ViewRule == nil {
		return nil, fail(errWebsitePrivateCollection)
	}
	for _, field := range []string{"@collection.", "@request."} {
		if strings.Contains(filter, field) || strings.Contains(sort, field) {
			return nil, fail(fmt.Errorf("the filter and sort can't use %s", field))
		}
	}

	query := app.RecordQuery(collection).WithContext(b.ctx)
	if len(ids) > 0 {
		query.AndWhere(dbx.In(collection.Name+".id", list.ToInterfaceSlice(ids)...))
	}

	resolver := NewRecordFieldResolver(app, collection, b.guest, true)
	for _, rule := range list.ToUniqueStringSlice([]string{*collection.ListRule, *collection.ViewRule}) {
		if rule == "" {
			continue
		}
		expr, err := search.FilterData(rule).BuildExpr(resolver)
		if err != nil {
			return nil, fail(err)
		}
		query.AndWhere(expr)
	}

	// the same restrictions of the client filters
	resolver.SetAllowHiddenFields(false)
	resolver.SetDenySecretFields(true)
	resolver.SetJoinCollectionCheck(ClientFilterJoinCheck(app, b.guest))

	provider := search.NewProvider(resolver).Query(query).SkipTotal(true).Page(page).PerPage(perPage)
	if filter != "" {
		provider.AddFilter(search.FilterData(filter))
	}
	if sort != "" {
		provider.Sort(search.ParseSortFromString(sort))
	}

	records := []*Record{}
	if _, err := provider.Exec(&records); err != nil {
		return nil, fail(err)
	}

	if expand != "" && len(records) > 0 {
		expands := strings.Split(expand, ",")
		for path, err := range app.ExpandRecords(records, expands, b.expandFetch) {
			b.warn("collection %q: failed to expand %q: %s", nameOrId, path, err.Error())
		}
	}
	if err := b.enrich(records); err != nil {
		return nil, fail(err)
	}

	result := make([]map[string]any, len(records))
	for i, record := range records {
		if result[i], err = theme.Normalize(record.PublicExport()); err != nil {
			return nil, fail(err)
		}
	}

	return result, nil
}

func (b *websiteBuild) expandFetch(collection *Collection, ids []string) ([]*Record, error) {
	app := b.website.app

	// even if it isn't accessible because this could change
	if !collection.System {
		b.deps[collection.Id] = struct{}{}
	}

	if collection.System || collection.ViewRule == nil {
		return nil, errWebsitePrivateCollection
	}

	guest := *b.guest
	guest.Context = RequestInfoContextExpand

	records, err := app.FindRecordsByIds(collection.Id, ids, func(q *dbx.SelectQuery) error {
		if *collection.ViewRule == "" {
			return nil
		}
		resolver := NewRecordFieldResolver(app, collection, &guest, true)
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

	return records, b.enrich(records)
}

// enrich triggers the hooks that could hide some of the fields.
func (b *websiteBuild) enrich(records []*Record) error {
	app := b.website.app

	for _, record := range records {
		event := new(RecordEnrichEvent)
		event.App = app
		event.Record = record
		event.RequestInfo = b.guest

		if err := app.OnRecordEnrich().Trigger(event, func(e *RecordEnrichEvent) error { return nil }); err != nil {
			return err
		}
	}

	return nil
}
