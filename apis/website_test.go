package apis_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/lumm2509/pocketbomb/apis"
	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

type websiteTest struct {
	*tests.TestApp
	t     testing.TB
	mux   http.Handler
	owner string
}

func newWebsiteTest(t testing.TB, publicFS fs.FS, indexFallback bool) *websiteTest {
	t.Helper()

	app := newDevTestApp(t)
	t.Cleanup(func() {
		_ = app.OnTerminate().Trigger(&core.TerminateEvent{App: app}, func(e *core.TerminateEvent) error { return nil })
		app.Cleanup()
	})

	r, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if publicFS != nil {
		r.GET("/{path...}", apis.Website(publicFS, indexFallback))
	} else {
		r.Route("", "/", apis.Website(nil, false))
	}
	mux, err := r.BuildMux()
	if err != nil {
		t.Fatal(err)
	}

	products := core.NewBaseCollection("products")
	products.ListRule = types.Pointer("active = true")
	products.ViewRule = types.Pointer("")
	products.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "handle"},
		&core.TextField{Name: "cost", Hidden: true},
		&core.NumberField{Name: "price"},
		&core.BoolField{Name: "active"},
	)
	if err := app.Save(products); err != nil {
		t.Fatal(err)
	}

	return &websiteTest{TestApp: app, t: t, mux: mux, owner: mustOwnerToken(t, app)}
}

func (w *websiteTest) do(method string, url string, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, url, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	w.mux.ServeHTTP(rec, req)
	return rec
}

func (w *websiteTest) save(token string, files map[string]any) *httptest.ResponseRecorder {
	raw, _ := json.Marshal(map[string]any{"files": files})
	return w.do(http.MethodPatch, "/api/website/themes/published/files", string(raw), map[string]string{"Authorization": token})
}

func (w *websiteTest) mustSave(files map[string]any) string {
	w.t.Helper()
	res := w.save(w.owner, files)
	if res.Code != http.StatusOK {
		w.t.Fatalf("Unexpected save response %d %s", res.Code, res.Body.String())
	}
	return res.Body.String()
}

func (w *websiteTest) product(handle string, name string, active bool) *core.Record {
	w.t.Helper()
	collection, err := w.FindCollectionByNameOrId("products")
	if err != nil {
		w.t.Fatal(err)
	}
	record := core.NewRecord(collection)
	record.Load(map[string]any{"handle": handle, "name": name, "active": active, "price": 10, "cost": "secret-cost"})
	if err := w.Save(record); err != nil {
		w.t.Fatal(err)
	}
	return record
}

func (w *websiteTest) expect(url string, status int, contains ...string) {
	w.t.Helper()
	res := w.do(http.MethodGet, url, "", nil)
	if res.Code != status {
		w.t.Fatalf("[%s] Expected %d, got %d %s", url, status, res.Code, res.Body.String())
	}
	for _, v := range contains {
		if !strings.Contains(res.Body.String(), v) {
			w.t.Fatalf("[%s] Missing %q in %s", url, v, res.Body.String())
		}
	}
}

const (
	productTemplate = `{"route":"/products/{handle}","source":{"collection":"products"},"title":"{name}","sections":{"main":{"type":"hero","settings":{"title":"{name}","text":"{price} {cost}"}}},"order":["main"]}`
	indexTemplate   = `{"sections":{"list":{"type":"record-list","settings":{"records":{"collection":"products","sort":"name"},"link_prefix":"/products/","link_field":"handle"}}},"order":["list"]}`
	aboutTemplate   = `{"sections":{"main":{"type":"hero","settings":{"title":"About us"}}},"order":["main"]}`
)

func TestWebsiteFallback(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)

	w.expect("/", http.StatusNotFound, ">404</h1>")
	w.expect("/missing/page", http.StatusNotFound, ">404</h1>")
	w.expect("/404", http.StatusNotFound, ">404</h1>")
	w.expect("/assets/theme.css", http.StatusOK, "box-sizing")

	for _, url := range []string{"/api/missing", "/_/missing", "/application/missing", "/application", "/assets/missing.css"} {
		w.expect(url, http.StatusNotFound, `"status":404`)
	}
	if res := w.do(http.MethodPost, "/missing", "", nil); res.Code != http.StatusNotFound || !strings.Contains(res.Body.String(), `"status":404`) {
		t.Fatalf("Unexpected POST response %d %s", res.Code, res.Body.String())
	}
	if res := w.do(http.MethodGet, "/missing", "", map[string]string{"Accept": "application/json"}); !strings.Contains(res.Body.String(), `"status":404`) {
		t.Fatalf("Unexpected json response %s", res.Body.String())
	}
}

func TestWebsitePagesLifecycle(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	shirt := w.product("red-shirt", "Red shirt", true)
	w.product("draft", "Draft", false)

	w.mustSave(map[string]any{
		"templates/index.json":   indexTemplate,
		"templates/about.json":   aboutTemplate,
		"templates/product.json": productTemplate,
	})

	w.expect("/", http.StatusOK, "<strong>Red shirt</strong>", `href="/products/red-shirt"`)
	w.expect("/about", http.StatusOK, "<h1>About us</h1>")
	// the hidden field isn't replaced
	w.expect("/products/red-shirt", http.StatusOK, "<title>Red shirt", "<h1>Red shirt</h1>", "10 {cost}")
	w.expect("/products/draft", http.StatusNotFound, ">404</h1>")

	// headers
	res := w.do(http.MethodGet, "/about", "", nil)
	if res.Header().Get("Content-Type") != "text/html; charset=utf-8" || res.Header().Get("ETag") == "" {
		t.Fatalf("Unexpected headers %v", res.Header())
	}
	if res := w.do(http.MethodGet, "/about", "", map[string]string{"If-None-Match": res.Header().Get("ETag")}); res.Code != http.StatusNotModified {
		t.Fatalf("Expected 304, got %d", res.Code)
	}
	if res := w.do(http.MethodGet, "/about/?a=1", "", nil); res.Code != http.StatusMovedPermanently || res.Header().Get("Location") != "/about?a=1" {
		t.Fatalf("Unexpected redirect %d %s", res.Code, res.Header().Get("Location"))
	}

	// an invalid change doesn't affect the published pages
	for name, files := range map[string]map[string]any{
		"json":           {"templates/about.json": `{`},
		"liquid":         {"sections/hero.liquid": "{% if %}"},
		"private source": {"templates/x.json": strings.ReplaceAll(productTemplate, `"products"`, `"_superusers"`)},
		"private list":   {"templates/index.json": strings.Replace(indexTemplate, `"products"`, `"demo1"`, 1)},
		"filter":         {"templates/index.json": strings.Replace(indexTemplate, `"sort":"name"`, `"filter":"cost != ''"`, 1)},
	} {
		if res := w.save(w.owner, files); res.Code != http.StatusBadRequest {
			t.Fatalf("[%s] Expected 400, got %d %s", name, res.Code, res.Body.String())
		}
	}
	w.expect("/about", http.StatusOK, "<h1>About us</h1>")
	w.expect("/", http.StatusOK, "<strong>Red shirt</strong>")

	// the records changes are visible immediately
	shirt.Set("name", "Blue shirt")
	shirt.Set("handle", "blue-shirt")
	if err := w.Save(shirt); err != nil {
		t.Fatal(err)
	}
	w.expect("/products/blue-shirt", http.StatusOK, "<h1>Blue shirt</h1>")
	w.expect("/products/red-shirt", http.StatusNotFound)
	w.expect("/", http.StatusOK, "<strong>Blue shirt</strong>")

	w.product("cap", "Cap", true)
	w.expect("/products/cap", http.StatusOK, "<h1>Cap</h1>")
	w.expect("/", http.StatusOK, "<strong>Cap</strong>", "<strong>Blue shirt</strong>")

	if err := w.Delete(shirt); err != nil {
		t.Fatal(err)
	}
	w.expect("/products/blue-shirt", http.StatusNotFound, ">404</h1>")
	if res := w.do(http.MethodGet, "/", "", nil); strings.Contains(res.Body.String(), "Blue shirt") {
		t.Fatal("Expected the deleted record to be removed from the list")
	}

	// not public anymore
	products, _ := w.FindCollectionByNameOrId("products")
	products.ListRule = nil
	if err := w.Save(products); err != nil {
		t.Fatal(err)
	}
	w.expect("/products/cap", http.StatusNotFound, ">404</h1>")
	if res := w.do(http.MethodGet, "/", "", nil); res.Code != http.StatusOK || strings.Contains(res.Body.String(), "Cap") {
		t.Fatalf("Unexpected private record in %s", res.Body.String())
	}

	// deleted page and restored default file
	w.mustSave(map[string]any{"templates/about.json": nil})
	w.expect("/about", http.StatusNotFound)
}

// The API rules are checked on every visit, always as a guest.
func TestWebsiteVisitRules(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.product("cap", "Cap", true)
	w.mustSave(map[string]any{"templates/index.json": indexTemplate, "templates/product.json": productTemplate})

	setRule := func(rule string) {
		t.Helper()
		products, err := w.FindCollectionByNameOrId("products")
		if err != nil {
			t.Fatal(err)
		}
		products.ListRule = &rule
		if err := w.Save(products); err != nil {
			t.Fatal(err)
		}
	}

	setRule(`@request.query.code = "abc"`)
	w.expect("/products/cap", http.StatusNotFound)
	w.expect("/products/cap?code=abc", http.StatusOK, "<h1>Cap</h1>")
	w.expect("/?code=abc", http.StatusOK, "<strong>Cap</strong>")

	setRule(`@request.auth.id != ""`)
	for _, url := range []string{"/products/cap", "/"} {
		if res := w.auth(http.MethodGet, url, "", w.owner); strings.Contains(res.Body.String(), "Cap") {
			t.Fatalf("[%s] Expected the page to be rendered as a guest", url)
		}
	}
}

func TestWebsiteRoutes(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.product("a-b", `Say "hi" ü`, true)
	w.product("same", "First", true)
	w.product("same", "Second", true)

	w.mustSave(map[string]any{
		"templates/combined.json": strings.Replace(productTemplate, "/products/{handle}", "/c/{handle}-{price}", 1),
		"templates/name.json":     strings.Replace(productTemplate, "/products/{handle}", "/n/{name}", 1),
		"templates/product.json":  productTemplate,
		"templates/static.json":   strings.Replace(aboutTemplate, `{"sections"`, `{"route":"/products/a-b","sections"`, 1),
	})

	w.expect("/c/a-b-10", http.StatusOK, "<h1>Say")
	w.expect("/c/a-b-11", http.StatusNotFound)
	w.expect("/n/Say%20%22hi%22%20%C3%BC", http.StatusOK, "<h1>Say")
	w.expect("/n/say%20%22hi%22%20%C3%BC", http.StatusNotFound)
	w.expect("/products/a-b", http.StatusOK, "About us") // the pages without a source have precedence
	w.expect("/products/same", http.StatusOK)
	w.expect("/products/", http.StatusNotFound)
	w.expect("/products/same/other", http.StatusNotFound)

	// the hidden fields can't be used to find the records
	res := w.save(w.owner, map[string]any{"templates/cost.json": strings.Replace(productTemplate, "/products/{handle}", "/cost/{cost}", 1)})
	w.expect("/cost/secret-cost", http.StatusNotFound)
	if !strings.Contains(res.Body.String(), "cost") {
		t.Fatalf("Expected a warning about the route, got %d %s", res.Code, res.Body.String())
	}
}

func TestWebsiteConcurrentVisits(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.product("cap", "Cap", true)
	w.mustSave(map[string]any{"templates/index.json": indexTemplate, "templates/product.json": productTemplate})

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			for range 15 {
				if res := w.do(http.MethodGet, "/", "", nil); res.Code != http.StatusOK || !strings.Contains(res.Body.String(), "<strong>Cap</strong>") {
					t.Errorf("Unexpected home %d %s", res.Code, res.Body.String())
				}
				if res := w.do(http.MethodGet, "/products/cap", "", nil); res.Code != http.StatusOK || !strings.Contains(res.Body.String(), "<h1>Cap</h1>") {
					t.Errorf("Unexpected product %d %s", res.Code, res.Body.String())
				}
			}
		})
		if i%4 == 0 {
			w.mustSave(map[string]any{"templates/about.json": aboutTemplate, "assets/x.js": strconv.Itoa(i)})
		}
	}
	wg.Wait()
	w.expect("/assets/x.js", http.StatusOK, "4")
}

func BenchmarkWebsiteVisit(b *testing.B) {
	w := newWebsiteTest(b, nil, false)
	for _, db := range []dbx.Builder{w.ConcurrentDB(), w.NonconcurrentDB()} {
		db.(*dbx.DB).QueryLogFunc, db.(*dbx.DB).ExecLogFunc = nil, nil // printed by the dev apps
	}
	for i := range 24 {
		w.product("product-"+strconv.Itoa(i), "Product "+strconv.Itoa(i), true)
	}
	w.mustSave(map[string]any{
		"templates/index.json":   indexTemplate,
		"templates/product.json": productTemplate,
		"templates/catalog.json": `{"sections":{"main":{"type":"record-pages","settings":{"collection":"products","per_page":12,"title_field":"name"}},"similar":{"type":"tags"}},"order":["main","similar"]}`,
		"sections/tags.liquid": `{% query 'products', filter: 'name ~ {:n}', n: request.query.n, limit: 5 %}{% for p in query.items %}{{ p.name }}{% endfor %}
{% record 'products', filter: 'handle = {:h}', h: 'product-3', as: 'p' %}{{ p.name }}{% auth %}in{% else %}out{% endauth %}{% schema %}{"name":"Tags"}{% endschema %}`,
	})

	for _, url := range []string{"/", "/products/product-1", "/catalog?page=2&n=1"} {
		b.Run(url, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				if res := w.do(http.MethodGet, url, "", nil); res.Code != http.StatusOK {
					b.Fatal(res.Code)
				}
			}
		})
	}
}

func TestWebsitePublicFiles(t *testing.T) {
	t.Parallel()

	files := fstest.MapFS{"robots.txt": {Data: []byte("robots")}, "docs/index.html": {Data: []byte("docs")}}

	w := newWebsiteTest(t, files, true)
	w.mustSave(map[string]any{"templates/about.json": aboutTemplate})
	w.expect("/robots.txt", http.StatusOK, "robots")
	w.expect("/docs/", http.StatusOK, "docs")
	w.expect("/about", http.StatusOK, "About us")
	w.expect("/missing", http.StatusNotFound, ">404</h1>")

	files["index.html"] = &fstest.MapFile{Data: []byte("spa")}
	w.expect("/about", http.StatusOK, "spa")
}

func TestWebsitePermissions(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)

	level := func(email string, level string) string {
		extCreateStaff(t, w.TestApp, email, core.Permissions{System: map[string]string{core.PermissionResourceWebsite: level}})
		_, token := extStaffSession(t, w.TestApp, email)
		return token
	}
	reader := level("web-reader@example.com", core.PermissionLevelRead)
	writer := level("web-writer@example.com", core.PermissionLevelWrite)

	content := map[string]any{"templates/about.json": aboutTemplate}
	code := map[string]any{"assets/x.js": "1"}

	for name, s := range map[string]struct {
		token  string
		files  map[string]any
		status int
	}{
		"guest":          {"", content, http.StatusUnauthorized},
		"reader":         {reader, content, http.StatusForbidden},
		"writer content": {writer, content, http.StatusOK},
		"writer code":    {writer, code, http.StatusForbidden},
		"writer mixed":   {writer, map[string]any{"templates/about.json": aboutTemplate, "layout/theme.liquid": nil}, http.StatusForbidden},
		"owner code":     {w.owner, code, http.StatusOK},
	} {
		if res := w.save(s.token, s.files); res.Code != s.status {
			t.Fatalf("[%s] Expected %d, got %d %s", name, s.status, res.Code, res.Body.String())
		}
	}

	res := w.do(http.MethodGet, "/api/website/themes/published", "", map[string]string{"Authorization": reader})
	if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), `"canEditCode":false`) || !strings.Contains(res.Body.String(), `"path":"/about"`) {
		t.Fatalf("Unexpected info %d %s", res.Code, res.Body.String())
	}
	if res := w.do(http.MethodGet, "/api/website/themes/published", "", nil); res.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", res.Code)
	}

	// preview: not published, sandboxed and with the same code restriction
	raw, _ := json.Marshal(map[string]any{"template": "about", "files": map[string]any{"templates/about.json": strings.Replace(aboutTemplate, "About us", "Draft title", 1)}})
	res = w.do(http.MethodPost, "/api/website/themes/published/preview", string(raw), map[string]string{"Authorization": writer})
	preview := struct{ URL string }{}
	if err := json.Unmarshal(res.Body.Bytes(), &preview); err != nil || res.Code != http.StatusOK {
		t.Fatalf("Unexpected preview response %d %s", res.Code, res.Body.String())
	}
	w.expect(preview.URL, http.StatusOK, "Draft title", "data-pb-section")
	if csp := w.do(http.MethodGet, preview.URL, "", nil).Header().Get("Content-Security-Policy"); !strings.HasPrefix(csp, "sandbox allow-scripts;") {
		t.Fatalf("Unexpected preview CSP %q", csp)
	}
	w.expect("/about", http.StatusOK, "About us")
	w.expect("/api/website/preview/missing", http.StatusNotFound)

	res = w.do(http.MethodPost, "/api/website/themes/published/preview", `{"template":"about","files":{"assets/x.js":"2"}}`, map[string]string{"Authorization": writer})
	if res.Code != http.StatusForbidden {
		t.Fatalf("Expected 403, got %d", res.Code)
	}
}

func (w *websiteTest) auth(method string, url string, body string, token string) *httptest.ResponseRecorder {
	return w.do(method, url, body, map[string]string{"Authorization": token})
}

func (w *websiteTest) upload(token string, name string, content []byte) *httptest.ResponseRecorder {
	w.t.Helper()
	body := &bytes.Buffer{}
	mp := multipart.NewWriter(body)
	part, err := mp.CreateFormFile("file", name)
	if err != nil {
		w.t.Fatal(err)
	}
	_, _ = part.Write(content)
	_ = mp.Close()
	return w.do(http.MethodPost, "/api/website/media", body.String(), map[string]string{"Authorization": token, "Content-Type": mp.FormDataContentType()})
}

func TestWebsiteMedia(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)

	img := image.NewRGBA(image.Rect(0, 0, 1000, 500))
	raw := &bytes.Buffer{}
	if err := png.Encode(raw, img); err != nil {
		t.Fatal(err)
	}

	if res := w.upload("", "a.png", raw.Bytes()); res.Code != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", res.Code)
	}
	// the type is detected from the content
	if res := w.upload(w.owner, "a.png", []byte("<html><script>alert(1)</script></html>")); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d %s", res.Code, res.Body.String())
	}

	res := w.upload(w.owner, "My photo.png", raw.Bytes())
	item := struct{ Id, URL, Title, Type string }{}
	if err := json.Unmarshal(res.Body.Bytes(), &item); err != nil || res.Code != http.StatusOK || item.Title != "My photo.png" || item.Type != "image/png" {
		t.Fatalf("Unexpected upload response %d %s", res.Code, res.Body.String())
	}

	original := w.do(http.MethodGet, item.URL, "", nil)
	thumb := w.do(http.MethodGet, item.URL+"?thumb=480x0", "", nil)
	if original.Code != http.StatusOK || !bytes.Equal(original.Body.Bytes(), raw.Bytes()) || !strings.Contains(original.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("Unexpected file response %d %v", original.Code, original.Header())
	}
	if cfg, err := png.DecodeConfig(thumb.Body); err != nil || cfg.Width != 480 {
		t.Fatalf("Unexpected thumb %v %v", cfg, err)
	}
	// unknown sizes aren't generated
	if other := w.do(http.MethodGet, item.URL+"?thumb=481x0", "", nil); !bytes.Equal(other.Body.Bytes(), raw.Bytes()) {
		t.Fatal("Expected the original file")
	}
	w.expect("/api/website/media/"+item.Id+"/other.png", http.StatusNotFound)

	if res := w.auth(http.MethodGet, "/api/website/media?search=photo", "", w.owner); !strings.Contains(res.Body.String(), item.Id) {
		t.Fatalf("Missing file in %s", res.Body.String())
	}
	if res := w.auth(http.MethodGet, "/api/website/media?search=missing", "", w.owner); strings.Contains(res.Body.String(), item.Id) {
		t.Fatalf("Unexpected file in %s", res.Body.String())
	}

	if res := w.auth(http.MethodDelete, "/api/website/media/"+item.Id, "", w.owner); res.Code != http.StatusNoContent {
		t.Fatalf("Expected 204, got %d %s", res.Code, res.Body.String())
	}
	w.expect(item.URL, http.StatusNotFound)
	w.expect(item.URL+"?thumb=480x0", http.StatusNotFound)
}

func TestWebsiteVersions(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.mustSave(map[string]any{"templates/about.json": aboutTemplate})
	w.mustSave(map[string]any{"templates/about.json": strings.Replace(aboutTemplate, "About us", "Second", 1), "assets/x.js": "1"})
	w.expect("/about", http.StatusOK, "Second")

	versions := []struct{ Id string }{}
	res := w.auth(http.MethodGet, "/api/website/themes/published/versions", "", w.owner)
	if err := json.Unmarshal(res.Body.Bytes(), &versions); err != nil || len(versions) != 3 { // + the initial state
		t.Fatalf("Unexpected versions %d %s", res.Code, res.Body.String())
	}

	extCreateStaff(t, w.TestApp, "writer@example.com", core.Permissions{System: map[string]string{core.PermissionResourceWebsite: core.PermissionLevelWrite}})
	_, writer := extStaffSession(t, w.TestApp, "writer@example.com")
	if res := w.auth(http.MethodPost, "/api/website/themes/published/versions/"+versions[1].Id+"/restore", "", writer); res.Code != http.StatusForbidden {
		t.Fatalf("Expected 403 because of the code file, got %d", res.Code)
	}

	restore := func(id string) {
		t.Helper()
		if res := w.auth(http.MethodPost, "/api/website/themes/published/versions/"+id+"/restore", "", w.owner); res.Code != http.StatusOK {
			t.Fatalf("Expected 200, got %d %s", res.Code, res.Body.String())
		}
	}
	restore(versions[1].Id)
	w.expect("/about", http.StatusOK, "About us")
	w.expect("/assets/x.js", http.StatusNotFound)
	restore(versions[2].Id)
	w.expect("/about", http.StatusNotFound)
	restore(versions[0].Id)
	w.expect("/about", http.StatusOK, "Second")
	w.expect("/assets/x.js", http.StatusOK, "1")
}

// The links of the lists are updated when the pages of the records are moved.
func TestWebsiteRecordLinks(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.product("cap", "Cap", true)

	list := `{"sections":{"a":{"type":"section","order":["l"],"blocks":{"l":{"type":"records","settings":{"records":{"collection":"products"}},"order":["n"],"blocks":{"n":{"type":"heading","settings":{"text":"{name}","url":"{record_url}"}}}}}}},"order":["a"]}`
	w.mustSave(map[string]any{"templates/index.json": list})
	w.expect("/", http.StatusOK, "Cap")
	w.mustSave(map[string]any{"templates/product.json": productTemplate})
	w.expect("/", http.StatusOK, `href="/products/cap"`)
	w.mustSave(map[string]any{"templates/product.json": strings.Replace(productTemplate, "/products/", "/shop/", 1)})
	w.expect("/", http.StatusOK, `href="/shop/cap"`)
}

func TestWebsiteAI(t *testing.T) {
	clearLLMEnv(t)

	w := newWebsiteTest(t, nil, false)
	w.mustSave(map[string]any{"templates/about.json": aboutTemplate})

	ask := func(token string) *httptest.ResponseRecorder {
		return w.auth(http.MethodPost, "/api/website/themes/published/ai", `{"prompt":"Change the title","template":"about"}`, token)
	}
	if res := ask(w.owner); res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), "LLM provider") {
		t.Fatalf("Unexpected response without providers %d %s", res.Code, res.Body.String())
	}

	server := tests.NewLLMFakeServer(t)
	setupLLMTestSettings(w.TestApp, server)
	reply := func(text string) {
		raw, _ := json.Marshal(text)
		server.Body = `{"id":"1","model":"m","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":` + string(raw) + `}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}`
	}

	extCreateStaff(t, w.TestApp, "ai-writer@example.com", core.Permissions{System: map[string]string{core.PermissionResourceWebsite: core.PermissionLevelWrite}})
	_, writer := extStaffSession(t, w.TestApp, "ai-writer@example.com")

	reply("```json\n{\"message\":\"Done\",\"files\":{\"templates/about.json\":" + strings.Replace(aboutTemplate, "About us", "New title", 1) + "}}\n```")
	res := ask(writer)
	if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), "New title") || !strings.Contains(res.Body.String(), "Done") {
		t.Fatalf("Unexpected response %d %s", res.Code, res.Body.String())
	}
	w.expect("/about", http.StatusOK, "About us") // nothing is published
	if body := server.Requests()[0].Body; !strings.Contains(body, "products: ") || strings.Contains(body, "cost") {
		t.Fatalf("Expected only the public fields in %s", body)
	}

	// only the Owners can add code, and never the existing files
	code := func(path string) string {
		return `{"message":"","files":{"` + path + `":"<p>x</p>{% schema %}{\"name\":\"X\"}{% endschema %}"}}`
	}
	reply(code("sections/ai-x.liquid"))
	if res := ask(writer); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d %s", res.Code, res.Body.String())
	}
	if res := ask(w.owner); res.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d %s", res.Code, res.Body.String())
	}
	reply(code("layout/theme.liquid"))
	if res := ask(w.owner); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d %s", res.Code, res.Body.String())
	}

	// invalid changes aren't returned
	reply(`{"message":"","files":{"templates/about.json":{"sections":{"a":{"type":"nope"}},"order":["a"]}}}`)
	before := len(server.Requests())
	if res := ask(w.owner); res.Code != http.StatusBadRequest || len(server.Requests())-before != 3 {
		t.Fatalf("Expected 400 after 3 attempts, got %d %s", res.Code, res.Body.String())
	}
}
