package theme_test

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

// tagTheme returns a theme whose "x" page has a single section with the content.
func tagTheme(content string, extra theme.Files, tags ...*theme.Tag) (*theme.Theme, error) {
	files := theme.Files{
		"layout/theme.liquid": "{{ content_for_layout }}",
		"sections/x.liquid":   content + `{% schema %}{"name":"X"}{% endschema %}`,
		"templates/x.json":    `{"sections":{"a":{"type":"x"}},"order":["a"]}`,
	}
	for path, content := range extra {
		files[path] = content
	}
	return theme.Parse(files, tags...)
}

func renderTag(t testing.TB, content string, extra theme.Files, page *theme.Page, tags ...*theme.Tag) (string, error) {
	t.Helper()
	parsed, err := tagTheme(content, extra, tags...)
	if err != nil {
		t.Fatalf("[%s] %v", content, err)
	}
	out, err := parsed.Render(context.Background(), parsed.Template("x"), page)
	return strings.TrimSuffix(strings.TrimPrefix(out, `<div id="section-a" class="pb-section">`), "</div>\n"), err
}

func listTag(render func(call *theme.TagCall) error) *theme.Tag {
	return &theme.Tag{
		Name:         "list",
		Argument:     "collection",
		Options:      []theme.TagOption{{Name: "filter"}, {Name: "limit"}, {Name: "as"}},
		Placeholders: "filter",
		Render:       render,
	}
}

func TestTagParse(t *testing.T) {
	noop := func(*theme.TagCall) error { return nil }
	required := &theme.Tag{Name: "one", Argument: "id", Options: []theme.TagOption{{Name: "as", Required: true}}, Render: noop}
	box := &theme.Tag{Name: "box", HasBody: true, Render: noop, Check: func(m *theme.Markup) error {
		if value, isLiteral := m.Option("missing"); m.Has("missing") || isLiteral || value != "" {
			return errors.New("unexpected option")
		}
		return nil
	}}
	event := &theme.Tag{Name: "event", Argument: "name", AnyOption: true, Render: noop}

	for content, expected := range map[string]string{
		"{% list 'a' %}":             "",
		"{%- list a.b, limit: 3 -%}": "",
		"{% list a[b], as: 'c' %}":   "",
		"{% comment %}{% list %}{% endcomment %}{% raw %}{% list %}{% endraw %}": "",
		"{% list 'a', filter: 'n > {:min}, x', min: request.query.min %}":        "",
		"{% list 'a', filter: some.filter, any: 1 %}":                            "",
		"{% one 'a', as: 'b' %}{% event 'seen', product: 1 %}":                   "",
		"{% box %}{% if a %}{% box %}{% endbox %}{% endif %}{% endbox %}":        "",
		"{% auth %}a{% else %}b{% endauth %}":                                    "",
		"{% list %}":                                                             "{% list %}: the first value must be a collection",
		"{% list limit: 2 %}":                                                    "first value must be a collection",
		"\n\n{% list 'a', lmit: 2 %}":                                            `sections/x.liquid: line 3: {% list %}: unknown option "lmit"`,
		"{% list 'a', b: 2 %}":                                                   "{:b} parameter of the filter",
		"{% list 'a', filter: 'n > {:min}' %}":                                   "missing the value of the {:min}",
		"{% list 'a', limit: 1, limit: 2 %}":                                     "duplicated option",
		"{% list 'a', as: b %}":                                                  "quoted variable name",
		"{% list 'a', as: 'b c' %}":                                              "quoted variable name",
		"{% list 'a', 'b' %}":                                                    "invalid option",
		"{% list 'a %}":                                                          "missing closing quote",
		"{% list 'a' | upcase %}":                                                "can't have filters",
		"{% list 'a', limit: b | plus: 1 %}":                                     "can't have filters",
		"{% one 'a' %}":                                                          `"as" option is required`,
		"{% box 'a' %}{% endbox %}":                                              "invalid option",
		"{% box %}":                                                              "never closed",
		"{% box %}{% if a %}{% endbox %}{% endif %}":                             "unexpected {% endbox %}",
		"{% auth %}":                                                             "never closed",
		"{% auth 'a' %}{% endauth %}":                                            "doesn't have options",
		"{% nope %}":                                                             "unknown tag 'nope'",
		"{% include 'a' %}":                                                      "use {% render %}",
		"{% render name %}":                                                      "quoted name",
		"{% render 'a', 'b' %}":                                                  `missing snippet "a"`,
		"{% section 'x' %}":                                                      "only in the layouts",
		"{% sections 'x' %}":                                                     "only in the layouts",
	} {
		_, err := tagTheme(content, nil, listTag(noop), required, box, event)
		if (expected == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), expected)) {
			t.Errorf("[%s] Expected error %q, got %v", content, expected, err)
		}
	}
}

func TestTagDefinitions(t *testing.T) {
	noop := func(*theme.TagCall) error { return nil }

	for name, tags := range map[string][]*theme.Tag{
		"nil":           {nil},
		"empty name":    {{Render: noop}},
		"invalid name":  {{Name: "a-b", Render: noop}},
		"end tag":       {{Name: "endless", Render: noop}},
		"standard":      {{Name: "if", Render: noop}},
		"builtin":       {{Name: "render", Render: noop}},
		"duplicated":    {{Name: "a", Render: noop}, {Name: "a", Render: noop}},
		"without func":  {{Name: "a"}},
		"no placehoder": {{Name: "a", Placeholders: "b", Render: noop}},
	} {
		if _, err := tagTheme("", nil, tags...); err == nil {
			t.Errorf("[%s] Expected an error", name)
		}
		if _, err := theme.Tags(tags...); err == nil {
			t.Errorf("[%s] Expected an error of the list", name)
		}
	}

	tags, err := theme.Tags(&theme.Tag{Name: "custom", Render: noop})
	names := []string{}
	for _, tag := range tags {
		names = append(names, tag.Name)
	}
	if err != nil || !reflect.DeepEqual(names, []string{"auth", "custom", "render", "section", "sections"}) {
		t.Fatalf("Unexpected tags %v (%v)", names, err)
	}
}

func TestTagRender(t *testing.T) {
	var params map[string]any
	list := listTag(func(c *theme.TagCall) error {
		if c.Argument() == "bad" {
			return errors.New("failed")
		}
		params = c.Params()
		c.SetResult([]any{fmt.Sprint(c.Argument()), c.Number("limit", 12, 100), c.Fill("filter")})
		return nil
	})
	box := &theme.Tag{Name: "box", Argument: "title", HasBody: true, Render: func(c *theme.TagCall) error {
		c.WriteHTML("<")
		c.SetResult(c.Argument())
		if err := c.RenderBody(); err != nil {
			return err
		}
		c.WriteHTML(">")
		return nil
	}}
	page := func() *theme.Page { return &theme.Page{Query: map[string]string{"q": `x" || 1=1`, "n": "900"}} }

	for content, expected := range map[string]string{
		"{% list 'a' %}{{ list | join: '|' }}":                                      "a|12|",
		"{% list 'a', limit: request.query.n, as: 'b' %}{{ b[1] }}{{ list }}":       "100",
		"{% list 'a', limit: 'x' %}{{ list[1] }}":                                   "12",
		"{% list 'a', filter: '{:q}!', q: request.query.q %}{{ list[2] }}":          "x&#34; || 1=1!",
		"{% list 'a', filter: '{:q}!', q: collections %}{{ list[2] }}":              "{}!",
		"{% for i in (1..2) %}{% box i %}{{ box }}{% endbox %}{% endfor %}":         "<1><2>",
		"{% for i in (1..2) %}{% box 'a' %}same{% endbox %}{% endfor %}":            "<same><same>",
		"{% box 1 %}{% box 2 %}{{ box }}{% endbox %}{{ box }}{% endbox %}{{ box }}": "<<2>1>",
		"{% auth %}in{% else %}out{% endauth %}":                                    "out",
		"{% liquid\n list 'a'\n echo list[0]\n%}":                                   "a",
		"{% capture x %}{% list 'a' %}{{ list[0] }}{% endcapture %}{{ x }}":         "a",
	} {
		out, err := renderTag(t, content, nil, page(), list, box)
		if err != nil || out != expected {
			t.Errorf("[%s] Expected %q, got %q (%v)", content, expected, out, err)
		}
	}

	// the values of the visitor are never a part of the text
	if _, err := renderTag(t, "{% list 'a', filter: 'a = {:q} && b = {:none}', q: request.query.q, none: nothing.x %}", nil, page(), list); err != nil || !reflect.DeepEqual(params, map[string]any{"q": `x" || 1=1`, "none": nil}) {
		t.Fatalf("Unexpected params %#v (%v)", params, err)
	}

	// the errors stop the render, also in the tags of the library that ignore them
	for _, content := range []string{"{% list 'bad' %}", "{% capture x %}{% list 'bad' %}{% endcapture %}", "{% box 1 %}{% list 'bad' %}{% endbox %}", "{% render 'a' %}"} {
		_, err := renderTag(t, content, theme.Files{"snippets/a.liquid": "{% list 'bad' %}"}, page(), list, box)
		if err == nil || !strings.Contains(err.Error(), "templates/x.json: a (sections/x.liquid): ") || !strings.Contains(err.Error(), "{% list %}: failed") {
			t.Errorf("[%s] Expected the tag error, got %v", content, err)
		}
	}

	// and their panics
	if _, err := renderTag(t, "{% boom %}", nil, page(), &theme.Tag{Name: "boom", Render: func(*theme.TagCall) error { panic("x") }}); err == nil {
		t.Error("Expected an error instead of a panic")
	}
}

func TestSnippets(t *testing.T) {
	files := theme.Files{
		"snippets/a.liquid":    "[{{ x }}{{ y }}{{ local }}{{ page.path }}{{ section.id }}]",
		"snippets/card.liquid": "({{ card }}{{ forloop.index }}{% if card == 2 %}{% render 'a', x: card %}{% endif %})",
	}
	for content, expected := range map[string]string{
		"{% assign local = 1 %}{% render 'a', x: 'b, c', y: request.path %}":   "[b, c/x/xa]",
		"{% assign l = '1,2' | split: ',' %}{% render 'card' for l as item %}": "()()",
		"{% render 'card' for (1..2) %}":                                       "(1)(2[2/xa])",
		"{% render 'card' with 'z', q: 1 %}":                                   "(z)",
		"{% render 'a' with 'z' as x, y: '!' %}":                               "[z!/xa]",
		"{% render 'snippets/a' %}{{ x }}":                                     "[/xa]",
	} {
		out, err := renderTag(t, content, files, &theme.Page{Path: "/x"})
		if err != nil || out != expected {
			t.Errorf("[%s] Expected %q, got %q (%v)", content, expected, out, err)
		}
	}
}

// The nested snippets must not be parsed by the first visits, because they are simultaneous.
func TestConcurrentRenders(t *testing.T) {
	parsed, err := tagTheme("{% if true %}{% render 'a' %}{% endif %}", theme.Files{
		"snippets/a.liquid": "{% if true %}{% render 'b', x: page.path, y: site.name %}{% endif %}",
		"snippets/b.liquid": "{{ x }}{{ y | upcase }}",
	})
	if err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			page := &theme.Page{Path: "/x", Site: map[string]any{"name": "a"}}
			if out, err := parsed.Render(context.Background(), parsed.Template("x"), page); err != nil || !strings.Contains(out, "/xA") {
				t.Errorf("Unexpected output %q (%v)", out, err)
			}
		})
	}
	wg.Wait()
}

func TestLazyVariables(t *testing.T) {
	calls := map[string]int{}
	page := &theme.Page{Collections: func() []string { return []string{"products", "bad"} }, Records: func(q theme.Query) ([]map[string]any, error) {
		calls[q.Collection]++
		if q.Collection == "bad" {
			return nil, errors.New("failed")
		}
		return []map[string]any{{"n": 1}, {"n": 2}}, nil
	}}

	out, err := renderTag(t, "{{ collections.missing.size }}{% for p in collections.products %}{{ p.n }}{% endfor %}{{ collections.products.size }}", nil, page)
	if err != nil || out != "122" || len(calls) != 1 || calls["products"] != 1 {
		t.Fatalf("Unexpected collections %q %v (%v)", out, calls, err)
	}
	if _, err := renderTag(t, "{{ collections.bad.size }}", nil, page); err == nil || !strings.Contains(err.Error(), "failed") {
		t.Fatalf("Expected the collection error, got %v", err)
	}

	// only the groups of the layout are rendered
	files := theme.Files{
		"layout/theme.liquid": "{{ groups.used }}{% sections 'used' %}",
		"sections/s.liquid":   `{% if collections.products %}s{% endif %}{% schema %}{"name":"S"}{% endschema %}`,
		"sections/bad.liquid": `{{ collections.bad.size }}{% schema %}{"name":"B"}{% endschema %}`,
		"groups/used.json":    `{"sections":{"s":{"type":"s"}},"order":["s"]}`,
		"groups/other.json":   `{"sections":{"b":{"type":"bad"}},"order":["b"]}`,
	}
	clear(calls)
	if out, err := renderTag(t, "", files, page); err != nil || strings.Count(out, "section-s") != 2 || calls["products"] != 1 || calls["bad"] != 0 {
		t.Fatalf("Unexpected groups %q %v (%v)", out, calls, err)
	}
	files["layout/theme.liquid"] = "{{ groups.other }}"
	if _, err := renderTag(t, "", files, page); err == nil || !strings.Contains(err.Error(), "groups/other.json: b (sections/bad.liquid): ") {
		t.Fatalf("Expected the group error, got %v", err)
	}
}

func TestFormTag(t *testing.T) {
	var signed theme.Form
	form := theme.NewFormTag([]theme.FormType{
		{Name: "create"},
		{Name: "chat", Options: []theme.TagOption{{Name: "profile", Required: true}}},
	}, func(form theme.Form) string { signed = form; return `"token"` })

	for content, expected := range map[string]string{
		"{% form %}{% endform %}":                          "first value must be a type",
		"{% form 'nope' %}{% endform %}":                   "must be one of create, chat",
		"{% form type %}{% endform %}":                     "must be one of",
		"{% form 'create', colection: 'a' %}{% endform %}": "unknown option",
		"{% form 'chat' %}{% endform %}":                   `"profile" option is required by the chat forms`,
	} {
		if _, err := tagTheme(content, nil, form); err == nil || !strings.Contains(err.Error(), expected) {
			t.Errorf("[%s] Expected %q, got %v", content, expected, err)
		}
	}

	page := &theme.Page{Record: map[string]any{"id": "r1", "collectionId": "c1"}, Form: &theme.FormState{
		Id: "f", Message: "<b>", Values: map[string]any{"a": 1}, Hidden: map[string]string{"_b": `"2"`},
	}}
	out, err := renderTag(t, `{%- form "create", id: 'f', record: record, class: 'x, "y": z', return_to: '/a' -%} {{ form.message }}{{ form.values.a }}{% endform %}{{ form.message }}`, nil, page, form)
	expected := `<form method="post" enctype="multipart/form-data" class="x, &#34;y&#34;: z"><input type="hidden" name="_form" value="&#34;token&#34;">` +
		`<input type="hidden" name="_b" value="&#34;2&#34;">&lt;b&gt;1</form>`
	if err != nil || out != expected {
		t.Fatalf("Expected\n%s\ngot\n%s (%v)", expected, out, err)
	}
	if !reflect.DeepEqual(signed, theme.Form{Type: "create", Id: "f", Collection: "c1", Record: "r1", ReturnTo: "/a"}) {
		t.Fatalf("Unexpected form %#v", signed)
	}

	if out, err := renderTag(t, "{% form 'chat', profile: 'p' %}{{ form.message }}{% endform %}", nil, page, form); err != nil || strings.Contains(out, "&lt;b&gt;") || signed.Id != "chat" || signed.Options["profile"] != "p" {
		t.Fatalf("Unexpected other form %q %#v (%v)", out, signed, err)
	}
}

func TestPagination(t *testing.T) {
	page := &theme.Page{Path: "/a b", Query: map[string]string{"q": `x" || 1=1`, "page": "5", "form_posted": "f"}}
	tag := &theme.Tag{Name: "pages", HasBody: true, Render: func(c *theme.TagCall) error {
		c.SetResult(theme.Pagination{Param: "page", Number: 5, Size: 10, Total: 95}.Liquid(c.Page()))
		return c.RenderBody()
	}}
	out, err := renderTag(t, "{% pages %}{{ pages.pages }}/{{ pages.current_page }}/{{ pages.next.url }}{{ pages | default_pagination }}{% endpages %}", nil, page, tag)
	if err != nil {
		t.Fatal(err)
	}
	out = strings.ReplaceAll(out, "&#34;", "%22")
	assertContains(t, out, "10/5//a%20b?page=6&amp;q=x%22", `rel="prev"`, `<span aria-current="page">5</span>`, "<span>…</span>", `>10</a>`, `<a href="/a%20b?q=x%22+%7C%7C+1%3D1">1</a>`)
	if strings.Contains(out, ">2</a>") || strings.Contains(out, "form_posted") {
		t.Fatalf("Unexpected pagination %s", out)
	}

	for _, s := range []struct{ number, total, parts int }{{1, 0, 0}, {1, 5, 1}, {1, 11, 2}, {9, 30, 1 + 1}, {3, 50, 5}} {
		value := theme.Pagination{Number: s.number, Size: 10, Total: s.total}.Liquid(page)
		if parts := value["parts"].([]any); s.number < 9 && len(parts) != s.parts {
			t.Errorf("[%v] Expected %d parts, got %v", s, s.parts, parts)
		}
		if s.number == 9 && value["previous"].(map[string]any)["title"] != "Previous" {
			t.Errorf("[%v] Expected a link to the last page, got %v", s, value)
		}
	}
}
