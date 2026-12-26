package theme

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"html"
	"maps"
	"strconv"
	"strings"
	"sync"

	liquid "github.com/lumm2509/go-liquid"
)

const (
	defaultLimit = 12 // of the lists of records

	// collectionsLimit is the number of records of {{ collections.name }}.
	collectionsLimit = 50
)

// Query is a list of records.
type Query struct {
	Collection string `json:"collection"`
	Filter     string `json:"filter,omitempty"`
	Sort       string `json:"sort,omitempty"`
	Expand     string `json:"expand,omitempty"`
	Limit      int    `json:"limit,omitempty"`
}

// Page is the data of a single rendered page. All its values are available in the Liquid files.
type Page struct {
	Path string
	Host string

	// Query are the parameters of the page url.
	Query map[string]string

	Site map[string]any

	// Routes are the urls of the special pages, e.g. "login_url".
	Routes map[string]any

	// Record is the one of the templates with a source.
	Record map[string]any

	// User is the signed in visitor (nil for the guests).
	User map[string]any

	// Form is the result of the submitted form (if any).
	Form *FormState

	// Collections returns the names available in the "collections" variable.
	Collections func() []string

	// Records returns the records that are accessible by the visitor.
	Records func(q Query) ([]map[string]any, error)

	// Preview adds the attributes and the script used by the visual editor.
	Preview bool
}

// Render returns the final HTML of a single page.
func (t *Theme) Render(ctx context.Context, tpl *Template, page *Page) (result string, err error) {
	defer recoverRender(&err)

	r := t.newRenderer(ctx, page)
	if err := r.loadGlobals(tpl); err != nil {
		return "", err
	}

	content, err := r.sections(tpl)
	if err != nil {
		return "", fmt.Errorf("templates/%s.json: %w", tpl.FileName, err)
	}
	head, err := r.head(tpl)
	if err != nil {
		return "", err
	}

	result, err = r.liquid(tpl.layout, map[string]any{
		"groups":             r.groups(),
		"content_for_header": liquid.SafeHTML(head),
		"content_for_layout": liquid.SafeHTML(content),
	})
	if err != nil {
		return "", fmt.Errorf("layout/%s.liquid: %w", tpl.Layout, err)
	}

	return result, nil
}

// recoverRender converts the panics of the Liquid library and of the tags to errors.
func recoverRender(err *error) {
	if r := recover(); r != nil {
		*err = fmt.Errorf("failed to render the theme: %v", r)
	}
}

// -------------------------------------------------------------------

// pageRender is the state of the render of a page.
type pageRender struct {
	ctx   context.Context
	theme *Theme
	page  *Page

	// config is the common one of all files
	config liquid.ContextConfig

	// err is the last error of the values that can't return it, e.g. of the lazy ones or in a {% capture %}.
	err error
}

func (p *pageRender) fail(err error) { p.err = err }

// renderer renders the files with the variables of a scope of the page, e.g. the ones of a repeated record.
type renderer struct {
	*pageRender

	scopes []map[string]any // the closest one first

	record    map[string]any
	recordURL string
}

func (t *Theme) newRenderer(ctx context.Context, page *Page) *renderer {
	return &renderer{pageRender: &pageRender{ctx: ctx, theme: t, page: page, config: liquid.ContextConfig{
		Environment:    t.empty.Environment,
		ResourceLimits: t.empty.ResourceLimits.Fork(), // it has the counters of the page
		Registers:      map[string]any{},
	}}}
}

// with returns a renderer with more variables.
func (r *renderer) with(vars map[string]any) *renderer {
	child := *r
	child.scopes = append([]map[string]any{vars}, r.scopes...)
	return &child
}

// withRecord returns a renderer whose placeholders are filled with the record.
func (r *renderer) withRecord(record map[string]any, recordURL string) *renderer {
	child := r.with(map[string]any{"record": record, recordURLParam: recordURL})
	child.record, child.recordURL = record, recordURL
	return child
}

// loadGlobals sets the variables that are available in all files.
func (r *renderer) loadGlobals(tpl *Template) error {
	page := r.page

	if page.Record != nil {
		*r = *r.withRecord(page.Record, page.Path)
	}

	settings, err := r.settings(r.theme.settings)
	if err != nil {
		return fmt.Errorf("config/settings.json: %w", err)
	}

	query := make(map[string]any, len(page.Query))
	for k, v := range page.Query {
		query[k] = v
	}

	globals := map[string]any{
		"site":        page.Site,
		"settings":    settings,
		"template":    tpl.FileName,
		"preview":     page.Preview,
		"routes":      page.Routes,
		"request":     map[string]any{"path": page.Path, "host": page.Host, "query": query, "design_mode": page.Preview},
		"collections": sync.OnceValue(r.collections),
		"page":        map[string]any{"path": page.Path, "title": r.fill(tpl.Title), "description": r.fill(tpl.Description)},
	}
	if page.User != nil {
		globals["user"] = page.User
	}
	r.scopes = append(r.scopes, globals)

	return nil
}

// collections returns the "collections" variable. The records are loaded only if they are used.
func (r *renderer) collections() any {
	result := map[string]any{}
	if r.page.Collections == nil {
		return result
	}
	for _, name := range r.page.Collections() {
		result[name] = sync.OnceValue(func() any {
			records, err := r.records(Query{Collection: name, Limit: collectionsLimit})
			if err != nil {
				r.fail(fmt.Errorf("collections.%s: %w", name, err))
				return nil
			}
			return records
		})
	}
	return result
}

func (r *renderer) records(q Query) (any, error) {
	if r.page.Records == nil {
		return nil, errRecordsUnavailable
	}
	records, err := r.page.Records(q)
	if err != nil {
		return nil, err
	}
	return r.theme.withURLs(records), nil
}

// -------------------------------------------------------------------

// sections returns the HTML of all sections of a template or group.
func (r *renderer) sections(tpl *Template) (string, error) {
	var all strings.Builder
	for _, id := range tpl.Order {
		node := tpl.Sections[id]
		if node.Disabled {
			continue
		}
		content, err := r.section(id, node)
		if err != nil {
			return "", err
		}
		all.WriteString(content)
	}
	return all.String(), nil
}

func (r *renderer) section(id string, node *Node) (string, error) {
	content, err := r.node(id, node)
	if err != nil {
		return "", err
	}

	attributes := ""
	if r.page.Preview {
		attributes = " " + editorAttributes("section", id, node)
	}

	return `<div id="section-` + id + `" class="pb-section"` + attributes + ">" + content + "</div>\n", nil
}

// editorAttributes identify the elements in the previews of the visual editor.
func editorAttributes(kind string, id string, node *Node) string {
	return `data-pb-` + kind + `="` + id + `" data-pb-type="` + html.EscapeString(node.Type) + `" data-pb-name="` + html.EscapeString(node.Name) + `"`
}

// node renders the blocks first so that the parent could output all of
// them ({{ content_for_blocks }}) or one by one ({{ block.content }}).
func (r *renderer) node(id string, node *Node) (string, error) {
	c := node.component

	fail := func(err error) error {
		return fmt.Errorf("%s (%s): %w", id, c.path, err)
	}

	settings, err := r.settings(node.values)
	if err != nil {
		return "", fail(err)
	}

	// the blocks of a submitted form have its errors and values
	nested := r
	if form := r.page.Form; form != nil && form.Id == id {
		nested = r.with(map[string]any{"form": form.liquid()})
	}

	blocks, items, content := []any{}, []any{}, ""
	if c.schema.Repeat != "" {
		items, err = nested.items(node, settings)
	} else {
		blocks, content, err = nested.blocks(node)
	}
	if err != nil {
		return "", err
	}

	variable, attributes := "section", ""
	if c.isBlock() {
		variable = "block"
		if r.page.Preview {
			attributes = editorAttributes("block", id, node)
		}
	}
	result, err := r.liquid(c.template, map[string]any{
		"content_for_blocks": liquid.SafeHTML(content),
		variable: map[string]any{
			"id":         id,
			"type":       node.Type,
			"settings":   settings,
			"blocks":     blocks,
			"items":      items,
			"attributes": liquid.SafeHTML(attributes),
		},
	})
	if err != nil {
		return "", fail(err)
	}

	return strings.TrimSpace(result), nil
}

// blocks returns the enabled child blocks as Liquid values, and the HTML of all of them.
func (r *renderer) blocks(node *Node) ([]any, string, error) {
	blocks := make([]any, 0, len(node.Order))
	var all strings.Builder

	for _, id := range node.Order {
		block := node.Blocks[id]
		if block.Disabled {
			continue
		}
		content, err := r.node(id, block)
		if err != nil {
			return nil, "", err
		}
		blocks = append(blocks, map[string]any{"id": id, "type": block.Type, "content": liquid.SafeHTML(content)})
		all.WriteString(content)
	}

	return blocks, all.String(), nil
}

// items renders the child blocks once for each record of the "repeat" setting.
func (r *renderer) items(node *Node, settings map[string]any) ([]any, error) {
	name := node.component.schema.Repeat

	records, _ := settings[name].([]any)
	_, isEmptySetting := node.values.fixed[name] // aka. without a collection
	if isEmptySetting && r.page.Preview {
		records = sampleRecords()
	}

	items := make([]any, len(records))
	for i, item := range records {
		record, _ := item.(map[string]any)
		recordURL, ok := record[recordURLParam].(string)
		if !ok {
			recordURL = r.theme.recordURL(record)
		}
		_, content, err := r.withRecord(record, recordURL).blocks(node)
		if err != nil {
			return nil, err
		}
		items[i] = map[string]any{"index": i, "record": record, "url": recordURL, "content": liquid.SafeHTML(content)}
	}

	return items, nil
}

// sampleRecords are shown by the editor until a collection is selected.
func sampleRecords() []any {
	result := make([]any, 4)
	for i := range result {
		result[i] = map[string]any{
			"id": strconv.Itoa(i + 1), "name": "Example product", "title": "Example post",
			"price": "19.99", "image": "", "description": "Select a collection to show its records here.",
		}
	}
	return result
}

// -------------------------------------------------------------------

// group returns the HTML of a groups/*.json file.
func (r *renderer) group(name string) (string, error) {
	content, err := r.sections(r.theme.groups[name])
	if err != nil {
		return "", fmt.Errorf("groups/%s.json: %w", name, err)
	}
	return content, nil
}

// groups returns the "groups" variable. The ones that aren't used by the layout aren't rendered.
func (r *renderer) groups() map[string]any {
	result := make(map[string]any, len(r.theme.groups))
	for name := range r.theme.groups {
		result[name] = sync.OnceValue(func() any {
			content, err := r.group(name)
			if err != nil {
				r.fail(err)
			}
			return liquid.SafeHTML(content)
		})
	}
	return result
}

// head returns the content of {{ content_for_header }}.
//
// It defines window.PocketBomb: the public data of the page for the JS of the theme. It has only values resolved by
// the server, aka. there is no API client nor credentials. The JS gets everything else from
// the HTML of the sections (see [SectionParam]) and from the forms.
func (r *renderer) head(tpl *Template) (string, error) {
	routes := map[string]any{"root": "/"}
	maps.Copy(routes, r.page.Routes)

	raw, err := json.Marshal(map[string]any{ // note: escapes <, > and &
		"site":       r.page.Site,
		"page":       map[string]any{"path": r.page.Path, "title": r.fill(tpl.Title)},
		"template":   tpl.FileName,
		"routes":     routes,
		"isAuth":     r.page.User != nil,
		"designMode": r.page.Preview,
	})
	if err != nil {
		return "", err
	}

	head := `<script>window.PocketBomb=` + string(raw) + `</script>` + r.theme.head
	if r.page.Preview {
		head += previewHead
	}
	return head, nil
}

// previewHead lets the editor (the parent window) know the clicked section or block and shows the selection tools.
//
// The previews are sandboxed in an opaque origin, hence the "*" target (the messages have only element ids).
//
//go:embed preview.html
var previewHead string
