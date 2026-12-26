package apis_test

import (
	"bytes"
	"html"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
)

const (
	notesSection = `{% if user %}<p>Hi {{ user.email }}</p>{% else %}<a href="{{ routes.login_url }}">in</a>{% endif %}
{% for note in section.settings.notes %}<article>{{ note.title }}<img src="{{ note | file_url: 'file' }}">{% form 'delete', record: note, id: note.id %}<button>x</button>{% endform %}{% form 'update', record: note, class: 'edit' %}<input name="title">{% endform %}</article>{% endfor %}
{% form 'create', id: section.id, collection: 'notes' %}<input name="title" value="{{ form.values.title }}"><b>{{ form.errors.title }}</b>{% if form.success %}<i>saved</i>{% endif %}{% endform %}
{% form 'logout', return_to: '/' %}{% endform %}
{% schema %}{"name":"Notes","settings":[{"type":"records","id":"notes","label":"Notes"}]}{% endschema %}`
	notesTemplate = `{"sections":{"main":{"type":"notes","settings":{"notes":{"collection":"notes"}}}},"order":["main"]}`
)

type websiteBrowser struct {
	t      testing.TB
	client *http.Client
	server *httptest.Server
}

func newWebsiteBrowser(t testing.TB, server *httptest.Server) *websiteBrowser {
	jar, _ := cookiejar.New(nil)
	return &websiteBrowser{t: t, server: server, client: &http.Client{Jar: jar}}
}

func (b *websiteBrowser) send(method string, path string, contentType string, body io.Reader, headers map[string]string) (*http.Response, string) {
	b.t.Helper()
	if !strings.HasPrefix(path, "http") {
		path = b.server.URL + path
	}
	req, err := http.NewRequest(method, path, body)
	if err != nil {
		b.t.Fatal(err)
	}
	req.Header.Set("Accept", "text/html")
	if method == http.MethodPost {
		req.Header.Set("Content-Type", contentType)
		req.Header.Set("Origin", b.server.URL)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := b.client.Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	return res, string(raw)
}

func (b *websiteBrowser) get(path string) (*http.Response, string) {
	b.t.Helper()
	return b.send(http.MethodGet, path, "", nil, nil)
}

func (b *websiteBrowser) post(path string, values url.Values, headers map[string]string) (*http.Response, string) {
	b.t.Helper()
	return b.send(http.MethodPost, path, "application/x-www-form-urlencoded", strings.NewReader(values.Encode()), headers)
}

func (b *websiteBrowser) login(returnTo string, email string) (*http.Response, string) {
	b.t.Helper()
	res, body := b.get(core.WebsiteLoginPath + "?return_to=" + url.QueryEscape(returnTo))
	if res.StatusCode != http.StatusOK || !strings.Contains(res.Request.URL.Path, "/oauth2/users/login") {
		b.t.Fatalf("Expected the hosted login page, got %d %s %s", res.StatusCode, res.Request.URL, body)
	}
	return b.post("/oauth2/users/login/password", url.Values{
		"auth_state": {res.Request.URL.Query().Get("auth_state")},
		"csrf":       {inputValue(b.t, body, "csrf", 0)},
		"identity":   {email},
		"password":   {"1234567890"},
	}, nil)
}

// inputValue returns the value of the nth input with the provided name.
func inputValue(t testing.TB, body string, name string, n int) string {
	t.Helper()
	matches := regexp.MustCompile(`name="`+name+`" value="([^"]*)"`).FindAllStringSubmatch(body, -1)
	if len(matches) <= n {
		t.Fatalf("Missing input %s[%d] in %s", name, n, body)
	}
	return html.UnescapeString(matches[n][1])
}

func expectBody(t testing.TB, body string, contains []string, missing []string) {
	t.Helper()
	for _, v := range contains {
		if !strings.Contains(body, v) {
			t.Fatalf("Missing %q in %s", v, body)
		}
	}
	for _, v := range missing {
		if strings.Contains(body, v) {
			t.Fatalf("Unexpected %q in %s", v, body)
		}
	}
}

func newWebsiteAuthTest(t testing.TB) (*websiteTest, *httptest.Server) {
	w := newWebsiteTest(t, nil, false)
	w.Settings().OAuth2Server.DefaultCollection = "users"
	if err := w.Save(w.Settings()); err != nil {
		t.Fatal(err)
	}

	users, err := w.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	users.MFA.Enabled = false
	if err := w.Save(users); err != nil {
		t.Fatal(err)
	}
	notes := core.NewBaseCollection("notes")
	owner := types.Pointer(`owner = @request.auth.id && @request.auth.id != ""`)
	notes.ListRule, notes.ViewRule, notes.UpdateRule, notes.DeleteRule = owner, owner, owner, owner
	notes.CreateRule = types.Pointer(`@request.auth.id != ""`)
	notes.Fields.Add(
		&core.TextField{Name: "title", Required: true, Max: 20},
		&core.RelationField{Name: "owner", CollectionId: users.Id, MaxSelect: 1},
		&core.FileField{Name: "file", MaxSelect: 1, Protected: true, MaxSize: 1000},
	)
	if err := w.Save(notes); err != nil {
		t.Fatal(err)
	}
	// the owner is always the visitor
	w.OnRecordCreateRequest("notes").BindFunc(func(e *core.RecordRequestEvent) error {
		e.Record.Set("owner", e.Auth.Id)
		return e.Next()
	})

	w.mustSave(map[string]any{"sections/notes.liquid": notesSection, "templates/notes.json": notesTemplate, "templates/about.json": aboutTemplate})

	server := httptest.NewServer(w.mux)
	t.Cleanup(server.Close)

	return w, server
}

func (w *websiteTest) note(owner string, title string) *core.Record {
	w.t.Helper()
	collection, _ := w.FindCollectionByNameOrId("notes")
	file, _ := filesystem.NewFileFromBytes([]byte("private "+title), "a.txt")
	record := core.NewRecord(collection)
	record.Load(map[string]any{"title": title, "owner": owner, "file": file})
	if err := w.Save(record); err != nil {
		w.t.Fatal(err)
	}
	return record
}

func TestWebsiteSession(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	user, _ := w.FindAuthRecordByEmail("users", "test@example.com")
	other, _ := w.FindAuthRecordByEmail("users", "test2@example.com")
	mine := w.note(user.Id, "Mine")
	w.note(other.Id, "Other")

	b := newWebsiteBrowser(t, server)

	res, body := b.get("/notes")
	expectBody(t, body, []string{`href="/api/website/auth/login?return_to=%2Fnotes"`}, []string{"Hi", "Mine", "Other"})
	if v := res.Header.Get("Cache-Control"); v != "public, no-cache" || res.Header.Get("Vary") == "" {
		t.Fatalf("Unexpected guest headers %v", res.Header)
	}
	fileURL := "/api/files/notes/" + mine.Id + "/" + mine.GetString("file")
	if res, _ := b.get(fileURL); res.StatusCode != http.StatusNotFound {
		t.Fatalf("Expected the protected file to be private, got %d", res.StatusCode)
	}

	res, body = b.login("/notes?a=1", "test@example.com")
	if res.StatusCode != http.StatusOK || res.Request.URL.RequestURI() != "/notes?a=1" {
		t.Fatalf("Unexpected page after the login %d %s %s", res.StatusCode, res.Request.URL, body)
	}
	expectBody(t, body, []string{"Hi test@example.com", "Mine"}, []string{"Other"})
	if v := res.Header.Get("Cache-Control"); v != "private, no-store" || res.Header.Get("ETag") != "" {
		t.Fatalf("Unexpected headers %v", res.Header)
	}
	if res, body := b.get(fileURL); res.StatusCode != http.StatusOK || body != "private Mine" || res.Header.Get("Cache-Control") != "private, no-cache" {
		t.Fatalf("Unexpected protected file %d %s %v", res.StatusCode, body, res.Header)
	}

	// the cookie is HttpOnly and isn't valid for the API
	serverURL, _ := url.Parse(server.URL)
	cookies := b.client.Jar.Cookies(serverURL)
	if len(cookies) != 1 || cookies[0].Name != "pb_website_session" {
		t.Fatalf("Unexpected cookies %v", cookies)
	}
	if res, _ := b.get("/api/collections/notes/records"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("Expected 401, got %d", res.StatusCode)
	}

	// a remotely ended session is a guest
	stolen := newWebsiteBrowser(t, server)
	stolen.client.Jar.SetCookies(serverURL, cookies)
	if _, body := stolen.get("/notes"); !strings.Contains(body, "Mine") {
		t.Fatal("Expected the copied cookie to work before the logout")
	}

	// logout
	_, body = b.get("/notes")
	forms := strings.Count(body, `name="_form"`)
	token := inputValue(t, body, theme.FormField, forms-1)
	if res, _ := b.post("/notes", url.Values{theme.FormField: {token}}, map[string]string{"Origin": "https://evil.example"}); res.StatusCode != http.StatusForbidden {
		t.Fatalf("Expected 403 for a cross-site logout, got %d", res.StatusCode)
	}
	res, _ = b.post("/notes", url.Values{theme.FormField: {token}}, nil)
	if res.Request.URL.Path != "/" || len(b.client.Jar.Cookies(serverURL)) != 0 {
		t.Fatalf("Unexpected logout %s %v", res.Request.URL, b.client.Jar.Cookies(serverURL))
	}
	_, body = stolen.get("/notes")
	expectBody(t, body, nil, []string{"Hi", "Mine"})

	// the single sign-on session has also ended
	if res, _ := b.get(core.WebsiteLoginPath); !strings.Contains(res.Request.URL.Path, "/login") {
		t.Fatalf("Expected to ask for the credentials, got %s", res.Request.URL)
	}

	// a changed password ends the sessions
	b.login("/notes", "test@example.com")
	user, _ = w.FindRecordById("users", user.Id)
	user.SetPassword("new-password-123")
	if err := w.Save(user); err != nil {
		t.Fatal(err)
	}
	_, body = b.get("/notes")
	expectBody(t, body, nil, []string{"Hi", "Mine"})
}

func TestWebsiteLoginErrors(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	b := newWebsiteBrowser(t, server)

	// open redirects
	for _, returnTo := range []string{"https://evil.example", "//evil.example", `/\evil.example`, "/\t/evil.example", "javascript:alert(1)"} {
		b := newWebsiteBrowser(t, server)
		if res, _ := b.login(returnTo, "test@example.com"); res.Request.URL.String() != server.URL+"/" {
			t.Fatalf("[%s] Unexpected redirect %s", returnTo, res.Request.URL)
		}
	}

	// a callback that wasn't started by the same browser (login CSRF)
	for _, path := range []string{"?code=abc&state=abc", "?code=abc", ""} {
		if res, _ := b.get(core.WebsiteLoginCallbackPath + path); res.StatusCode != http.StatusBadRequest {
			t.Fatalf("[%s] Expected 400, got %d", path, res.StatusCode)
		}
	}

	// the client can be disabled but not changed
	users, _ := w.FindCollectionByNameOrId("users")
	client, err := w.Website().Client(users)
	if err != nil {
		t.Fatal(err)
	}
	client.SetRedirectURIs([]string{"https://evil.example"})
	if err := w.Save(client); err == nil {
		t.Fatal("Expected the redirect uris of the built-in client to be protected")
	}
	client, _ = w.FindOAuth2ClientByClientId(client.ClientId())
	client.SetDisabled(true)
	if err := w.Save(client); err != nil {
		t.Fatal(err)
	}
	if res, _ := b.get(core.WebsiteLoginPath); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}

	// never the staff
	w.Settings().OAuth2Server.DefaultCollection = core.CollectionNameSuperusers
	if _, err := w.Website().AuthCollection(); err == nil {
		t.Fatal("Expected the superusers to be rejected")
	}
}

func TestWebsiteForms(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	user, _ := w.FindAuthRecordByEmail("users", "test@example.com")
	other, _ := w.FindAuthRecordByEmail("users", "test2@example.com")

	b := newWebsiteBrowser(t, server)
	_, body := b.get("/notes")
	create := inputValue(t, body, theme.FormField, 0)

	total := func() int {
		records, err := w.FindAllRecords("notes")
		if err != nil {
			t.Fatal(err)
		}
		return len(records)
	}

	// the rules are applied
	if res, _ := b.post("/notes", url.Values{theme.FormField: {create}, "title": {"Guest"}}, nil); res.StatusCode != http.StatusBadRequest || total() != 0 {
		t.Fatalf("Expected the guests to be rejected, got %d", res.StatusCode)
	}

	b.login("/notes", "test@example.com")

	for name, headers := range map[string]map[string]string{
		"other origin": {"Origin": "https://evil.example"},
		"no origin":    {"Origin": ""},
		"cross-site":   {"Sec-Fetch-Site": "cross-site"},
		"same-site":    {"Sec-Fetch-Site": "same-site"},
	} {
		if res, _ := b.post("/notes", url.Values{theme.FormField: {create}, "title": {"CSRF"}}, headers); res.StatusCode != http.StatusForbidden || total() != 0 {
			t.Fatalf("[%s] Expected 403, got %d", name, res.StatusCode)
		}
	}
	if res, _ := b.post("/notes", url.Values{theme.FormField: {create + "x"}, "title": {"Forged"}}, nil); res.StatusCode != http.StatusBadRequest || total() != 0 {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}
	if res, _ := b.post("/notes", url.Values{"title": {"No form"}}, nil); res.StatusCode != http.StatusNotFound {
		t.Fatalf("Expected 404, got %d", res.StatusCode)
	}

	// errors with the escaped submitted values
	res, body := b.post("/notes", url.Values{theme.FormField: {create}, "title": {`"><script>alert(1)</script>`}}, nil)
	if res.StatusCode != http.StatusBadRequest || total() != 0 {
		t.Fatalf("Expected 400, got %d", res.StatusCode)
	}
	expectBody(t, body, []string{"&lt;script&gt;alert(1)", "20 character"}, []string{"<script>alert(1)", "<i>saved</i>"})

	// success with a file; the owner can't be another one because of the hook
	raw := &bytes.Buffer{}
	mp := multipart.NewWriter(raw)
	_ = mp.WriteField(theme.FormField, create)
	_ = mp.WriteField("title", "First")
	_ = mp.WriteField("owner", other.Id)
	part, _ := mp.CreateFormFile("file", "a.txt")
	_, _ = part.Write([]byte("content"))
	_ = mp.Close()
	res, body = b.send(http.MethodPost, "/notes", mp.FormDataContentType(), raw, nil)
	if res.StatusCode != http.StatusOK || res.Request.Method != http.MethodGet {
		t.Fatalf("Expected a redirect, got %d %s", res.StatusCode, body)
	}
	expectBody(t, body, []string{"<i>saved</i>", "First"}, nil)
	records, _ := w.FindAllRecords("notes")
	if len(records) != 1 || records[0].GetString("owner") != user.Id || records[0].GetString("file") == "" {
		t.Fatalf("Unexpected records %v", records)
	}
	note := records[0]

	// update without a selected file: the current one isn't deleted
	raw = &bytes.Buffer{}
	mp = multipart.NewWriter(raw)
	_ = mp.WriteField(theme.FormField, inputValue(t, body, theme.FormField, 1))
	_ = mp.WriteField("title", "Changed")
	_, _ = mp.CreateFormFile("file", "")
	_ = mp.Close()
	b.send(http.MethodPost, "/notes", mp.FormDataContentType(), raw, nil)
	updated, _ := w.FindRecordById("notes", note.Id)
	if updated.GetString("title") != "Changed" || updated.GetString("file") != note.GetString("file") {
		t.Fatalf("Unexpected updated record %v", updated)
	}

	// another visitor can't use the forms of the first one
	remove := inputValue(t, body, theme.FormField, 0)
	second := newWebsiteBrowser(t, server)
	second.login("/notes", "test2@example.com")
	if res, _ := second.post("/notes", url.Values{theme.FormField: {remove}}, nil); res.StatusCode != http.StatusNotFound || total() != 1 {
		t.Fatalf("Expected 404, got %d", res.StatusCode)
	}
	if res, _ := b.post("/notes", url.Values{theme.FormField: {remove}}, nil); res.StatusCode != http.StatusOK || total() != 0 {
		t.Fatalf("Expected the record to be deleted, got %d", res.StatusCode)
	}

	// a form without a valid type is reported on save
	if res := w.save(w.owner, map[string]any{"sections/bad.liquid": `{% form 'nope' %}{% endform %}{% schema %}{"name":"X"}{% endschema %}`}); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400, got %d", res.Code)
	}
}

// The default form block shows the errors in its (nested) field blocks.
func TestWebsiteFormBlock(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	messages := core.NewBaseCollection("messages")
	messages.CreateRule = types.Pointer("")
	messages.Fields.Add(&core.EmailField{Name: "email", Required: true})
	if err := w.Save(messages); err != nil {
		t.Fatal(err)
	}
	form := func(id string) string {
		return `"` + id + `":{"type":"form","settings":{"collection":"messages","success":"Thanks"},"order":["f"],"blocks":{"f":{"type":"field","settings":{"name":"email","label":"Email"}}}}`
	}
	w.mustSave(map[string]any{"templates/contact.json": `{"sections":{"main":{"type":"content","order":["one","two"],"blocks":{` + form("one") + `,` + form("two") + `}}},"order":["main"]}`})

	server := httptest.NewServer(w.mux)
	defer server.Close()
	b := newWebsiteBrowser(t, server)

	_, body := b.get("/contact")
	expectBody(t, body, []string{`class="form"`}, []string{"form__error\"", "Thanks"})
	token := inputValue(t, body, theme.FormField, 0)

	_, body = b.post("/contact", url.Values{theme.FormField: {token}, "email": {"invalid"}}, nil)
	if strings.Count(body, `<span class="form__error">`) != 1 || strings.Count(body, `value="invalid"`) != 1 {
		t.Fatalf("Expected the error only in the submitted form %s", body)
	}
	_, body = b.post("/contact", url.Values{theme.FormField: {token}, "email": {"a@example.com"}}, nil)
	if strings.Count(body, "Thanks") != 1 {
		t.Fatalf("Expected a single success message in %s", body)
	}
}
