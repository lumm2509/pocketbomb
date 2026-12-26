package theme

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// NotFoundTemplate is the name of the template of the missing pages.
const NotFoundTemplate = "404"

// ReservedSegments are the first path segments that can't be used by the pages.
var ReservedSegments = []string{"api", "_", "application", "oauth2", "assets", ".well-known"}

// maxRouteMatches limits the candidates of the ambiguous routes, e.g. "/{a}-{b}".
const maxRouteMatches = 20

var routeRegex = regexp.MustCompile(`^/[^\s?#%\\\x00-\x1f]*$`)

func isReservedPath(path string) bool {
	first, _, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
	return slices.Contains(ReservedSegments, strings.ToLower(first))
}

// splitRoute returns the names of the placeholders and the texts around them, e.g. "/p/", "" and "id" for "/p/{id}".
func (t *Template) splitRoute() (literals []string, params []string) {
	for _, m := range paramRegex.FindAllStringSubmatch(t.Route, -1) {
		params = append(params, m[1])
	}
	return paramRegex.Split(t.Route, -1), params
}

// checkRoute validates the route and sets the default one.
func (t *Template) checkRoute() error {
	if t.FileName == NotFoundTemplate {
		if t.Route != "" || t.Source != nil {
			return errors.New("the 404 template can't have a route or source")
		}
		return nil
	}

	if t.Route == "" && t.Source == nil {
		t.Route = "/" + t.FileName
		if t.FileName == "index" {
			t.Route = "/"
		}
	}
	if len(t.Route) > 1 {
		t.Route = strings.TrimRight(t.Route, "/")
	}
	literals, params := t.splitRoute()

	if !routeRegex.MatchString(t.Route) || strings.ContainsAny(strings.Join(literals, "x"), "{}") || strings.Contains(t.Route, "//") ||
		slices.ContainsFunc(strings.Split(t.Route, "/"), func(s string) bool { return s == "." || s == ".." }) {
		return fmt.Errorf("invalid route %q", t.Route)
	}
	if isReservedPath(t.Route) {
		return fmt.Errorf("the route %q is reserved", t.Route)
	}

	hasParams := len(params) > 0
	if t.Source != nil && (t.Source.Collection == "" || !hasParams) {
		return errors.New(`the templates with a source must have a collection and a route with a record field, e.g. "/products/{id}"`)
	}
	if t.Source == nil && hasParams {
		return errors.New("the routes with a record field must have a source")
	}

	return nil
}

// Path returns the page path for the provided record (nil for the templates without source).
func (t *Template) Path(record map[string]any) (string, error) {
	if t.Source == nil {
		return t.Route, nil
	}

	literals, params := t.splitRoute()

	var path strings.Builder
	path.WriteString(literals[0])
	for i, name := range params {
		value, _ := lookup(record, name)
		str := scalarString(value)
		if str == "" || str == "." || str == ".." || strings.ContainsFunc(str, func(r rune) bool { return r == '/' || r == '\\' || r < ' ' }) {
			return "", fmt.Errorf("the record value of {%s} can't be used in a path", name)
		}
		path.WriteString(str)
		path.WriteString(literals[i+1])
	}

	if isReservedPath(path.String()) {
		return "", fmt.Errorf("the path %q is reserved", path.String())
	}
	return path.String(), nil
}

// recordURL returns the url of the first template that has a page for the record.
func (t *Theme) recordURL(record map[string]any) string {
	name, id := scalarString(record["collectionName"]), scalarString(record["collectionId"])
	for _, tpl := range t.sources {
		if tpl.Source.Collection != name && tpl.Source.Collection != id {
			continue
		}
		if path, err := tpl.Path(record); err == nil {
			return (&url.URL{Path: path}).EscapedPath()
		}
	}
	return ""
}

// withURLs returns the Liquid value of the records, with the path of their page.
func (t *Theme) withURLs(records []map[string]any) []any {
	result := make([]any, len(records))
	for i, record := range records {
		if _, ok := record[recordURLParam]; !ok {
			record[recordURLParam] = t.recordURL(record)
		}
		result[i] = record
	}
	return result
}

// Match returns the values that the route placeholders would need to
// generate the path (nil if it isn't possible).
//
// There is more than one candidate only if a path segment has many placeholders. It
// doesn't check that the record really exists (see [Template.Path] for the opposite operation).
func (t *Template) Match(path string) []map[string]string {
	if t.FileName == NotFoundTemplate {
		return nil
	}
	if t.Source == nil {
		if t.Route == path {
			return []map[string]string{{}}
		}
		return nil
	}

	literals, params := t.splitRoute()
	rest, ok := strings.CutPrefix(path, literals[0])
	if !ok || isReservedPath(path) {
		return nil
	}

	result := []map[string]string{}
	values := make([]string, len(params))

	var visit func(i int, rest string)
	visit = func(i int, rest string) {
		if len(result) >= maxRouteMatches {
			return
		}
		if i == len(values) {
			if match := matchParams(params, values); rest == "" && match != nil {
				result = append(result, match)
			}
			return
		}

		literal := literals[i+1]
		for end := 1; end <= len(rest); end++ {
			if rest[end-1] == '/' || rest[end-1] == '\\' {
				return // the values can't have separators
			}
			// the last placeholder has a single possible end
			if i == len(values)-1 && len(rest)-end != len(literal) {
				continue
			}
			if next, ok := strings.CutPrefix(rest[end:], literal); ok {
				values[i] = rest[:end]
				visit(i+1, next)
			}
		}
	}
	visit(0, rest)

	return result
}

// matchParams returns the values by their name (nil if a repeated placeholder would have different ones).
func matchParams(params []string, values []string) map[string]string {
	result := make(map[string]string, len(values))
	for i, name := range params {
		if old, ok := result[name]; ok && old != values[i] {
			return nil
		}
		result[name] = values[i]
	}
	return result
}
