package theme

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"maps"
	"math"
	"net/url"
	"strconv"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// Query is the value of a "records" setting.
type Query struct {
	Collection string `json:"collection"`
	Filter     string `json:"filter,omitempty"`
	Sort       string `json:"sort,omitempty"`
	Expand     string `json:"expand,omitempty"`
	Limit      int    `json:"limit,omitempty"`
}

// Page is the data of a single rendered page.
type Page struct {
	Path   string
	Site   map[string]any
	Record map[string]any

	// Records returns the public records of a "records" setting.
	Records func(q Query) ([]map[string]any, error)

	// Preview adds the attributes and the script used by the visual editor.
	Preview bool
}

type renderer struct {
	ctx     context.Context
	theme   *Theme
	page    *Page
	globals map[string]any

	// recordURL is the path of the page of the current record (if it has one)
	recordURL string
}

// recordURLParam is the placeholder and the Liquid variable with the page path of the current record.
const recordURLParam = "record_url"

// Render returns the final HTML of a single page.
func (t *Theme) Render(ctx context.Context, tpl *Template, page *Page) (string, error) {
	r := &renderer{ctx: ctx, theme: t, page: page}

	settings, err := r.settings(t.SettingsSchema, t.Settings)
	if err != nil {
		return "", fmt.Errorf("config/settings.json: %w", err)
	}

	groups := map[string]any{}

	r.globals = map[string]any{
		"site":     page.Site,
		"settings": settings,
		"template": tpl.FileName,
		"preview":  page.Preview,
		"page": map[string]any{
			"path":        page.Path,
			"title":       r.fill(tpl.Title, false),
			"description": r.fill(tpl.Description, false),
		},
	}
	if page.Record != nil {
		r.recordURL = page.Path
		r.globals["record"] = page.Record
		r.globals[recordURLParam] = page.Path
	}

	for name, group := range t.groups {
		content, err := r.sections(group)
		if err != nil {
			return "", fmt.Errorf("groups/%s.json: %w", name, err)
		}
		groups[name] = liquid.SafeHTML(content)
	}

	content, err := r.sections(tpl)
	if err != nil {
		return "", fmt.Errorf("templates/%s.json: %w", tpl.FileName, err)
	}

	head := t.head
	if page.Preview {
		head += previewHead
	}

	result, err := r.liquid(t.layouts[tpl.Layout], map[string]any{
		"groups":             groups,
		"content_for_header": liquid.SafeHTML(head),
		"content_for_layout": liquid.SafeHTML(content),
	})
	if err != nil {
		return "", fmt.Errorf("layout/%s.liquid: %w", tpl.Layout, err)
	}

	return result, nil
}

func (r *renderer) liquid(tpl *liquid.Template, vars map[string]any) (string, error) {
	assigns := make(map[string]any, len(r.globals)+len(vars))
	for k, v := range r.globals {
		assigns[k] = v
	}
	for k, v := range vars {
		assigns[k] = v
	}
	return tpl.RenderWithContext(r.ctx, assigns, nil)
}

func (r *renderer) sections(tpl *Template) (string, error) {
	var out strings.Builder

	for _, id := range tpl.Order {
		node := tpl.Sections[id]
		if node.Disabled {
			continue
		}

		content, err := r.node(id, node, r.theme.sections[node.Type], "section")
		if err != nil {
			return "", err
		}

		out.WriteString(`<div id="section-` + id + `" class="pb-section"`)
		if r.page.Preview {
			out.WriteString(` data-pb-section="` + id + `" data-pb-type="` + html.EscapeString(node.Type) + `" data-pb-name="` + html.EscapeString(node.Name) + `"`)
		}
		out.WriteString(">" + content + "</div>\n")
	}

	return out.String(), nil
}

// node renders the blocks first so that the parent could output all of
// them ({{ content_for_blocks }}) or one by one ({{ block.content }}).
func (r *renderer) node(id string, node *Node, c *component, kind string) (string, error) {
	fail := func(err error) error {
		return fmt.Errorf("%s (%ss/%s.liquid): %w", id, kind, node.Type, err)
	}

	settings, err := r.settings(c.schema.Settings, node.Settings)
	if err != nil {
		return "", fail(err)
	}

	blocks, all, err := r.blocks(node)
	if err != nil {
		return "", err
	}

	items := []any{}
	if c.schema.Repeat != "" {
		blocks, all = []any{}, ""

		records, _ := settings[c.schema.Repeat].([]any)
		if len(records) == 0 && r.page.Preview && isEmptyQuery(node.Settings[c.schema.Repeat]) {
			records = sampleRecords()
		}
		for i, item := range records {
			record, _ := item.(map[string]any)
			child := r.forRecord(record)
			_, content, err := child.blocks(node)
			if err != nil {
				return "", err
			}
			items = append(items, map[string]any{"index": i, "record": record, "url": child.recordURL, "content": liquid.SafeHTML(content)})
		}
	}

	attributes := ""
	if r.page.Preview && kind == "block" {
		attributes = `data-pb-block="` + id + `" data-pb-type="` + html.EscapeString(node.Type) + `" data-pb-name="` + html.EscapeString(node.Name) + `"`
	}

	result, err := r.liquid(c.template, map[string]any{
		"content_for_blocks": liquid.SafeHTML(all),
		kind: map[string]any{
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

// blocks renders the enabled child blocks.
func (r *renderer) blocks(node *Node) ([]any, string, error) {
	blocks := []any{}
	var all strings.Builder

	for _, id := range node.Order {
		block := node.Blocks[id]
		if block.Disabled {
			continue
		}
		content, err := r.node(id, block, r.theme.blocks[block.Type], "block")
		if err != nil {
			return nil, "", err
		}
		all.WriteString(content)
		blocks = append(blocks, map[string]any{"id": id, "type": block.Type, "content": liquid.SafeHTML(content)})
	}

	return blocks, all.String(), nil
}

// forRecord returns a renderer whose placeholders are filled with another record.
func (r *renderer) forRecord(record map[string]any) *renderer {
	page := *r.page
	page.Record = record

	child := *r
	child.page = &page
	child.recordURL = r.theme.recordURL(record)
	child.globals = maps.Clone(r.globals)
	child.globals["record"] = record
	child.globals[recordURLParam] = child.recordURL

	return &child
}

// recordURL returns the path of the first template that generates a page for the record.
func (t *Theme) recordURL(record map[string]any) string {
	name, id := scalarString(record["collectionName"]), scalarString(record["collectionId"])
	for _, tpl := range t.Templates() {
		if tpl.Source == nil || (tpl.Source.Collection != name && tpl.Source.Collection != id) {
			continue
		}
		if path, err := tpl.Path(record); err == nil {
			return (&url.URL{Path: path}).EscapedPath()
		}
	}
	return ""
}

func isEmptyQuery(value any) bool {
	q, err := parseQuery(value)
	return err == nil && q.Collection == ""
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

// fill replaces the "{field}" placeholders with the record values
// (the ones that aren't record fields are left as they are).
func (r *renderer) fill(text string, escape bool) string {
	if r.page.Record == nil || !strings.Contains(text, "{") {
		return text
	}

	if escape {
		// the values of the editor fields are already html (the final result is always sanitized)
		text = htmlParamRegex.ReplaceAllStringFunc(text, func(match string) string {
			name := paramRegex.FindString(match)
			value, _ := lookup(r.page.Record, name[1:len(name)-1])
			if str := strings.TrimSpace(scalarString(value)); strings.HasPrefix(str, "<") && strings.HasSuffix(str, ">") {
				// its braces aren't placeholders
				return strings.NewReplacer("{", "&#123;", "}", "&#125;").Replace(str)
			}
			return match
		})
	}

	return paramRegex.ReplaceAllStringFunc(text, func(match string) string {
		name := match[1 : len(match)-1]
		value, ok := lookup(r.page.Record, name)
		if !ok && name == recordURLParam {
			value, ok = r.recordURL, true
		}
		if !ok {
			return match
		}
		str := scalarString(value)
		if escape {
			str = html.EscapeString(str)
		}
		return str
	})
}

// lookup returns a nested record value, also of its expanded relations (e.g. "author.name").
func lookup(record map[string]any, path string) (any, bool) {
	var current any = record

	for _, key := range strings.Split(path, ".") {
		m, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		if expand, ok := m["expand"].(map[string]any); ok && expand[key] != nil && strings.Contains(path, ".") {
			current = expand[key]
			continue
		}
		if current, ok = m[key]; !ok {
			return nil, false
		}
	}

	return current, true
}

func scalarString(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case bool:
		return strconv.FormatBool(v)
	case int:
		return strconv.Itoa(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case []any:
		if len(v) > 0 {
			return scalarString(v[0])
		}
	}
	return ""
}

// Normalize converts a value to plain maps, slices and scalars that are usable from Liquid.
func Normalize(value any) (map[string]any, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	result := map[string]any{}
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	return integers(result).(map[string]any), nil
}

// integers replaces the whole floats, otherwise 10 is printed as 10.0.
func integers(value any) any {
	switch v := value.(type) {
	case map[string]any:
		for k := range v {
			v[k] = integers(v[k])
		}
	case []any:
		for i := range v {
			v[i] = integers(v[i])
		}
	case float64:
		if v == math.Trunc(v) && math.Abs(v) < 1<<53 {
			return int(v)
		}
	}
	return value
}

// Hash returns the content hash used as storage key and version of a compiled file.
func Hash(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// AssetURL returns the versioned url of an asset (it could be cached forever).
func AssetURL(path string, content string) string {
	return path + "?v=" + Hash(content)[:16]
}

// filters are the theme specific Liquid filters.
//
// note: go-liquid caches the filters by their type, therefore they can't have any state.
type filters struct{}

// AssetUrl returns the url of an assets/* file: {{ 'app.css' | asset_url }}
func (filters) AssetUrl(name any) string {
	return "/assets/" + url.PathEscape(fmt.Sprint(name))
}

// FileUrl returns the url of a record file: {{ record | file_url: 'image', '400x300' }}
//
// The second argument is a file field (its first file is used) or a file name.
func (filters) FileUrl(record any, file any, thumb any) string {
	m, _ := record.(map[string]any)
	name, _ := file.(string)
	if value, ok := m[name]; ok {
		name = scalarString(value)
	} else if !strings.Contains(name, ".") {
		return "" // unknown field (the stored file names always have an extension)
	}
	collection, id := scalarString(m["collectionId"]), scalarString(m["id"])
	if name == "" || collection == "" || id == "" {
		return ""
	}

	result := "/api/files/" + url.PathEscape(collection) + "/" + url.PathEscape(id) + "/" + url.PathEscape(name)
	if size, _ := thumb.(string); size != "" {
		result += "?thumb=" + url.QueryEscape(size)
	}
	return result
}

// Field returns a record field by its (dynamic) name: {{ record | field: section.settings.title_field }}
func (filters) Field(record any, name any) any {
	m, _ := record.(map[string]any)
	path, _ := name.(string)
	if m == nil || path == "" {
		return nil
	}
	value, _ := lookup(m, path)
	return value
}

// Json returns the value as JSON that is safe inside of a <script>.
func (filters) Json(value any) liquid.SafeHTML {
	raw, err := json.Marshal(value) // note: escapes <, > and &
	if err != nil {
		return "null"
	}
	return liquid.SafeHTML(raw)
}

// NewlineToBr replaces the standard filter that doesn't escape its input.
func (filters) NewlineToBr(value any) liquid.SafeHTML {
	str, isSafe := value.(liquid.SafeHTML)
	if !isSafe && value != nil {
		str = liquid.SafeHTML(html.EscapeString(liquid.UtilsToString(value)))
	}
	return liquid.SafeHTML(strings.ReplaceAll(strings.ReplaceAll(string(str), "\r\n", "\n"), "\n", "<br>\n"))
}

// previewHead lets the editor (the parent window) know the clicked section or block and shows the selection tools.
//
// The previews are sandboxed in an opaque origin, hence the "*" target (the messages have only element ids).
//
//go:embed preview.html
var previewHead string
