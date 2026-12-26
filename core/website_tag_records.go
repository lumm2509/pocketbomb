package core

import (
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
)

const (
	websiteDefaultLimit  = 12
	websiteMaxLimit      = 100
	websiteMaxPageNumber = 100000
)

// Options shared by the tags with records.
var (
	websiteOptionAs     = theme.TagOption{Name: theme.OptionAs, Description: "Name of the variable of the result."}
	websiteOptionFilter = theme.TagOption{Name: "filter", Description: "Filter of the records. The values of the visitor must be its {:name} parameters."}
	websiteOptionSort   = theme.TagOption{Name: "sort", Description: "Fields to sort by, e.g. '-created,name'."}
	websiteOptionExpand = theme.TagOption{Name: "expand", Description: "Relations to load, e.g. 'author'."}
	websiteOptionLimit  = theme.TagOption{Name: "limit", Description: "Max number of records (12 by default, up to 100)."}
)

// newWebsiteTagQuery returns the query of the common options of the tags with records.
func newWebsiteTagQuery(call *theme.TagCall) websiteQuery {
	return websiteQuery{
		Query: theme.Query{
			Collection: theme.Text(call.Argument()),
			Filter:     call.Text("filter"),
			Sort:       call.Text("sort"),
			Expand:     call.Text("expand"),
			Limit:      call.Number("limit", websiteDefaultLimit, websiteMaxLimit),
		},
		Params: dbx.Params(call.Params()),
	}
}

// newWebsiteQueryTag returns the {% query 'collection' %} tag.
func newWebsiteQueryTag() *theme.Tag {
	return &theme.Tag{
		Name:         "query",
		Description:  "List of records: query.items",
		Argument:     "collection",
		Options:      []theme.TagOption{websiteOptionFilter, websiteOptionSort, websiteOptionExpand, websiteOptionLimit, websiteOptionAs},
		Placeholders: websiteOptionFilter.Name,
		Render:       renderWebsiteQuery,
	}
}

func renderWebsiteQuery(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	list, err := r.list(newWebsiteTagQuery(call))
	if err != nil {
		return err
	}
	call.SetResult(map[string]any{"items": call.Records(list.records)})
	return nil
}

// newWebsitePaginateTag returns the {% paginate 'collection' %}...{% endpaginate %} tag.
func newWebsitePaginateTag() *theme.Tag {
	return &theme.Tag{
		Name:        "paginate",
		Description: "List of records with pages: paginate.items and {{ paginate | default_pagination }}",
		Argument:    "collection",
		Options: []theme.TagOption{
			websiteOptionFilter, websiteOptionSort, websiteOptionExpand, websiteOptionAs,
			{Name: "by", Description: "Max number of records of each page (12 by default, up to 100)."},
			{Name: "param", Description: "Query parameter with the number of the page ('page' by default)."},
		},
		Placeholders: websiteOptionFilter.Name,
		HasBody:      true,
		Render:       renderWebsitePaginate,
	}
}

func renderWebsitePaginate(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	page := theme.Pagination{Param: call.Text("param"), Size: call.Number("by", websiteDefaultLimit, websiteMaxLimit)}
	if page.Param == "" {
		page.Param = "page"
	}
	page.Number = call.Page().QueryNumber(page.Param, 1, websiteMaxPageNumber)

	q := newWebsiteTagQuery(call)
	q.Limit, q.Page, q.WithTotal = page.Size, page.Number, true

	list, err := r.list(q)
	if err != nil {
		return err
	}
	page.Total = list.total

	result := page.Liquid(call.Page())
	result["items"] = call.Records(list.records)
	call.SetResult(result)

	return call.RenderBody()
}

// newWebsiteRecordTag returns the {% record 'collection', id: id, as: 'name' %} tag.
func newWebsiteRecordTag() *theme.Tag {
	return &theme.Tag{
		Name:        "record",
		Description: "Single record, nil if it doesn't exist or the visitor can't access it.",
		Argument:    "collection",
		Options: []theme.TagOption{
			{Name: "id", Description: "Id of the record (otherwise it is the first one of the filter)."},
			websiteOptionFilter, websiteOptionSort, websiteOptionExpand,
			// otherwise it would replace the record of the page
			{Name: theme.OptionAs, Description: websiteOptionAs.Description, Required: true},
		},
		Placeholders: websiteOptionFilter.Name,
		Render:       renderWebsiteRecord,
	}
}

func renderWebsiteRecord(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	q := newWebsiteTagQuery(call)
	q.Limit = 1

	id := call.Text("id")
	if call.Has("id") {
		if id == "" { // e.g. an empty relation
			call.SetResult(nil)
			return nil
		}
		q.Ids = []string{id}
	}

	list, err := r.list(q)
	if err != nil {
		return err
	}
	if len(list.records) == 0 {
		call.SetResult(nil)
		return nil
	}
	call.SetResult(call.Records(list.records[:1])[0])

	return nil
}
