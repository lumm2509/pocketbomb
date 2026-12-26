package apis_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
)

func TestWebsiteSections(t *testing.T) {
	t.Parallel()

	w, _, _ := newWebsiteDataTest(t)
	w.saveListPage(`{% paginate 'products', by: 2, sort: 'price' %}{% for p in paginate.items %}({{ p.name }}){% endfor %}{{ paginate | default_pagination }}{% endpaginate %}`)
	w.mustSave(map[string]any{
		"sections/extra.liquid":  `E:{{ request.path }}:{{ record.name }}:{{ section.settings.title }}{% schema %}{"name":"Extra","settings":[{"type":"text","id":"title","label":"T","default":"hello"}]}{% endschema %}`,
		"sections/broken.liquid": `{% query 'missing' %}{% schema %}{"name":"Broken"}{% endschema %}`,
		"templates/product.json": `{"route":"/p/{handle}","source":{"collection":"products"},"sections":{},"order":[]}`,
	})

	get := func(path string) (*httptest.ResponseRecorder, map[string]*string) {
		t.Helper()
		res := w.do(http.MethodGet, path, "", nil)
		sections := map[string]*string{}
		if strings.HasPrefix(res.Header().Get("Content-Type"), "application/json") {
			_ = json.Unmarshal(res.Body.Bytes(), &sections)
		}
		return res, sections
	}

	// a single one, with the query of the page but without the parameter in its links
	res, _ := get("/list?page=2&x=1&section_id=main")
	expectBody(t, res.Body.String(), []string{`<div id="section-main"`, "(mesa)", `href="/list?x=1"`}, []string{"<html", "section_id", "zapato", "oculta"})
	if res.Header().Get("ETag") == "" || res.Header().Get("Vary") == "" {
		t.Fatalf("Unexpected headers %v", res.Header())
	}

	// more than one, also the ones of the groups and the unused files
	_, sections := get("/p/h0?sections=extra,header,missing")
	if len(sections) != 3 || sections["extra"] == nil || !strings.Contains(*sections["extra"], "E:/p/h0:zapato:hello") || sections["missing"] != nil {
		t.Fatalf("Unexpected sections %v", sections)
	}
	_, sections = get("/list?sections[]=main&sections[]=extra")
	if sections["main"] == nil || !strings.Contains(*sections["main"], "(zapato)(bota)") || sections["extra"] == nil {
		t.Fatalf("Unexpected sections %v", sections)
	}

	for path, status := range map[string]int{
		"/list?section_id=missing":        404,
		"/list?section_id=":               400,
		"/list?section_id=../x":           400,
		"/list?sections=a,b,c,d,e,f":      400,
		"/missing?section_id=extra":       404,
		"/p/h3?section_id=extra":          404, // the record isn't accessible
		"/list?sections=broken":           200,
		"/list?section_id=snippets/image": 400,
	} {
		if res, _ := get(path); res.Code != status {
			t.Fatalf("[%s] Expected %d, got %d %s", path, status, res.Code, res.Body)
		}
	}
}

func TestWebsiteFormSections(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	b := newWebsiteBrowser(t, server)
	b.login("/notes", "test@example.com")

	type response struct {
		Success  bool
		Id       string
		Errors   map[string]string
		Redirect string
		Sections map[string]*string
	}
	submit := func(token string, title string, params string, headers map[string]string) (*http.Response, response) {
		t.Helper()
		res, body := b.post("/notes?"+params, url.Values{theme.FormField: {token}, "title": {title}}, headers)
		result := response{}
		if err := json.Unmarshal([]byte(body), &result); err != nil {
			t.Fatalf("Invalid json %s", body)
		}
		return res, result
	}

	_, page := b.get("/notes")
	create, logout := inputValue(t, page, theme.FormField, 0), inputValue(t, page, theme.FormField, 1)

	res, result := submit(create, "First", "sections=main,missing", nil)
	if res.StatusCode != 200 || !result.Success || result.Id == "" || result.Sections["missing"] != nil || res.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("Unexpected response %d %v %v", res.StatusCode, result, res.Header)
	}
	expectBody(t, *result.Sections["main"], []string{"<article>First", "<i>saved</i>"}, []string{"sections="})

	res, result = submit(create, strings.Repeat("x", 30), "sections=main", nil)
	if res.StatusCode != 400 || result.Success || result.Errors["title"] == "" {
		t.Fatalf("Unexpected response %d %v", res.StatusCode, result)
	}
	expectBody(t, *result.Sections["main"], []string{`value="xxxxx`, "First"}, []string{"saved"})

	// nothing is changed by the invalid requests
	if res, _ := submit(create, "Bad", "sections=a,b,c,d,e,f", nil); res.StatusCode != 400 {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}
	if res, _ := submit(create, "Bad", "sections=main", map[string]string{"Origin": "https://evil.example"}); res.StatusCode != 403 {
		t.Fatalf("Expected 403, got %d", res.StatusCode)
	}
	if res, _ := submit("forged", "Bad", "sections=main", nil); res.StatusCode != 400 {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}
	if total, _ := w.CountRecords("notes"); total != 1 {
		t.Fatalf("Expected 1 note, got %d", total)
	}

	// the sections are the ones of the new state
	_, result = submit(logout, "", "sections=main", nil)
	if result.Redirect != "/" {
		t.Fatalf("Unexpected redirect %q", result.Redirect)
	}
	expectBody(t, *result.Sections["main"], []string{">in</a>"}, []string{"First", "test@example.com"})
}

func TestWebsiteChat(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	fake := tests.NewLLMFakeServer(t)
	w.Settings().LLM = core.LLMConfig{
		DefaultProvider: "fake",
		Logs:            core.LLMLogsConfig{Enabled: true, MaxDays: 7},
		Providers:       []core.LLMProviderConfig{{Name: "fake", Provider: llm.ProviderOpenAICompatible, BaseURL: fake.URL, APIKey: "k", DefaultModel: "m", Enabled: true}},
		Profiles: []core.LLMProfile{
			{Name: "support", Rule: types.Pointer(""), Quotas: core.LLMProfileQuotas{PerGuestIP: core.LLMQuota{Requests: 3, Window: core.LLMQuotaWindowHour}}},
			{Name: "members", Rule: types.Pointer("@request.auth.id != ''")},
		},
	}
	if err := w.Save(w.Settings()); err != nil {
		t.Fatal(err)
	}
	page := func(profile string) string {
		return `{"sections":{"main":{"type":"section","blocks":{"chat-1":{"type":"chat","settings":{"profile":"` + profile + `"}}},"order":["chat-1"]}},"order":["main"]}`
	}
	w.mustSave(map[string]any{"templates/chat.json": page("support"), "templates/members.json": page("members")})

	b := newWebsiteBrowser(t, server)
	send := func(path string, message string, body string) (*http.Response, string) {
		t.Helper()
		values := url.Values{theme.FormField: {inputValue(t, body, theme.FormField, 0)}, "message": {message}}
		if strings.Contains(body, `name="_history"`) {
			values.Set("_history", inputValue(t, body, "_history", 0))
		}
		return b.post(path, values, nil)
	}

	// without JS
	_, body := b.get("/chat")
	res, body := send("/chat", `{"a": 1} <b>`, body)
	if res.StatusCode != 200 || res.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatalf("Unexpected response %d %v", res.StatusCode, res.Header)
	}
	expectBody(t, body, []string{"Hello from fake", "&lt;b&gt;"}, []string{"<b>"})

	// with sections, the conversation continues
	_, body = send("/chat?sections=main", "second", body)
	result := struct{ Sections map[string]string }{}
	if err := json.Unmarshal([]byte(body), &result); err != nil {
		t.Fatal(err)
	}
	if html := result.Sections["main"]; strings.Count(html, "Hello from fake</p>") != 2 || strings.Count(html, "chat__message--user") != 2 {
		t.Fatalf("Unexpected conversation %s", html)
	}

	// invalid message, then the last one of the quota and the error
	_, page1 := b.get("/chat")
	if res, _ := send("/chat", strings.Repeat("x", 4001), page1); res.StatusCode != 400 {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}
	send("/chat", "third", page1)
	res, body = send("/chat", "fourth", page1)
	if res.StatusCode != 429 {
		t.Fatalf("Expected 429, got %d", res.StatusCode)
	}
	expectBody(t, body, []string{`role="alert"`, `value="fourth"`}, nil)

	// the rule of the profile, with the session of the visitor
	_, body = b.get("/members")
	if res, _ := send("/members", "hi", body); res.StatusCode != 403 {
		t.Fatalf("Expected 403, got %d", res.StatusCode)
	}
	_, body = b.login("/members", "test@example.com")
	res, body = send("/members", "hi", body)
	if res.StatusCode != 200 {
		t.Fatalf("Expected 200, got %d", res.StatusCode)
	}
	expectBody(t, body, []string{"Hello from fake"}, nil)
}

func TestWebsiteClientData(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	w.mustSave(map[string]any{"templates/about.json": strings.Replace(aboutTemplate, `{`, `{"title":"</script><b>",`, 1)})
	b := newWebsiteBrowser(t, server)

	_, body := b.get("/about")
	expectBody(t, body, []string{`<script>window.PocketBomb={`, `"isAuth":false`, `"designMode":false`, `"root":"/"`}, []string{"</script><b>", "client.js"})

	_, body = b.login("/about", "test@example.com")
	start := strings.Index(body, "window.PocketBomb=")
	data := body[start : start+strings.Index(body[start:], "</script>")]
	expectBody(t, data, []string{`"isAuth":true`}, []string{"test@example.com", "token", "oken\""})

	for _, path := range []string{"/api/website/client.js", "/api/website/auth/token"} {
		if res := w.do(http.MethodPost, path, "", nil); res.Code != http.StatusNotFound {
			t.Fatalf("[%s] Expected 404, got %d", path, res.Code)
		}
	}
}

func TestWebsiteLayoutSections(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	section := func(content string) string { return content + `{% schema %}{"name":"S"}{% endschema %}` }
	layout := `<html><head>{{ content_for_header }}</head><body>{% sections 'header' %}{% section 'tip' %}{{ content_for_layout }}</body></html>`
	w.mustSave(map[string]any{"templates/about.json": aboutTemplate, "sections/tip.liquid": section("TIP {{ request.path }}"), "layout/theme.liquid": layout,
		"groups/header.json": `{"sections":{"top":{"type":"tip"}},"order":["top"]}`})

	body := w.do(http.MethodGet, "/about", "", nil).Body.String()
	expectBody(t, body, []string{`id="section-tip"`, "TIP /about", `id="section-top"`}, nil)

	for path, content := range map[string]string{
		"layout/theme.liquid": strings.Replace(layout, "'tip'", "'nope'", 1),
		"sections/tip.liquid": section("{% section 'tip' %}"),
		"snippets/x.liquid":   "{% section 'tip' %}",
	} {
		if res := w.save(w.owner, map[string]any{path: content}); res.Code != http.StatusBadRequest {
			t.Fatalf("[%s] Expected 400, got %d", path, res.Code)
		}
	}
}
