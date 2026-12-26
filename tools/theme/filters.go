package theme

import (
	"encoding/json"
	"fmt"
	"html"
	"net/url"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// filters are the theme specific Liquid filters. The name of a filter is the one of its method in snake case.
//
// note: the library caches the filters by their type, therefore they can't have any state.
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
	size, _ := thumb.(string)
	return fileURL(m, name, size)
}

func fileURL(m map[string]any, name string, thumb string) string {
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
	if thumb != "" {
		result += "?thumb=" + url.QueryEscape(thumb)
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
