package apis_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/types"
)

// setupVectorsApiTest creates "notes" that only their members can list.
func setupVectorsApiTest(t testing.TB, app *tests.TestApp) *tests.EmbeddingsFakeServer {
	server := tests.NewEmbeddingsFakeServer(t, map[string][]float64{"pago": {1, 0.1, 0}, "pasarela": {1, 0, 0}})
	app.Settings().LLM = core.LLMConfig{
		Providers: []core.LLMProviderConfig{{Name: "fake", Provider: llm.ProviderGemini, BaseURL: server.URL, Enabled: true}},
	}

	c := core.NewBaseCollection("notes")
	c.ListRule = types.Pointer("members.id ?= @request.auth.id")
	c.Fields.Add(
		&core.TextField{Name: "text"},
		&core.TextField{Name: "secret", Hidden: true},
		&core.RelationField{Name: "members", CollectionId: "_pb_users_auth_", MaxSelect: 10},
	)
	if err := app.Save(c); err != nil {
		t.Fatal(err)
	}

	for id, note := range map[string]struct {
		text    string
		members []string
	}{
		"note_mine_00001": {"algo sin relación", []string{"4q1xlclmfloku33", "oap640cot4yru2s"}},
		"note_mine_00002": {"fallo en la pasarela", []string{"4q1xlclmfloku33", "oap640cot4yru2s"}},
		"note_other_0001": {"la pasarela de otros", []string{"oap640cot4yru2s"}},
	} {
		r := core.NewRecord(c)
		r.Id = strings.ReplaceAll(id, "_", "x")
		r.Set("text", note.text)
		r.Set("secret", "hidden_value")
		r.Set("members", note.members)
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		if err := app.SaveVectors(context.Background(), r, core.VectorContent{Field: "text"}); err != nil {
			t.Fatal(err)
		}
	}

	return server
}

func TestVectorSearch(t *testing.T) {
	user := map[string]string{"Authorization": tests.AuthToken("users", "test@example.com")}
	owner := map[string]string{"Authorization": tests.AuthToken("_superusers", "test@example.com")}
	setup := func(t testing.TB, app *tests.TestApp, e *core.ServeEvent) { setupVectorsApiTest(t, app) }
	url := "/api/vectors/notes/search"

	scenarios := []tests.ApiScenario{
		{
			Name: "guest", Method: http.MethodPost, URL: url, Body: strings.NewReader(`{"query":"pago"}`),
			BeforeTestFunc: setup, ExpectedStatus: 401, ExpectedContent: []string{`"data":{}`},
		},
		{
			Name: "only the records that the user can list, the closest first", Method: http.MethodPost, URL: url, Headers: user,
			Body: strings.NewReader(`{"query":"¿por qué se cayó el pago?"}`), BeforeTestFunc: setup, ExpectedStatus: 200,
			ExpectedContent:    []string{`{"items":[{"recordId":"notexminex00002","score":0.99`, `"text":"fallo en la pasarela"`, `"recordId":"notexminex00001"`, `"record":{"collectionId"`},
			NotExpectedContent: []string{"otros", "hidden_value"},
		},
		{
			Name: "filter and limit", Method: http.MethodPost, URL: url, Headers: user,
			Body: strings.NewReader(`{"query":"pago","filter":"text ~ 'relación'","limit":1}`), BeforeTestFunc: setup, ExpectedStatus: 200,
			ExpectedContent: []string{`"recordId":"notexminex00001"`}, NotExpectedContent: []string{"notexminex00002"},
		},
		{
			Name: "owner", Method: http.MethodPost, URL: url, Headers: owner, Body: strings.NewReader(`{"query":"pago"}`),
			BeforeTestFunc: setup, ExpectedStatus: 200, ExpectedContent: []string{"notexotherx0001", "notexminex00001", "notexminex00002"},
		},
		{
			Name: "filter by a hidden field", Method: http.MethodPost, URL: url, Headers: user, Body: strings.NewReader(`{"query":"pago","filter":"secret != ''"}`),
			BeforeTestFunc: setup, ExpectedStatus: 400, ExpectedContent: []string{`"data":{}`},
		},
		{
			Name: "invalid body", Method: http.MethodPost, URL: url, Headers: user, Body: strings.NewReader(`{"query":"","limit":101}`),
			BeforeTestFunc: setup, ExpectedStatus: 400, ExpectedContent: []string{`"query":{"code"`, `"limit":{"code"`},
		},
		{
			Name: "collection without list rule", Method: http.MethodPost, URL: "/api/vectors/demo1/search", Headers: user, Body: strings.NewReader(`{"query":"pago"}`),
			BeforeTestFunc: func(t testing.TB, app *tests.TestApp, e *core.ServeEvent) {
				setupVectorsApiTest(t, app)
				c, _ := app.FindCollectionByNameOrId("demo1")
				c.ListRule = nil
				if err := app.Save(c); err != nil {
					t.Fatal(err)
				}
			},
			ExpectedStatus: 403, ExpectedContent: []string{`"data":{}`},
		},
		{
			Name: "missing collection", Method: http.MethodPost, URL: "/api/vectors/missing/search", Headers: user, Body: strings.NewReader(`{"query":"pago"}`),
			ExpectedStatus: 404, ExpectedContent: []string{`"data":{}`},
		},
		{
			Name: "provider error", Method: http.MethodPost, URL: url, Headers: user, Body: strings.NewReader(`{"query":"pago"}`),
			BeforeTestFunc: func(t testing.TB, app *tests.TestApp, e *core.ServeEvent) { setupVectorsApiTest(t, app).Status = 500 },
			ExpectedStatus: 502, ExpectedContent: []string{`"data":{}`}, NotExpectedContent: []string{"Raw error"},
		},
	}

	for _, s := range scenarios {
		s.Test(t)
	}
}

func TestVectorSaveAndDelete(t *testing.T) {
	user := map[string]string{"Authorization": tests.AuthToken("users", "test@example.com")}
	owner := map[string]string{"Authorization": tests.AuthToken("_superusers", "test@example.com")}
	setup := func(t testing.TB, app *tests.TestApp, e *core.ServeEvent) { setupVectorsApiTest(t, app) }
	url := "/api/vectors/notes/notexminex00001"
	stored := func(expected string) func(t testing.TB, app *tests.TestApp, res *http.Response) {
		return func(t testing.TB, app *tests.TestApp, res *http.Response) {
			texts := []string{}
			if err := app.DB().NewQuery("select text from _vectors where record = 'notexminex00001'").Column(&texts); err != nil {
				t.Fatal(err)
			}
			if v := strings.Join(texts, "|"); v != expected {
				t.Fatalf("Expected vectors %q, got %q", expected, v)
			}
		}
	}

	scenarios := []tests.ApiScenario{
		{
			Name: "save without permission", Method: http.MethodPut, URL: url, Headers: user, Body: strings.NewReader(`{"contents":[{"text":"a"}]}`),
			BeforeTestFunc: setup, ExpectedStatus: 403, ExpectedContent: []string{`"data":{}`}, AfterTestFunc: stored("algo sin relación"),
		},
		{
			Name: "delete without permission", Method: http.MethodDelete, URL: url, Headers: user,
			BeforeTestFunc: setup, ExpectedStatus: 403, ExpectedContent: []string{`"data":{}`}, AfterTestFunc: stored("algo sin relación"),
		},
		{
			Name: "save", Method: http.MethodPut, URL: url, Headers: owner, Body: strings.NewReader(`{"contents":[{"text":"a"},{"field":"text"}]}`),
			BeforeTestFunc: setup, ExpectedStatus: 204, AfterTestFunc: stored("a|algo sin relación"),
		},
		{
			Name: "save nothing", Method: http.MethodPut, URL: url, Headers: owner, Body: strings.NewReader(`{}`),
			BeforeTestFunc: setup, ExpectedStatus: 400, ExpectedContent: []string{`"contents":{"code"`},
		},
		{
			Name: "save a hidden field", Method: http.MethodPut, URL: url, Headers: owner, Body: strings.NewReader(`{"contents":[{"field":"secret"}]}`),
			BeforeTestFunc: setup, ExpectedStatus: 400, ExpectedContent: []string{`hidden field`}, AfterTestFunc: stored("algo sin relación"),
		},
		{
			Name: "save in a system collection", Method: http.MethodPut, URL: "/api/vectors/_superusers/sywbhecnh46rhm0", Headers: owner, Body: strings.NewReader(`{"contents":[{"text":"a"}]}`),
			ExpectedStatus: 404, ExpectedContent: []string{`"data":{}`},
		},
		{
			Name: "delete", Method: http.MethodDelete, URL: url, Headers: owner,
			BeforeTestFunc: setup, ExpectedStatus: 204, AfterTestFunc: stored(""),
		},
	}

	for _, s := range scenarios {
		s.Test(t)
	}
}
