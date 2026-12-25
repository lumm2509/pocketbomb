package apis_test

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

const testLayout = `<!DOCTYPE html><html><head><link rel="stylesheet" href="{{ 'app.css' | asset_url }}">{{ content_for_header }}</head><body>{{ content_for_layout }}</body></html>`

// testThemeFiles is a complete theme without anything of the default one.
func testThemeFiles() theme.Files {
	return theme.Files{
		"layout/theme.liquid":         testLayout,
		"sections/hello.liquid":       `<h1>{{ section.settings.title }}</h1>{% schema %}{"name":"Hello","settings":[{"type":"text","id":"title","label":"Title"}]}{% endschema %}`,
		"templates/index.json":        `{"sections":{"a":{"type":"hello","settings":{"title":"Imported home"}}},"order":["a"]}`,
		"templates/404.json":          `{"sections":{"a":{"type":"hello","settings":{"title":"Imported 404"}}},"order":["a"]}`,
		"assets/app.css":              "body{color:red}",
		"assets/logo.png":             "\x89PNG\r\n\x1a\n\xff\xfe\x00",
		"config/settings_schema.json": "[]",
	}
}

func zipFiles(t testing.TB, prefix string, files map[string]string) []byte {
	t.Helper()
	out := &bytes.Buffer{}
	w := zip.NewWriter(out)
	for name, content := range files {
		f, err := w.Create(prefix + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func (w *websiteTest) importTheme(token string, name string, raw []byte) *httptest.ResponseRecorder {
	body := &bytes.Buffer{}
	mp := multipart.NewWriter(body)
	part, _ := mp.CreateFormFile("file", name)
	_, _ = part.Write(raw)
	_ = mp.Close()
	return w.do(http.MethodPost, "/api/website/themes/import", body.String(), map[string]string{"Authorization": token, "Content-Type": mp.FormDataContentType()})
}

func (w *websiteTest) decode(res *httptest.ResponseRecorder, status int, target any) {
	w.t.Helper()
	if res.Code != status {
		w.t.Fatalf("Expected %d, got %d %s", status, res.Code, res.Body.String())
	}
	if target != nil {
		if err := json.Unmarshal(res.Body.Bytes(), target); err != nil {
			w.t.Fatal(err)
		}
	}
}

func (w *websiteTest) blobs() int {
	w.t.Helper()
	total := 0
	if err := w.DB().Select("count(*)").From(core.WebsiteBlobsTableName).Row(&total); err != nil {
		w.t.Fatal(err)
	}
	return total
}

func TestWebsiteThemes(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	w.mustSave(map[string]any{"templates/about.json": `{"sections":{},"order":[],"title":"Live about"}`})

	imported := struct {
		Theme   core.WebsiteTheme `json:"theme"`
		Ignored []string          `json:"ignored"`
	}{}
	archive := testThemeFiles()
	archive["README.md"] = "readme"
	w.decode(w.importTheme(w.owner, "My theme.zip", zipFiles(t, "repo-main/", archive)), http.StatusOK, &imported)
	if imported.Theme.Name != "My theme" || imported.Theme.Published || imported.Theme.Base != "" || strings.Join(imported.Ignored, ",") != "README.md" {
		t.Fatalf("Unexpected imported theme %+v", imported)
	}
	base := "/api/website/themes/" + imported.Theme.Id

	// it is a draft
	w.expect("/about", http.StatusOK, "Live about")
	w.expect("/assets/app.css", http.StatusNotFound)

	// the info never has the binary content nor files of the default theme
	res := w.auth(http.MethodGet, base, "", w.owner)
	w.decode(res, http.StatusOK, nil)
	if body := res.Body.String(); strings.Contains(body, "sections/banner.liquid") || !strings.Contains(body, `"isBinary":true`) {
		t.Fatalf("Unexpected info %s", body)
	}

	// the preview uses the assets of the draft
	preview := map[string]string{}
	w.decode(w.auth(http.MethodPost, base+"/preview", `{"template":"index","files":{"assets/app.css":"body{color:blue}"}}`, w.owner), http.StatusOK, &preview)
	w.expect(preview["url"], http.StatusOK, "Imported home", `href="`+preview["url"]+`/assets/app.css"`)
	w.expect(preview["url"]+"/assets/app.css", http.StatusOK, "body{color:blue}")
	w.expect(preview["url"]+"/assets/missing.css", http.StatusNotFound)

	// invalid files are never stored
	if res := w.auth(http.MethodPatch, base+"/files", `{"files":{"sections/hello.liquid":"{% if %}"}}`, w.owner); res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), "sections/hello.liquid") {
		t.Fatalf("Unexpected response %d %s", res.Code, res.Body.String())
	}
	validation := map[string]string{}
	w.decode(w.auth(http.MethodPost, base+"/validate", `{"files":{"sections/hello.liquid":"{% if %}"}}`, w.owner), http.StatusOK, &validation)
	if !strings.HasPrefix(validation["error"], "sections/hello.liquid: ") {
		t.Fatalf("Unexpected validation %v", validation)
	}

	// images are sent as base64
	image := base64.StdEncoding.EncodeToString([]byte("\x89PNG\xff"))
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"assets/new.png":"`+image+`"}}`, w.owner), http.StatusOK, nil)

	// conflicts
	hash := theme.Hash("body{color:red}")
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"assets/app.css":"a{}"},"expected":{"assets/app.css":"`+hash+`"}}`, w.owner), http.StatusOK, nil)
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"assets/app.css":"b{}"},"expected":{"assets/app.css":"`+hash+`"}}`, w.owner), http.StatusConflict, nil)
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"assets/app.css":"b{}"},"expected":{"assets/app.css":""}}`, w.owner), http.StatusConflict, nil)

	// a copy doesn't store the contents again
	total := w.blobs()
	duplicated := core.WebsiteTheme{}
	w.decode(w.auth(http.MethodPost, "/api/website/themes", `{"name":"Copy","source":"`+imported.Theme.Id+`"}`, w.owner), http.StatusOK, &duplicated)
	if w.blobs() != total {
		t.Fatalf("Expected %d blobs, got %d", total, w.blobs())
	}

	// export and import again
	res = w.auth(http.MethodGet, "/api/website/themes/"+duplicated.Id+"/export", "", w.owner)
	w.decode(res, http.StatusOK, nil)
	files, _, err := theme.ReadArchive(bytes.NewReader(res.Body.Bytes()), int64(res.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 8 || files["assets/new.png"] != "\x89PNG\xff" || files["assets/app.css"] != "a{}" {
		t.Fatalf("Unexpected exported files %q", files)
	}

	// publish replaces everything
	w.decode(w.auth(http.MethodPost, base+"/publish", "", w.owner), http.StatusOK, nil)
	w.expect("/", http.StatusOK, "Imported home")
	w.expect("/about", http.StatusNotFound, "Imported 404")
	w.expect("/assets/app.css", http.StatusOK, "a{}")
	if res := w.do(http.MethodGet, "/assets/new.png", "", nil); res.Code != http.StatusOK || res.Header().Get("Content-Type") != "image/png" || res.Body.String() != "\x89PNG\xff" {
		t.Fatalf("Unexpected image %d %v", res.Code, res.Header())
	}

	themes := []core.WebsiteTheme{}
	w.decode(w.auth(http.MethodGet, "/api/website/themes", "", w.owner), http.StatusOK, &themes)
	if len(themes) != 3 || themes[0].Id != imported.Theme.Id || !themes[0].Published || themes[1].Published || themes[2].Published {
		t.Fatalf("Unexpected themes %+v", themes)
	}

	// the previous one can be published again
	for _, item := range themes {
		if item.Name == "Default" {
			w.decode(w.auth(http.MethodPost, "/api/website/themes/"+item.Id+"/publish", "", w.owner), http.StatusOK, nil)
		}
	}
	w.expect("/about", http.StatusOK, "Live about")

	// delete
	w.decode(w.auth(http.MethodDelete, "/api/website/themes/published", "", w.owner), http.StatusBadRequest, nil)
	w.decode(w.auth(http.MethodDelete, base, "", w.owner), http.StatusNoContent, nil)
	w.decode(w.auth(http.MethodDelete, "/api/website/themes/"+duplicated.Id, "", w.owner), http.StatusNoContent, nil)
	w.decode(w.auth(http.MethodGet, base, "", w.owner), http.StatusNotFound, nil)
	if total := w.blobs(); total != 1 {
		t.Fatalf("Expected only the content of the about page, got %d", total)
	}
}

func TestWebsiteThemesPermissions(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	extCreateStaff(t, w.TestApp, "editor@example.com", core.Permissions{System: map[string]string{core.PermissionResourceWebsite: core.PermissionLevelWrite}})
	_, editor := extStaffSession(t, w.TestApp, "editor@example.com")

	w.decode(w.importTheme(editor, "a.zip", zipFiles(t, "", testThemeFiles())), http.StatusForbidden, nil)

	created := core.WebsiteTheme{}
	w.decode(w.auth(http.MethodPost, "/api/website/themes", `{"name":"Draft"}`, editor), http.StatusOK, &created)
	base := "/api/website/themes/" + created.Id
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"assets/x.js":"1"}}`, editor), http.StatusForbidden, nil)
	w.decode(w.auth(http.MethodPatch, base+"/files", `{"files":{"templates/x.json":"{\"sections\":{},\"order\":[]}"}}`, editor), http.StatusOK, nil)
	w.decode(w.auth(http.MethodPatch, base, `{"name":"Renamed"}`, editor), http.StatusNoContent, nil)
	w.decode(w.auth(http.MethodPatch, base, `{"name":" "}`, editor), http.StatusBadRequest, nil)
	w.decode(w.auth(http.MethodDelete, base, "", editor), http.StatusForbidden, nil)
	w.decode(w.auth(http.MethodGet, "/api/website/themes", "", ""), http.StatusUnauthorized, nil)
}

func TestWebsiteThemeImportErrors(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	total := w.blobs()

	broken := testThemeFiles()
	broken["templates/index.json"] = `{"sections":{"a":{"type":"missing"}},"order":["a"]}`
	broken["locales/en.json"] = "{}"
	huge := testThemeFiles()
	huge["assets/app.css"] = strings.Repeat("a", theme.MaxFileSize+1)

	for name, s := range map[string]struct {
		raw      []byte
		expected string
	}{
		"not a zip": {[]byte("invalid"), "nvalid zip file"},
		"no layout": {zipFiles(t, "", map[string]string{"index.html": "hi"}), "missing layout/theme.liquid"},
		"shopify":   {zipFiles(t, "", broken), "Shopify"},
		"too big":   {zipFiles(t, "", huge), "exceeds the max allowed size"},
	} {
		if res := w.importTheme(w.owner, "a.zip", s.raw); res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), s.expected) {
			t.Fatalf("[%s] Unexpected response %d %s", name, res.Code, res.Body.String())
		}
	}
	if themes, _ := w.Website().Themes(); len(themes) != 1 || w.blobs() != total {
		t.Fatalf("Expected nothing to be stored, got %d themes", len(themes))
	}
}
