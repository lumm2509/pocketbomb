package apis_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpTest struct {
	*websiteTest
	url string
}

type bearerTransport string

func (b bearerTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(r)
}

func newMCPTest(t testing.TB) *mcpTest {
	w := newWebsiteTest(t, nil, false)
	server := httptest.NewServer(w.mux)
	t.Cleanup(server.Close)
	return &mcpTest{w, server.URL + "/api/mcp"}
}

func (m *mcpTest) token(auth string, scopes ...string) string {
	m.t.Helper()
	body, _ := json.Marshal(map[string]any{"name": "Agent", "scopes": scopes, "expiresIn": 1})
	result := struct {
		Token string `json:"token"`
	}{}
	m.decode(m.auth(http.MethodPost, "/api/agent-tokens", string(body), auth), http.StatusOK, &result)
	return result.Token
}

func (m *mcpTest) connect(token string) *mcp.ClientSession {
	m.t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint: m.url, HTTPClient: &http.Client{Transport: bearerTransport(token)}, DisableStandaloneSSE: true, MaxRetries: -1,
	}, nil)
	if err != nil {
		m.t.Fatal(err)
	}
	m.t.Cleanup(func() { _ = session.Close() })
	return session
}

func (m *mcpTest) call(session *mcp.ClientSession, name string, args map[string]any) (string, bool) {
	m.t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		return err.Error(), false
	}
	text := ""
	for _, content := range result.Content {
		if c, ok := content.(*mcp.TextContent); ok {
			text += c.Text
		}
	}
	return text, !result.IsError
}

func (m *mcpTest) ok(session *mcp.ClientSession, name string, args map[string]any, expected ...string) string {
	m.t.Helper()
	text, ok := m.call(session, name, args)
	if !ok {
		m.t.Fatalf("[%s] Unexpected error %s", name, text)
	}
	for _, v := range expected {
		if !strings.Contains(text, v) {
			m.t.Fatalf("[%s] Missing %q in %s", name, v, text)
		}
	}
	return text
}

func (m *mcpTest) fails(session *mcp.ClientSession, name string, args map[string]any, expected string) {
	m.t.Helper()
	if text, ok := m.call(session, name, args); ok || !strings.Contains(text, expected) {
		m.t.Fatalf("[%s] Expected the error %q, got (%v) %s", name, expected, ok, text)
	}
}

func TestMCPData(t *testing.T) {
	t.Parallel()

	m := newMCPTest(t)
	record := m.product("red-shirt", "Red shirt", true)
	s := m.connect(m.token(m.owner, "records:write", "collections:write", "logs:read"))

	m.ok(s, "get_overview", nil, `"products"`, `"records:write"`)
	m.ok(s, "list_records", map[string]any{"collection": "products", "filter": "handle = 'red-shirt'", "fields": "id,name"}, `"totalItems":1`, "Red shirt")
	m.ok(s, "update_record", map[string]any{"collection": "products", "id": record.Id, "data": map[string]any{"name": "Blue shirt"}}, "Blue shirt")
	m.ok(s, "create_record", map[string]any{"collection": "products", "data": map[string]any{"name": "Cap"}}, "Cap")
	m.ok(s, "delete_record", map[string]any{"collection": "products", "id": record.Id})
	m.fails(s, "get_record", map[string]any{"collection": "products", "id": record.Id}, "404")

	m.ok(s, "create_collection", map[string]any{"name": "tasks", "fields": []any{map[string]any{"name": "title", "type": "text", "required": true}}, "rules": map[string]any{"listRule": ""}}, `"title"`, `"listRule":""`, `"viewRule":null`)
	m.fails(s, "create_record", map[string]any{"collection": "tasks", "data": map[string]any{}}, "title")
	m.ok(s, "create_record", map[string]any{"collection": "tasks", "data": map[string]any{"title": "First"}})
	// the other fields are kept
	m.ok(s, "update_collection", map[string]any{"collection": "tasks", "setFields": []any{map[string]any{"name": "done", "type": "bool"}, map[string]any{"name": "title", "max": 50}}, "staffOnlyRules": []any{"listRule"}}, `"done"`, `"max":50`, `"listRule":null`)
	m.ok(s, "list_records", map[string]any{"collection": "tasks"}, "First")
	m.ok(s, "update_collection", map[string]any{"collection": "tasks", "removeFields": []any{"done"}})
	if text := m.ok(s, "get_collection", map[string]any{"collection": "tasks"}, `"title"`); strings.Contains(text, `"done"`) {
		t.Fatalf("Expected the field to be deleted %s", text)
	}

	m.ok(s, "list_logs", nil, "items")

	// the credentials are never available, neither indirectly
	for _, name := range []string{core.CollectionNameSuperusers, core.CollectionNameOAuth2Clients, core.CollectionNameAPIKeys} {
		m.fails(s, "list_records", map[string]any{"collection": name}, "system collections")
	}
	m.fails(s, "create_record", map[string]any{"collection": core.CollectionNameSuperusers, "data": map[string]any{"email": "a@example.com"}}, "system collections")
	m.fails(s, "list_records", map[string]any{"collection": "products", "filter": "@collection._superusers.tokenKey ~ 'a'"}, "system collections")
	m.fails(s, "create_collection", map[string]any{"name": "leak", "type": "view", "fields": []any{}}, "base or auth")
	m.fails(s, "get_record", map[string]any{"collection": "products", "id": ""}, "missing record id")
	m.fails(s, "get_record", map[string]any{"collection": "products", "id": "../../../settings"}, "404")
	if text := m.ok(s, "get_collection", map[string]any{"collection": "users"}); strings.Contains(strings.ToLower(text), "secret") || strings.Contains(text, "signingKeys") {
		t.Fatalf("Unexpected secrets %s", text)
	}
}

func TestMCPWebsite(t *testing.T) {
	t.Parallel()

	m := newMCPTest(t)
	m.mustSave(map[string]any{"templates/about.json": aboutTemplate})
	s := m.connect(m.token(m.owner, "website:write", "website:publish"))

	m.ok(s, "theme_guide", nil, "{% schema %}")
	m.ok(s, "read_theme_files", map[string]any{"theme": "published", "paths": []any{"templates/about.json"}}, "sections")
	m.fails(s, "write_theme_files", map[string]any{"theme": "published", "files": map[string]any{"assets/a.css": "a{}"}}, "this theme is live")

	draft := core.WebsiteTheme{}
	if err := json.Unmarshal([]byte(m.ok(s, "create_theme", map[string]any{"name": "Agent draft"})), &draft); err != nil {
		t.Fatal(err)
	}
	m.ok(s, "write_theme_files", map[string]any{"theme": draft.Id, "files": map[string]any{
		"sections/ai.liquid":  `<p>Made by {{ section.settings.name }}</p>{% schema %}{"name":"AI","settings":[{"type":"text","id":"name","label":"Name"}]}{% endschema %}`,
		"templates/news.json": `{"title":"News","sections":{"a":{"type":"ai","settings":{"name":"robot"}}},"order":["a"]}`,
	}})
	m.fails(s, "write_theme_files", map[string]any{"theme": draft.Id, "files": map[string]any{"sections/ai.liquid": "{% if %}"}}, "sections/ai.liquid")
	m.ok(s, "edit_theme_file", map[string]any{"theme": draft.Id, "path": "templates/news.json", "edits": []any{map[string]any{"oldText": "robot", "newText": "an agent"}}})
	m.fails(s, "edit_theme_file", map[string]any{"theme": draft.Id, "path": "templates/news.json", "edits": []any{map[string]any{"oldText": `"`, "newText": "'"}}}, "exactly once")
	m.ok(s, "search_theme_files", map[string]any{"theme": draft.Id, "query": "AN AGENT"}, "templates/news.json:1:")
	if text := m.ok(s, "preview_page", map[string]any{"theme": draft.Id, "template": "news"}, "Made by an agent", "Url: http://"); strings.Contains(text, "pb-tools") {
		t.Fatal("Expected the HTML without the tools of the editor")
	}

	m.expect("/news", http.StatusNotFound)
	m.ok(s, "publish_theme", map[string]any{"theme": draft.Id})
	m.expect("/news", http.StatusOK, "Made by an agent")
}

func TestMCPPermissions(t *testing.T) {
	t.Parallel()

	m := newMCPTest(t)

	products, err := m.FindCollectionByNameOrId("products")
	if err != nil {
		t.Fatal(err)
	}
	extCreateStaff(t, m.TestApp, "limited@example.com", core.Permissions{
		Collections: map[string][]string{products.Id: {"list"}},
		System:      map[string]string{core.PermissionResourceWebsite: core.PermissionLevelWrite},
	})
	_, limited := extStaffSession(t, m.TestApp, "limited@example.com")
	staff, err := m.FindAuthRecordByEmail(core.CollectionNameSuperusers, "limited@example.com")
	if err != nil {
		t.Fatal(err)
	}

	// only the tools of the scopes
	names := func(token string) []string {
		result, err := m.connect(token).ListTools(context.Background(), nil)
		if err != nil {
			t.Fatal(err)
		}
		names := []string{}
		for _, tool := range result.Tools {
			names = append(names, tool.Name)
		}
		slices.Sort(names)
		return names
	}
	if v := names(m.token(m.owner, "records:read")); strings.Join(v, ",") != "get_collection,get_overview,get_record,list_records" {
		t.Fatalf("Unexpected tools %v", v)
	}
	if v := names(m.token(m.owner, "website:write")); slices.Contains(v, "publish_theme") || slices.Contains(v, "list_records") || !slices.Contains(v, "write_theme_files") {
		t.Fatalf("Unexpected tools %v", v)
	}
	m.fails(m.connect(m.token(m.owner, "records:read")), "delete_record", map[string]any{"collection": "products", "id": "x"}, "delete_record")

	// never more than the staff member
	token := m.token(limited, core.AgentScopes...)
	s := m.connect(token)
	m.ok(s, "list_records", map[string]any{"collection": "products"}, "items")
	m.fails(s, "create_record", map[string]any{"collection": "products", "data": map[string]any{"name": "x"}}, "403")
	m.fails(s, "create_collection", map[string]any{"name": "x", "fields": []any{}}, "403")
	m.fails(s, "list_logs", nil, "403")
	m.fails(s, "get_collection", map[string]any{"collection": "users"}, "can't see")
	draft := core.WebsiteTheme{}
	if err := json.Unmarshal([]byte(m.ok(s, "create_theme", map[string]any{"name": "Draft"})), &draft); err != nil {
		t.Fatal(err)
	}
	m.fails(s, "write_theme_files", map[string]any{"theme": draft.Id, "files": map[string]any{"assets/x.js": "1"}}, "Only the Owners")

	// it isn't valid in the rest of the API, nor the other tokens here
	m.decode(m.auth(http.MethodGet, "/api/website/themes", "", token), http.StatusUnauthorized, nil)
	m.decode(m.auth(http.MethodGet, "/api/agent-tokens", "", token), http.StatusUnauthorized, nil)
	for _, invalid := range []string{"", m.owner, "pb_at_missing"} {
		m.decode(m.auth(http.MethodPost, "/api/mcp", `{}`, invalid), http.StatusUnauthorized, nil)
	}

	// each one manages only their tokens
	list := func(auth string) string { return m.auth(http.MethodGet, "/api/agent-tokens", "", auth).Body.String() }
	if v := list(limited); strings.Count(v, `"tokenPrefix"`) != 1 || strings.Contains(v, token) || strings.Contains(v, "tokenHash") {
		t.Fatalf("Unexpected tokens %s", v)
	}
	if v := list(m.owner); !strings.Contains(v, "limited@example.com") || strings.Count(v, `"tokenPrefix"`) != 4 {
		t.Fatalf("Unexpected tokens %s", v)
	}
	tokens, err := core.FindAgentTokens(m, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range tokens {
		if item.StaffId != staff.Id {
			m.decode(m.auth(http.MethodDelete, "/api/agent-tokens/"+item.Id, "", limited), http.StatusNotFound, nil)
			break
		}
	}
	m.decode(m.auth(http.MethodPost, "/api/agent-tokens", `{"name":"x","scopes":["all"]}`, m.owner), http.StatusBadRequest, nil)

	// expired
	expired := &core.AgentToken{Name: "x", StaffId: staff.Id, Scopes: []string{"records:read"}, ExpiresAt: types.NowDateTime().Add(-time.Minute)}
	plain, err := core.CreateAgentToken(m, expired)
	if err != nil {
		t.Fatal(err)
	}
	m.decode(m.auth(http.MethodPost, "/api/mcp", `{}`, plain), http.StatusUnauthorized, nil)

	// deleted together with the staff member
	if err := m.Delete(staff); err != nil {
		t.Fatal(err)
	}
	m.decode(m.auth(http.MethodPost, "/api/mcp", `{}`, token), http.StatusUnauthorized, nil)
	if tokens, _ := core.FindAgentTokens(m, staff.Id); len(tokens) != 0 {
		t.Fatalf("Expected the tokens to be deleted, got %d", len(tokens))
	}
}
