package theme_test

import (
	"context"
	"encoding/json"
	"maps"
	"strings"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

func parse(t testing.TB, extra theme.Files) (*theme.Theme, error) {
	t.Helper()
	files := theme.DefaultFiles()
	maps.Copy(files, extra)
	return theme.Parse(files, appTags()...)
}

// appTags are the tags used by the default theme that are provided by the app.
func appTags() []*theme.Tag {
	list := func(name string, hasBody bool) *theme.Tag {
		return &theme.Tag{Name: name, Argument: "source", AnyOption: true, HasBody: hasBody, Render: func(call *theme.TagCall) error {
			call.SetResult(map[string]any{"items": []any{}})
			if hasBody {
				return call.RenderBody()
			}
			return nil
		}}
	}
	types := []theme.FormType{{Name: "create"}, {Name: "update"}, {Name: "logout"}, {Name: "chat", Options: []theme.TagOption{{Name: "profile"}}}}

	return []*theme.Tag{
		theme.NewFormTag(types, func(theme.Form) string { return "" }),
		list("search", false), list("similar", false), list("paginate", true),
	}
}

func render(t testing.TB, extra theme.Files, name string, page *theme.Page) string {
	t.Helper()
	th, err := parse(t, extra)
	if err != nil {
		t.Fatal(err)
	}
	page.Site = map[string]any{"name": "Acme"}
	out, err := th.Render(context.Background(), th.Template(name), page)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func assertContains(t testing.TB, out string, expected ...string) {
	t.Helper()
	for _, v := range expected {
		if !strings.Contains(out, v) {
			t.Fatalf("Missing %q in\n%s", v, out)
		}
	}
}

func TestDefaultTheme(t *testing.T) {
	out := render(t, nil, "404", &theme.Page{})
	assertContains(t, out, "<title>Page not found · Acme</title>", ">404</h1>", "/assets/theme.css", "/assets/sections.css?v=", "doesn&#39;t exist")
	if strings.Contains(out, "data-pb-section") {
		t.Fatal("Unexpected preview attributes")
	}
	assertContains(t, render(t, nil, "404", &theme.Page{Preview: true}), `data-pb-section="main"`, "pb-website")

	// all sections and blocks work with their default values
	th, _ := parse(t, nil)
	for name := range th.Sections() {
		render(t, theme.Files{"templates/x.json": `{"sections":{"a":{"type":"` + name + `"}},"order":["a"]}`}, "x", &theme.Page{})
	}
	for name := range th.Blocks() {
		render(t, theme.Files{"templates/x.json": `{"sections":{"a":{"type":"content","blocks":{"b":{"type":"` + name + `"}},"order":["b"]}},"order":["a"]}`}, "x", &theme.Page{})
	}
}

func TestRecordPage(t *testing.T) {
	record, err := theme.Normalize(map[string]any{"id": "r1", "collectionId": "c1", "name": "Red <b>shirt</b>", "price": 10.0, "image": []string{"a b.png"}, "link": "javascript:alert(1)"})
	if err != nil {
		t.Fatal(err)
	}

	out := render(t, theme.Files{"templates/product.json": `{
		"route": "/products/{id}", "source": {"collection": "products"}, "title": "{name}",
		"sections": {
			"hero": {"type": "hero", "settings": {"title": "{name} {unknown} ${price}", "image": "{image}"}},
			"body": {"type": "content", "order": ["t", "u", "cols"], "blocks": {
				"t": {"type": "text", "settings": {"text": "<p onclick=\"x()\">{name}<script>bad()</script><a href=\"javascript:x\">l</a></p>"}},
				"u": {"type": "button", "settings": {"url": "{link}"}},
				"cols": {"type": "columns", "order": ["n", "off"], "blocks": {"n": {"type": "heading", "settings": {"text": "nested"}}, "off": {"type": "heading", "settings": {"text": "hidden-block"}, "disabled": true}}}
			}}
		},
		"order": ["hero", "body"]
	}`}, "product", &theme.Page{Record: record})

	assertContains(t, out,
		"<title>Red &lt;b&gt;shirt&lt;/b&gt; · Acme</title>",
		"<h1>Red &lt;b&gt;shirt&lt;/b&gt; {unknown} $10</h1>",
		`src="/api/files/c1/r1/a%20b.png"`,
		`<p>Red &lt;b&gt;shirt&lt;/b&gt;<a href="">l</a></p>`,
		`>nested</h2></div>`,
	)
	for _, v := range []string{"javascript:", "onclick", "bad()", "hidden-block"} {
		if strings.Contains(out, v) {
			t.Fatalf("Unexpected %q in\n%s", v, out)
		}
	}
}

func TestRecordsSetting(t *testing.T) {
	var got theme.Query
	page := &theme.Page{Records: func(q theme.Query) ([]map[string]any, error) {
		got = q
		return []map[string]any{{"id": "1", "slug": "a b", "name": "First", "collectionId": "c1"}, {"id": "2", "slug": "c", "name": "Second"}}, nil
	}}
	out := render(t, theme.Files{"templates/x.json": `{"sections":{"a":{"type":"record-list","settings":{"records":{"collection":"posts","sort":"-created"},"link_prefix":"/blog/","link_field":"slug"}}},"order":["a"]}`}, "x", page)
	assertContains(t, out, "<strong>First</strong>", "<strong>Second</strong>", `href="/blog/a`)
	if strings.Contains(out, "<img") {
		t.Fatalf("Unexpected image of a record without an image field in\n%s", out)
	}
	if got.Collection != "posts" || got.Sort != "-created" || got.Limit != 12 {
		t.Fatalf("Unexpected query %v", got)
	}
}

func TestRichTextField(t *testing.T) {
	record := map[string]any{"id": "1", "body": "<p>Hello {id} <strong>you</strong></p><script>bad()</script><p onclick=\"x\">b</p>", "note": "1 < 2"}
	out := render(t, theme.Files{"templates/p.json": `{"route":"/p/{id}","source":{"collection":"p"},"sections":{"a":{"type":"section","blocks":{"t":{"type":"text","settings":{"text":"<p>{body}</p><p>{note}</p>"}}},"order":["t"]}},"order":["a"]}`}, "p", &theme.Page{Record: record})
	assertContains(t, out, "><p>Hello {id} <strong>you</strong></p><p>b</p><p>1 &lt; 2</p></div>")
}

// All presets are valid and render something in the editor, even without images and records.
func TestPresets(t *testing.T) {
	th, err := parse(t, nil)
	if err != nil {
		t.Fatal(err)
	}
	total := 0
	for name, schema := range th.Sections() {
		for _, p := range schema.Presets {
			total++
			raw, _ := json.Marshal(theme.Template{Sections: map[string]*theme.Node{"a": {Type: name, Settings: p.Settings, Blocks: p.Blocks, Order: p.Order}}, Order: []string{"a"}})
			for _, preview := range []bool{true, false} {
				out := render(t, theme.Files{"templates/x.json": string(raw)}, "x", &theme.Page{Preview: preview})
				if strings.Contains(out, "Liquid error") || strings.Contains(out, "{{") || strings.Contains(out, "{%") {
					t.Fatalf("[%s] Unexpected output\n%s", p.Name, out)
				}
			}
		}
	}
	if total < 30 {
		t.Fatalf("Expected at least 30 section presets, got %d", total)
	}

	if _, err := parse(t, theme.Files{"sections/x.liquid": `{% schema %}{"name":"X","presets":[{"name":"Bad","blocks":{"a":{"type":"nope"}},"order":["a"]}],"blocks":["*"]}{% endschema %}`}); err == nil || !strings.Contains(err.Error(), `invalid preset "Bad"`) {
		t.Fatalf("Expected a preset error, got %v", err)
	}
	if _, err := parse(t, theme.Files{"blocks/x.liquid": `{% schema %}{"name":"X","repeat":"nope"}{% endschema %}`}); err == nil || !strings.Contains(err.Error(), "repeat") {
		t.Fatalf("Expected a repeat error, got %v", err)
	}
	// the shorthand of a single preset
	th, err = parse(t, theme.Files{"sections/x.liquid": `{% schema %}{"name":"X","preset":{"type":"x"}}{% endschema %}`})
	if err != nil || len(th.Sections()["x"].Presets) != 1 {
		t.Fatalf("Unexpected presets %v", err)
	}
}

func TestRepeatedBlocks(t *testing.T) {
	files := theme.Files{
		"templates/product.json": `{"route":"/products/{handle}","source":{"collection":"products"},"sections":{},"order":[]}`,
		"templates/x.json": `{"sections":{"a":{"type":"section","order":["list","after"],"blocks":{
			"list":{"type":"records","settings":{"records":{"collection":"products"}},"order":["name","group"],"blocks":{
				"name":{"type":"heading","settings":{"text":"{name}","url":"{record_url}"}},
				"group":{"type":"group","order":["price"],"blocks":{"price":{"type":"price","settings":{"value":"{price}"}}}}
			}},
			"after":{"type":"heading","settings":{"text":"{name}"}}
		}}},"order":["a"]}`,
	}
	page := &theme.Page{Preview: true, Records: func(q theme.Query) ([]map[string]any, error) {
		return []map[string]any{
			{"id": "1", "collectionName": "products", "handle": "red shirt", "name": "Red", "price": 10},
			{"id": "2", "collectionName": "products", "handle": "cap", "name": "Cap", "price": 5},
		}, nil
	}}

	out := render(t, files, "x", page)
	// the blocks after the repeated ones don't have a record
	assertContains(t, out, `<a href="/products/red%20shirt">Red</a>`, `<a href="/products/cap">Cap</a>`, ">$10</p>", ">$5</p>", ">{name}</h2>")
	if total := strings.Count(out, `data-pb-block="price"`); total != 2 {
		t.Fatalf("Expected 2 prices, got %d", total)
	}

	// samples only in the editor
	files["templates/x.json"] = strings.Replace(files["templates/x.json"], `{"collection":"products"}}`, `{"collection":""}}`, 1)
	assertContains(t, render(t, files, "x", &theme.Page{Preview: true}), "Example product")
	if out := render(t, files, "x", &theme.Page{}); strings.Contains(out, "Example product") {
		t.Fatalf("Unexpected sample in\n%s", out)
	}
}

func TestPath(t *testing.T) {
	th, err := parse(t, theme.Files{"templates/p.json": `{"route":"/{slug}","source":{"collection":"x"},"sections":{},"order":[]}`})
	if err != nil {
		t.Fatal(err)
	}
	for slug, expected := range map[string]string{"camisa-roja": "/camisa-roja", "ñandú": "/ñandú", "": "", "..": "", "a/b": "", "api": "", "a\nb": ""} {
		path, err := th.Template("p").Path(map[string]any{"slug": slug})
		if (err != nil) != (expected == "") || (err == nil && path != expected) {
			t.Fatalf("[%q] Unexpected %q, %v", slug, path, err)
		}
	}
}

func TestParseErrors(t *testing.T) {
	section := func(body string) string { return body + `{% schema %}{"name":"X"}{% endschema %}` }

	for name, s := range map[string]struct {
		files    theme.Files
		expected string
	}{
		"path":              {theme.Files{"assets/../x.js": ""}, "invalid theme file path"},
		"recursive snippet": {theme.Files{"snippets/a.liquid": "{% render 'a' %}"}, "recursive"},
		"mutual recursion":  {theme.Files{"snippets/a.liquid": "{% render 'b' %}", "snippets/b.liquid": "{% render 'a' %}"}, "recursive"},
		"missing snippet":   {theme.Files{"sections/x.liquid": section("{% render 'nope' %}")}, `sections/x.liquid: line 1: {% render %}: missing snippet "nope"`},
		"liquid syntax":     {theme.Files{"sections/x.liquid": section("{% if a %}")}, "sections/x.liquid: the {% if %} tag was never closed"},
		"missing schema":    {theme.Files{"sections/x.liquid": "x"}, "schema"},
		"setting type":      {theme.Files{"sections/x.liquid": `{% schema %}{"name":"X","settings":[{"type":"html","id":"a"}]}{% endschema %}`}, "unknown setting type"},
		"unknown section":   {theme.Files{"templates/x.json": `{"sections":{"a":{"type":"nope"}},"order":["a"]}`}, `unknown type "nope"`},
		"order":             {theme.Files{"templates/x.json": `{"sections":{"a":{"type":"hero"}},"order":[]}`}, "isn't in the order"},
		"block not allowed": {theme.Files{"templates/x.json": `{"sections":{"a":{"type":"hero","blocks":{"b":{"type":"image"}},"order":["b"]}},"order":["a"]}`}, "isn't allowed"},
		"color injection":   {theme.Files{"config/settings.json": `{"accent":"red;}</style>"}`}, "invalid color value"},
		"private key":       {theme.Files{"config/settings_schema.json": `[{"type":"public_key","id":"key","label":"K"}]`, "config/settings.json": `{"key":"pb_sk_abc"}`}, "invalid public_key value"},
		"reserved route":    {theme.Files{"templates/api.json": `{"sections":{},"order":[]}`}, "reserved"},
		"duplicated route":  {theme.Files{"templates/a.json": `{"route":"/b","sections":{},"order":[]}`, "templates/b.json": `{"sections":{},"order":[]}`}, "already used"},
		"source route":      {theme.Files{"templates/a.json": `{"route":"/b","source":{"collection":"x"},"sections":{},"order":[]}`}, "record field"},
		"json":              {theme.Files{"templates/a.json": `{"nope":1}`}, "templates/a.json: invalid json"},
	} {
		t.Run(name, func(t *testing.T) {
			done := make(chan error, 1)
			go func() { _, err := parse(t, s.files); done <- err }()
			select {
			case err := <-done:
				if err == nil || !strings.Contains(err.Error(), s.expected) {
					t.Fatalf("Expected %q, got %v", s.expected, err)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("Timeout")
			}
		})
	}
}

func TestRenderTimeout(t *testing.T) {
	th, err := parse(t, theme.Files{
		"sections/x.liquid": `{% for i in (1..100000) %}{% for j in (1..100000) %}{% endfor %}{% endfor %}{% schema %}{"name":"X"}{% endschema %}`,
		"templates/x.json":  `{"sections":{"a":{"type":"x"}},"order":["a"]}`,
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := th.Render(ctx, th.Template("x"), &theme.Page{}); err == nil {
		t.Fatal("Expected a timeout error")
	}
}

func TestTemplateMatch(t *testing.T) {
	source := &theme.Source{Collection: "products"}

	for name, s := range map[string]struct {
		tpl      *theme.Template
		path     string
		expected string
	}{
		"static":           {&theme.Template{Route: "/about"}, "/about", `[{}]`},
		"other static":     {&theme.Template{Route: "/about"}, "/about/x", `null`},
		"404":              {&theme.Template{FileName: "404"}, "", `null`},
		"single":           {&theme.Template{Route: "/p/{handle}", Source: source}, "/p/a b", `[{"handle":"a b"}]`},
		"empty value":      {&theme.Template{Route: "/p/{handle}", Source: source}, "/p/", `[]`},
		"separator":        {&theme.Template{Route: "/p/{handle}", Source: source}, "/p/a/b", `[]`},
		"suffix":           {&theme.Template{Route: "/p/{id}.html", Source: source}, "/p/1.html.html", `[{"id":"1.html"}]`},
		"many segments":    {&theme.Template{Route: "/{author.name}/{id}", Source: source}, "/ann/1", `[{"author.name":"ann","id":"1"}]`},
		"ambiguous":        {&theme.Template{Route: "/{a}-{b}", Source: source}, "/1-2-3", `[{"a":"1","b":"2-3"},{"a":"1-2","b":"3"}]`},
		"repeated":         {&theme.Template{Route: "/{a}/{a}", Source: source}, "/1/2", `[]`},
		"reserved":         {&theme.Template{Route: "/{a}", Source: source}, "/api", `null`},
		"multibyte values": {&theme.Template{Route: "/{a}-{b}", Source: source}, "/ñ-ü", `[{"a":"ñ","b":"ü"}]`},
	} {
		raw, _ := json.Marshal(s.tpl.Match(s.path))
		if string(raw) != s.expected {
			t.Errorf("[%s] Expected %s, got %s", name, s.expected, raw)
		}
	}
}
