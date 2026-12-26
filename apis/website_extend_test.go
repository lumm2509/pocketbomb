package apis_test

import (
	"errors"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

func TestWebsiteRegisterTag(t *testing.T) {
	t.Parallel()

	w, _, _ := newWebsiteDataTest(t)
	content := `{% greet 'Ann', mark: '!' %}[{{ greet }}]`

	if res := w.save(w.owner, map[string]any{"snippets/x.liquid": content}); res.Code != 400 {
		t.Fatalf("Expected the unknown tag to fail, got %d", res.Code)
	}

	greet := &theme.Tag{
		Name:     "greet",
		Argument: "name",
		Options:  []theme.TagOption{{Name: "mark"}},
		Render: func(call *theme.TagCall) error {
			visit := core.WebsiteVisitFromContext(call.Context())
			if visit == nil || visit.Info == nil {
				return errors.New("missing visit")
			}
			call.SetResult("Hi " + theme.Text(call.Argument()) + call.Text("mark"))
			return nil
		},
	}
	if err := w.Website().RegisterTag(greet); err != nil {
		t.Fatal(err)
	}
	w.saveListPage(content)
	w.expect("/list", 200, "[Hi Ann!]")

	for name, tag := range map[string]*theme.Tag{
		"nil":        nil,
		"duplicated": greet,
		"built-in":   {Name: "query", Render: greet.Render},
		"standard":   {Name: "if", Render: greet.Render},
		"no render":  {Name: "other"},
	} {
		if err := w.Website().RegisterTag(tag); err == nil {
			t.Fatalf("[%s] Expected an error", name)
		}
	}
}

func TestWebsiteRegisterForm(t *testing.T) {
	t.Parallel()

	w, _, _ := newWebsiteDataTest(t)
	submitted := ""
	form := &core.WebsiteForm{
		FormType: theme.FormType{Name: "newsletter", Options: []theme.TagOption{{Name: "list", Required: true}}},
		Submit: func(e *core.WebsiteFormEvent) error {
			email, _ := e.Body["email"].(string)
			if !strings.Contains(email, "@") {
				return router.NewBadRequestError("Invalid email.", nil)
			}
			submitted = e.Form.Options["list"] + ":" + email
			return nil
		},
	}
	if err := w.Website().RegisterForm(form); err != nil {
		t.Fatal(err)
	}
	if err := w.Website().RegisterForm(form); err == nil {
		t.Fatal("Expected the duplicated form to fail")
	}
	if err := w.Website().RegisterForm(&core.WebsiteForm{FormType: theme.FormType{Name: core.WebsiteFormCreate}, Submit: form.Submit}); err == nil {
		t.Fatal("Expected the built-in form to fail")
	}
	w.saveListPage(`{% form 'newsletter', list: 'news' %}{{ form.message }}{% if form.success %}done{% endif %}{% endform %}`)

	server := httptest.NewServer(w.mux)
	defer server.Close()
	b := newWebsiteBrowser(t, server)

	_, body := b.get("/list")
	token := inputValue(t, body, theme.FormField, 0)

	_, body = b.post("/list", url.Values{theme.FormField: {token}, "email": {"x"}}, nil)
	expectBody(t, body, []string{"Invalid email."}, []string{"done"})
	b.post("/list", url.Values{theme.FormField: {token}, "email": {"a@example.com"}}, nil)
	if submitted != "news:a@example.com" {
		t.Fatalf("Unexpected submitted value %q", submitted)
	}
}

// The guide is what the AI knows about the tags.
func TestWebsiteTagsAreDocumented(t *testing.T) {
	t.Parallel()

	w := newWebsiteTest(t, nil, false)
	raw, err := os.ReadFile("mcp_theme_guide.md")
	if err != nil {
		t.Fatal(err)
	}
	guide := string(raw)

	tags, err := w.Website().Tags()
	if err != nil {
		t.Fatal(err)
	}
	for _, tag := range tags {
		if !strings.Contains(guide, "{% "+tag.Name) {
			t.Errorf("Missing the tag %q", tag.Name)
		}
		for _, option := range tag.Options {
			if !strings.Contains(guide, option.Name) {
				t.Errorf("Missing the option %q of the tag %q", option.Name, tag.Name)
			}
		}
	}
}
