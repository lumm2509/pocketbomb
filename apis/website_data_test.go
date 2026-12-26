package apis_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
)

func newWebsiteDataTest(t testing.TB) (*websiteTest, *tests.EmbeddingsFakeServer, map[string]*core.Record) {
	w, _ := newWebsiteAuthTest(t)
	server := tests.NewEmbeddingsFakeServer(t, map[string][]float64{"zapato": {1, 0, 0}, "bota": {0.9, 0.1, 0}, "calzado": {1, 0.05, 0}, "mesa": {0, 1, 0}})
	w.Settings().LLM = core.LLMConfig{Providers: []core.LLMProviderConfig{{Name: "fake", Provider: llm.ProviderGemini, BaseURL: server.URL, Enabled: true}}}
	if err := w.Save(w.Settings()); err != nil {
		t.Fatal(err)
	}

	products, _ := w.FindCollectionByNameOrId("products")
	records := map[string]*core.Record{}
	for i, name := range []string{"zapato", "bota", "mesa", "bota oculta"} {
		record := core.NewRecord(products)
		record.Load(map[string]any{"name": name, "handle": "h" + strconv.Itoa(i), "price": (i + 1) * 10, "cost": "secret", "active": name != "bota oculta"})
		if err := w.Save(record); err != nil {
			t.Fatal(err)
		}
		if err := w.SaveVectors(context.Background(), record, core.VectorContent{Field: "name"}); err != nil {
			t.Fatal(err)
		}
		records[name] = record
	}

	return w, server, records
}

func (w *websiteTest) saveListPage(content string) {
	w.t.Helper()
	w.mustSave(map[string]any{
		"sections/list.liquid": content + `{% schema %}{"name":"List"}{% endschema %}`,
		"templates/list.json":  `{"sections":{"main":{"type":"list"}},"order":["main"]}`,
	})
}

func TestWebsiteDataTags(t *testing.T) {
	t.Parallel()

	w, _, _ := newWebsiteDataTest(t)

	w.saveListPage(`A:{% for p in collections.products %}[{{ p.name }}{{ p.cost }}]{% endfor %}
B:{% query 'products', filter: 'price >= {:min} && name ~ {:name}', min: request.query.min, name: request.query.name, sort: '-price' %}{% for p in query.items %}<{{ p.name }}>{% endfor %}
C:{% paginate 'products', by: 2, sort: 'price' %}{% for p in paginate.items %}({{ p.name }}){% endfor %}{{ paginate.total }}{{ paginate | default_pagination }}{% endpaginate %}`)

	body := w.do(http.MethodGet, "/list?min=20&name=a", "", nil).Body.String()
	expectBody(t, body, []string{"[zapato][bota][mesa]\n", "B:<mesa><bota>\n", "C:(zapato)(bota)3<nav", `href="/list?min=20&amp;name=a&amp;page=2"`}, []string{"oculta", "secret"})

	body = w.do(http.MethodGet, "/list?page=2", "", nil).Body.String()
	expectBody(t, body, []string{"C:(mesa)3<nav"}, nil)

	// the visitors can't change the filter
	for _, value := range []string{`" || name != "`, `' || 1=1 || name = '`, `\" || active = false || name = \"`, "{:min}", "@request.auth.id"} {
		res := w.do(http.MethodGet, "/list?min=0&name="+url.QueryEscape(value), "", nil)
		if res.Code != http.StatusOK {
			t.Fatalf("[%s] Expected 200, got %d", value, res.Code)
		}
		expectBody(t, res.Body.String(), []string{"B:\n"}, []string{"oculta"})
	}

	// the errors that don't depend on the visitor are reported on save
	for _, content := range []string{
		`{% query 'missing' %}`,
		`{% query 'products', filter: 'cost = 1' %}`,
		`{% query 'products', filter: '@request.auth.id = 1' %}`,
		`{% query 'products', typo: 1 %}`,
		`{% paginate 'products' %}`,
	} {
		res := w.save(w.owner, map[string]any{"sections/list.liquid": content + `{% schema %}{"name":"List"}{% endschema %}`})
		if res.Code != http.StatusBadRequest {
			t.Fatalf("[%s] Expected 400, got %d", content, res.Code)
		}
	}
}

func TestWebsiteSearch(t *testing.T) {
	t.Parallel()

	w, embeddings, records := newWebsiteDataTest(t)
	base := len(embeddings.Batches())
	paid := func() int { return len(embeddings.Batches()) - base }

	page := func(options string) string {
		return `{% search 'products', query: request.query.q, limit: 2` + options + ` %}{{ search.semantic }}:{% for p in search.items %}({{ p.name }}){% endfor %};`
	}

	w.saveListPage(page(""))
	server := httptest.NewServer(w.mux)
	defer server.Close()

	// guests: by text and free
	guest := newWebsiteBrowser(t, server)
	for query, expected := range map[string]string{
		"bot": "false:(bota);", "calzado": "false:;", "BOTA  a": "false:(bota);", "%": "false:;", "": "false:;", "secret": "false:;", `" || 1=1 || "`: "false:;",
	} {
		_, body := guest.get("/list?q=" + url.QueryEscape(query))
		expectBody(t, body, []string{expected}, []string{"oculta"})
	}
	if paid() != 0 {
		t.Fatalf("Expected no paid requests, got %d", paid())
	}

	// signed in: by meaning, only with the accessible records and a single request for each text
	user := newWebsiteBrowser(t, server)
	user.login("/list", "test@example.com")
	for _, query := range []string{"calzado", "Calzado", " calzado "} {
		_, body := user.get("/list?q=" + url.QueryEscape(query))
		expectBody(t, body, []string{"true:(zapato)(bota);"}, []string{"oculta"})
	}
	if paid() != 1 {
		t.Fatalf("Expected 1 paid request, got %d", paid())
	}

	// a failure of the provider isn't an error of the page
	embeddings.Status = http.StatusInternalServerError
	if res, body := user.get("/list?q=mesa"); res.StatusCode != http.StatusOK || !strings.Contains(body, "false:(mesa);") {
		t.Fatalf("Unexpected fallback %d %s", res.StatusCode, body)
	}
	embeddings.Status = http.StatusOK

	// guests allowed by the theme, with a limit
	w.saveListPage(page(", guests: true"))
	before := paid()
	for i := range 40 {
		if res, _ := guest.get("/list?q=calzado" + strconv.Itoa(i)); res.StatusCode != http.StatusOK {
			t.Fatalf("Expected 200, got %d", res.StatusCode)
		}
	}
	if n := paid() - before; n == 0 || n > 30 {
		t.Fatalf("Expected at most 30 paid requests, got %d", n)
	}

	// similar records
	before = paid()
	w.mustSave(map[string]any{
		"sections/product.liquid":  `{% similar record, limit: 2 %}S:{% for p in similar.items %}({{ p.name }}){% endfor %};{% schema %}{"name":"P"}{% endschema %}`,
		"templates/product.json":   `{"route":"/p/{handle}","source":{"collection":"products"},"sections":{"main":{"type":"product"}},"order":["main"]}`,
		"sections/articles.liquid": `{% similar record, collection: 'products', filter: 'price > {:min}', min: 25 %}S:{% for p in similar.items %}({{ p.name }}){% endfor %};{% schema %}{"name":"A"}{% endschema %}`,
		"templates/cross.json":     `{"route":"/x/{handle}","source":{"collection":"products"},"sections":{"main":{"type":"articles"}},"order":["main"]}`,
	})
	_, body := guest.get("/p/h0")
	expectBody(t, body, []string{"S:(bota)(mesa);"}, []string{"oculta"})
	_, body = guest.get("/x/h0")
	expectBody(t, body, []string{"S:(mesa);"}, nil)
	if paid() != before {
		t.Fatal("Expected the similar records to be free")
	}

	// the source must be accessible too
	products, _ := w.FindCollectionByNameOrId("products")
	products.ListRule = types.Pointer(`active = true && handle != "h0"`)
	if err := w.Save(products); err != nil {
		t.Fatal(err)
	}
	w.saveListPage(`{% query 'notes' %}{% assign fake = record %}{% similar fake %}{{ similar.items.size }};`)
	if res := w.do(http.MethodGet, "/p/h0", "", nil); res.Code != http.StatusNotFound {
		t.Fatalf("Expected 404 for %s, got %d", records["zapato"].Id, res.Code)
	}
}

func TestWebsitePreviewAsUser(t *testing.T) {
	t.Parallel()

	w, _ := newWebsiteAuthTest(t)
	user, _ := w.FindAuthRecordByEmail("users", "test@example.com")
	w.note(user.Id, "Mine")

	preview := func(token string, userId string) *httptest.ResponseRecorder {
		return w.do(http.MethodPost, "/api/website/themes/published/preview", `{"template":"notes","userId":"`+userId+`"}`, map[string]string{"Authorization": token})
	}
	content := func(res *httptest.ResponseRecorder) string {
		data := map[string]string{}
		if err := json.Unmarshal(res.Body.Bytes(), &data); err != nil || res.Code != http.StatusOK {
			t.Fatalf("Unexpected preview %d %s", res.Code, res.Body)
		}
		return w.do(http.MethodGet, data["url"], "", nil).Body.String()
	}

	expectBody(t, content(preview(w.owner, user.Id)), []string{"Hi test@example.com", "Mine"}, nil)
	expectBody(t, content(preview(w.owner, "")), nil, []string{"Hi", "Mine"})
	if res := preview(w.owner, "missing"); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d", res.Code)
	}

	extCreateStaff(t, w.TestApp, "writer@example.com", core.Permissions{System: map[string]string{core.PermissionResourceWebsite: core.PermissionLevelWrite}})
	_, staff := extStaffSession(t, w.TestApp, "writer@example.com")
	if res := preview(staff, user.Id); res.Code != http.StatusForbidden {
		t.Fatalf("Expected 403 for a staff member that isn't an Owner, got %d", res.Code)
	}
	expectBody(t, content(preview(staff, "")), nil, []string{"Hi", "Mine"})
}

// The sections of the default theme with real records.
func TestWebsiteDefaultSections(t *testing.T) {
	t.Parallel()

	w, _, _ := newWebsiteDataTest(t)
	page := func(section string, extra string) string {
		return `{` + extra + `"sections":{"main":{"type":"` + section + `","settings":{"collection":"products"SETTINGS}}},"order":["main"]}`
	}
	w.mustSave(map[string]any{
		"templates/shop.json":    strings.Replace(page("record-pages", ""), "SETTINGS", `,"per_page":2,"sort":"price"`, 1),
		"templates/search.json":  strings.Replace(page("search", ""), "SETTINGS", "", 1),
		"templates/product.json": strings.Replace(page("similar", `"route":"/p/{handle}","source":{"collection":"products"},`), "SETTINGS", "", 1),
		"templates/account.json": `{"sections":{"main":{"type":"account"}},"order":["main"]}`,
	})
	server := httptest.NewServer(w.mux)
	defer server.Close()
	b := newWebsiteBrowser(t, server)

	_, body := b.get("/shop")
	expectBody(t, body, []string{`href="/p/h0"`, "<strong>zapato</strong>", `href="/shop?page=2"`}, []string{"mesa", "oculta"})
	_, body = b.get("/search?q=mes")
	expectBody(t, body, []string{`value="mes"`, "<strong>mesa</strong>"}, []string{"<strong>bota", "No results"})
	_, body = b.get("/search?q=nada")
	expectBody(t, body, []string{"No results"}, nil)
	_, body = b.get("/p/h0")
	expectBody(t, body, []string{"You may also like", "<strong>bota</strong>"}, []string{"<strong>zapato", "oculta"})

	_, body = b.get("/account")
	expectBody(t, body, []string{"Sign in to your account", "register=1"}, nil)
	_, body = b.login("/account", "test@example.com")
	expectBody(t, body, []string{"Your account", "test@example.com", `name="name"`, `"isAuth":true`}, nil)
	_, body = b.post("/account", url.Values{theme.FormField: {inputValue(t, body, theme.FormField, 0)}, "name": {"New name"}}, nil)
	expectBody(t, body, []string{"Saved.", `value="New name"`}, nil)
}
