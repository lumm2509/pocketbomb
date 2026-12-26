package apis_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/analytics"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/types"
)

func TestWebsiteRecordAndAuthTags(t *testing.T) {
	t.Parallel()

	w, _, records := newWebsiteDataTest(t)
	w.mustSave(map[string]any{"snippets/who.liquid": `{% auth %}[in]{% else %}[out]{% endauth %}`})
	w.saveListPage(`{% record 'products', id: request.query.id, as: 'a' %}A:{{ a.name }}{{ a.cost }};
{% record 'products', filter: 'handle = {:h}', h: request.query.h, as: 'b' %}{% if b %}B:{{ b.name }}{% else %}B:none{% endif %};
{% auth %}hi {{ user.email }}{% else %}guest{% endauth %}{% render 'who' %}`)

	server := httptest.NewServer(w.mux)
	defer server.Close()
	b := newWebsiteBrowser(t, server)

	_, body := b.get("/list?id=" + records["bota"].Id + "&h=h2")
	expectBody(t, body, []string{"A:bota;", "B:mesa;", "guest[out]"}, []string{"secret"})
	_, body = b.get("/list?id=" + records["bota oculta"].Id + "&h=" + url.QueryEscape("x' || 1=1 || '"))
	expectBody(t, body, []string{"A:;", "B:none;"}, []string{"oculta"})
	_, body = b.get("/list")
	expectBody(t, body, []string{"A:;", "B:none;"}, nil)
	_, body = b.login("/list", "test@example.com")
	expectBody(t, body, []string{"hi test@example.com[in]"}, []string{"guest"})
}

func TestWebsiteLLMTag(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	var calls, fail atomic.Int32
	var mu sync.Mutex
	last := ""
	provider := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		raw := make([]byte, r.ContentLength)
		for n := 0; n < len(raw); {
			m, err := r.Body.Read(raw[n:])
			n += m
			if err != nil {
				break
			}
		}
		mu.Lock()
		last = string(raw)
		mu.Unlock()
		calls.Add(1)
		time.Sleep(50 * time.Millisecond)
		if fail.Load() > 0 {
			rw.WriteHeader(http.StatusBadRequest)
			return
		}
		rw.Header().Set("Content-Type", "application/json")
		_, _ = rw.Write([]byte(`{"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"<b>text</b>"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1}}`))
	}))
	defer provider.Close()

	w.Settings().LLM = core.LLMConfig{
		DefaultProvider: "fake",
		Logs:            core.LLMLogsConfig{Enabled: true, MaxDays: 7},
		Providers:       []core.LLMProviderConfig{{Name: "fake", Provider: llm.ProviderOpenAICompatible, BaseURL: provider.URL, APIKey: "k", DefaultModel: "m", Enabled: true}},
		Profiles: []core.LLMProfile{
			{Name: "public", Rule: types.Pointer("")},
			{Name: "limited", Rule: types.Pointer(""), Quotas: core.LLMProfileQuotas{PerGuestIP: core.LLMQuota{Requests: 1, Window: core.LLMQuotaWindowHour}}},
			{Name: "members", Rule: types.Pointer("@request.auth.id != ''")},
			{Name: "staff"},
		},
	}
	if err := w.Save(w.Settings()); err != nil {
		t.Fatal(err)
	}
	tag := func(options string) string {
		return `{% if request.query.skip %}{% else %}{% llm ` + options + ` %}T:{{ llm.text }}:{{ llm.error }};{% endif %}`
	}
	expectCalls := func(expected int32) {
		t.Helper()
		if v := calls.Swap(0); v != expected {
			t.Fatalf("Expected %d calls, got %d", expected, v)
		}
	}
	get := func(path string) string {
		t.Helper()
		res := w.do(http.MethodGet, path, "", nil)
		if res.Code != http.StatusOK {
			t.Fatalf("[%s] Expected 200, got %d", path, res.Code)
		}
		return res.Body.String()
	}

	// nothing is generated on save nor if the tag isn't reached
	w.saveListPage(tag(`'public', prompt: 'Describe {:q} {:list}', q: request.query.q, list: collections.products`))
	get("/list?skip=1")
	expectCalls(0)

	// a single request for the simultaneous visits, then from the cache
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if body := w.do(http.MethodGet, "/list?q=shoes", "", nil).Body.String(); !strings.Contains(body, "T:&lt;b&gt;text&lt;/b&gt;:false;") {
				t.Errorf("Unexpected text %s", body)
			}
		})
	}
	wg.Wait()
	get("/list?q=shoes")
	expectCalls(1)
	if !strings.Contains(last, "Describe shoes [") {
		t.Fatalf("Unexpected prompt %s", last)
	}
	get("/list?q=boots")
	expectCalls(1)

	// without cache
	w.saveListPage(tag(`'public', prompt: 'x', cache: 0`))
	get("/list")
	get("/list")
	expectCalls(2)

	// the errors don't break the page and aren't repeated
	fail.Store(1)
	w.saveListPage(tag(`'public', prompt: 'other'`))
	expectBody(t, get("/list"), []string{"T::true;"}, nil)
	get("/list")
	expectCalls(1)
	fail.Store(0)

	// quota, but the cached texts are still available
	w.saveListPage(tag(`'limited', prompt: 'Q {:q}', q: request.query.q`))
	expectBody(t, get("/list?q=1"), []string{"text&lt;/b&gt;:false;"}, nil)
	expectBody(t, get("/list?q=2"), []string{"T::true;"}, nil)
	expectBody(t, get("/list?q=1"), []string{"text&lt;/b&gt;:false;"}, nil)
	expectCalls(1)

	// rules, also for the cached texts
	w.saveListPage(tag(`'members', prompt: 'x'`))
	expectBody(t, get("/list"), []string{"T::true;"}, nil)
	b := newWebsiteBrowser(t, server)
	_, body := b.login("/list", "test@example.com")
	expectBody(t, body, []string{"text&lt;/b&gt;:false;"}, nil)
	expectBody(t, get("/list"), []string{"T::true;"}, nil)
	expectCalls(1)
	w.saveListPage(tag(`'staff', prompt: 'x'`))
	expectBody(t, get("/list"), []string{"T::true;"}, nil)
	expectCalls(0)

	// max texts of a page
	w.saveListPage(tag(`'public', prompt: '1'`) + tag(`'public', prompt: '2'`) + tag(`'public', prompt: '3'`) + tag(`'public', prompt: '4'`))
	expectBody(t, get("/list"), []string{"T::true;"}, nil)
	expectCalls(3)

	if res := w.save(w.owner, map[string]any{"sections/list.liquid": tag(`'missing', prompt: 'x'`) + `{% schema %}{"name":"L"}{% endschema %}`}); res.Code != http.StatusBadRequest {
		t.Fatalf("Expected 400 for a missing profile, got %d", res.Code)
	}
}

func TestWebsiteEventTag(t *testing.T) {
	t.Parallel()

	w, server := newWebsiteAuthTest(t)
	w.saveListPage(`{% if request.query.go %}{% event 'product_viewed', product: 'p1', price: 10 %}{% endif %}ok`)
	b := newWebsiteBrowser(t, server)

	b.get("/list?go=1") // disabled

	w.Settings().Analytics.Enabled = true
	w.Settings().Analytics.CaptureIP = false
	if err := w.Save(w.Settings()); err != nil {
		t.Fatal(err)
	}
	b.get("/list")
	b.get("/list?go=1&section_id=main")
	b.send(http.MethodHead, "/list?go=1", "", nil, nil)
	b.send(http.MethodGet, "/list?go=1", "", nil, map[string]string{"Sec-Purpose": "prefetch"})
	b.login("/list?go=1", "test@example.com")

	if err := w.Analytics().Flush(); err != nil {
		t.Fatal(err)
	}
	events, err := w.Analytics().Events(context.Background(), analytics.EventsQuery{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 2 {
		t.Fatalf("Expected 2 events, got %d", len(events))
	}
	user, _ := w.FindAuthRecordByEmail("users", "test@example.com")
	ids := map[string]bool{}
	for _, event := range events {
		ids[event.DistinctID] = true
		props := string(event.Properties)
		if event.Event != "product_viewed" || !strings.Contains(props, `"p1"`) || strings.Contains(props, "$ip") || strings.Contains(props, "section_id") {
			t.Fatalf("Unexpected event %s %s", event.Event, props)
		}
	}
	if !ids[user.Id] || len(ids) != 2 {
		t.Fatalf("Unexpected ids %v", ids)
	}
}
