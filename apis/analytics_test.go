package apis_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/analytics"
)

const analyticsTestToken = "phc_test_token"

func setupAnalyticsTest(t testing.TB, app *tests.TestApp, e *core.ServeEvent) {
	app.Settings().Analytics.Enabled = true
	app.Settings().Analytics.ProjectToken = analyticsTestToken

	for _, name := range []string{"$pageview", "purchase"} {
		if err := app.Analytics().Track("u1", name, map[string]any{"amount": 10, "$browser": "Chrome"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := app.Analytics().Flush(); err != nil {
		t.Fatal(err)
	}
}

func expectAnalyticsEvents(expected int64) func(t testing.TB, app *tests.TestApp, res *http.Response) {
	return func(t testing.TB, app *tests.TestApp, res *http.Response) {
		if err := app.Analytics().Flush(); err != nil {
			t.Fatal(err)
		}
		result, err := app.Analytics().Overview(context.Background(), analytics.Query{To: time.Now().Add(time.Minute)})
		if err != nil {
			t.Fatal(err)
		}
		if result.Events != expected {
			t.Fatalf("Expected %d total events, got %d", expected, result.Events)
		}
	}
}

func TestAnalyticsCaptureEndpoints(t *testing.T) {
	t.Parallel()

	valid := `{"api_key":"` + analyticsTestToken + `","batch":[{"event":"a","distinct_id":"u2"}]}`

	scenarios := []tests.ApiScenario{
		{
			Name:            "disabled",
			Method:          http.MethodPost,
			URL:             "/api/analytics/batch/",
			Body:            strings.NewReader(valid),
			ExpectedStatus:  401,
			ExpectedContent: []string{`"data":{}`},
		},
		{
			Name:            "invalid token",
			Method:          http.MethodPost,
			URL:             "/api/analytics/batch/",
			Body:            strings.NewReader(strings.Replace(valid, analyticsTestToken, "invalid", 1)),
			BeforeTestFunc:  setupAnalyticsTest,
			AfterTestFunc:   expectAnalyticsEvents(2),
			ExpectedStatus:  401,
			ExpectedContent: []string{`"data":{}`},
		},
		{
			Name:            "invalid payload",
			Method:          http.MethodPost,
			URL:             "/api/analytics/e/",
			Body:            strings.NewReader(`!`),
			BeforeTestFunc:  setupAnalyticsTest,
			ExpectedStatus:  400,
			ExpectedContent: []string{`"data":{}`},
		},
		{
			Name:            "remote config",
			Method:          http.MethodGet,
			URL:             "/api/analytics/array/" + analyticsTestToken + "/config",
			BeforeTestFunc:  setupAnalyticsTest,
			ExpectedStatus:  200,
			ExpectedContent: []string{`"sessionRecording":false`, `"supportedCompression":["gzip","gzip-js"]`},
		},
		{
			Name:            "remote config with invalid token",
			Method:          http.MethodGet,
			URL:             "/api/analytics/array/invalid/config",
			BeforeTestFunc:  setupAnalyticsTest,
			ExpectedStatus:  404,
			ExpectedContent: []string{`"data":{}`},
		},
		{
			Name:            "flags",
			Method:          http.MethodPost,
			URL:             "/api/analytics/flags/?v=2",
			Body:            strings.NewReader(`{"token":"` + analyticsTestToken + `","distinct_id":"u1"}`),
			BeforeTestFunc:  setupAnalyticsTest,
			ExpectedStatus:  200,
			ExpectedContent: []string{`"flags":{}`, `"errorsWhileComputingFlags":false`},
		},
	}

	v1 := `{"batch":[
		{"event":"a","uuid":"0190a7a5-1d3c-7c3e-8b7e-000000000001","distinct_id":"u2","options":{},"properties":{}},
		{"event":"","uuid":"0190a7a5-1d3c-7c3e-8b7e-000000000002","distinct_id":"u2","options":{},"properties":{}}
	]}`
	scenarios = append(scenarios,
		tests.ApiScenario{
			Name:           "v1",
			Method:         http.MethodPost,
			URL:            "/api/analytics/i/v1/analytics/events",
			Body:           strings.NewReader(v1),
			Headers:        map[string]string{"Authorization": "Bearer " + analyticsTestToken},
			BeforeTestFunc: setupAnalyticsTest,
			AfterTestFunc:  expectAnalyticsEvents(3),
			ExpectedStatus: 200,
			ExpectedContent: []string{
				`"0190a7a5-1d3c-7c3e-8b7e-000000000001":{"result":"ok"}`,
				`"0190a7a5-1d3c-7c3e-8b7e-000000000002":{"result":"drop"`,
			},
		},
		tests.ApiScenario{
			Name:            "v1 without token",
			Method:          http.MethodPost,
			URL:             "/api/analytics/i/v1/analytics/events",
			Body:            strings.NewReader(v1),
			BeforeTestFunc:  setupAnalyticsTest,
			AfterTestFunc:   expectAnalyticsEvents(2),
			ExpectedStatus:  401,
			ExpectedContent: []string{`"data":{}`},
		},
	)

	for _, path := range []string{"/e/", "/e", "/i/v0/e/", "/batch/", "/batch", "/capture/"} {
		scenarios = append(scenarios, tests.ApiScenario{
			Name:            "valid " + path,
			Method:          http.MethodPost,
			URL:             "/api/analytics" + path,
			Body:            strings.NewReader(valid),
			BeforeTestFunc:  setupAnalyticsTest,
			AfterTestFunc:   expectAnalyticsEvents(3),
			ExpectedStatus:  200,
			ExpectedContent: []string{`"status":1`},
		})
	}

	for _, scenario := range scenarios {
		scenario.Test(t)
	}
}

func TestAnalyticsStaffEndpoints(t *testing.T) {
	t.Parallel()

	superuser := map[string]string{"Authorization": tests.AuthToken("_superusers", "test@example.com")}
	user := map[string]string{"Authorization": tests.AuthToken("users", "test@example.com")}

	endpoints := []struct {
		method, path, body string
		status             int
		expected           []string
	}{
		{"GET", "/info", "", 200, []string{`"enabled":true`, `"projectToken":"` + analyticsTestToken + `"`}},
		{"POST", "/query/events", `{"limit":1}`, 200, []string{`"event":"purchase"`, `"amount":10`}},
		{"POST", "/query/trends", `{"interval":"day","breakdown":"event"}`, 200, []string{`"label":"$pageview"`, `"total":1`}},
		{"POST", "/query/top", `{"property":"$browser"}`, 200, []string{`"value":"Chrome"`, `"events":2`}},
		{"POST", "/query/overview", `{}`, 200, []string{`"events":2`, `"pageviews":1`}},
		{"POST", "/query/funnel", `{"steps":[{"event":"$pageview"},{"event":"purchase"}]}`, 200, []string{`"event":"purchase","users":`}},
		{"POST", "/query/trends", `{"interval":"invalid"}`, 400, []string{`"data":{}`}},
		{"GET", "/properties", "", 200, []string{`["amount","$browser"]`}},
		{"GET", "/persons", "", 200, []string{`"items":[]`}},
		{"GET", "/persons/u1", "", 200, []string{`"distinctIds":["u1"]`, `"person":null`}},
		{"DELETE", "/events", "", 204, nil},
	}

	for _, s := range endpoints {
		url := "/api/analytics" + s.path

		body := func() *strings.Reader { return strings.NewReader(s.body) }

		(&tests.ApiScenario{
			Name: s.method + " " + s.path + " guest", Method: s.method, URL: url, Body: body(),
			BeforeTestFunc: setupAnalyticsTest,
			ExpectedStatus: 401, ExpectedContent: []string{`"data":{}`},
		}).Test(t)
		(&tests.ApiScenario{
			Name: s.method + " " + s.path + " regular user", Method: s.method, URL: url, Body: body(), Headers: user,
			BeforeTestFunc: setupAnalyticsTest,
			ExpectedStatus: 403, ExpectedContent: []string{`"data":{}`},
		}).Test(t)
		(&tests.ApiScenario{
			Name: s.method + " " + s.path + " superuser", Method: s.method, URL: url, Body: body(), Headers: superuser,
			BeforeTestFunc: setupAnalyticsTest,
			ExpectedStatus: s.status, ExpectedContent: s.expected,
		}).Test(t)
	}
}
