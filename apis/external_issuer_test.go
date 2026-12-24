package apis_test

import (
	"encoding/json/v2"
	"net/url"
	"testing"

	"github.com/lumm2509/pocketbomb/apis"
	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/subscriptions"
	"github.com/lumm2509/pocketbomb/tools/types"
)

func TestExternalIssuerRequests(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	users, _ := app.FindCollectionByNameOrId("users")
	user, _ := app.FindAuthRecordByEmail("users", "test@example.com")
	localToken, err := tests.NewSessionAuthToken(app, user)
	if err != nil {
		t.Fatal(err)
	}

	_, usersKey, err := tests.NewAPIKey(app, "users", core.APIKeyKindPublic, tests.AllCollectionsActions)
	if err != nil {
		t.Fatal(err)
	}
	_, clientsKey, err := tests.NewAPIKey(app, "clients", core.APIKeyKindPublic, tests.AllCollectionsActions)
	if err != nil {
		t.Fatal(err)
	}

	mux := newAPIKeyMux(t, app)
	ownURL := "/api/collections/users/records/" + user.Id
	bearer := func(token string) map[string]string {
		return map[string]string{"Authorization": "Bearer " + token}
	}

	mux.expect("local token before", 200, "GET", ownURL, "", bearer(localToken), `"email":"test@example.com"`)

	fake := tests.NewIssuer(t)
	fake.Use(t, app, "users", func(c *core.Collection) {
		c.AuthRule = types.Pointer("name != 'blocked'")
		c.DefaultRoles = users.DefaultRoles
	})

	token := fake.Token(t, map[string]any{"sub": "u1", "sid": "s1", "email": "test@example.com", "email_verified": true})

	mux.expect("external token", 200, "GET", ownURL, "", bearer(token), `"email":"test@example.com"`)
	mux.expect("own sessions endpoint", 200, "GET", "/api/collections/users/sessions", "", bearer(token))
	mux.expect("local token after", 401, "GET", ownURL, "", bearer(localToken))
	mux.expect("not trusted token", 401, "GET", ownURL, "", bearer(tests.NewIssuer(t).Token(t, map[string]any{"sub": "u1"})))
	mux.expect("no superuser access", 403, "GET", "/api/settings", "", bearer(token))

	// the token must be of the same auth collection as the API key client
	headers := bearer(token)
	headers[apis.APIKeyPublicHeader] = usersKey
	mux.expect("same collection key", 200, "GET", ownURL, "", headers)
	headers[apis.APIKeyPublicHeader] = clientsKey
	mux.expect("other collection key", 401, "GET", ownURL, "", headers)

	// local auth methods
	mux.expect("login page", 404, "GET", "/oauth2/users/login", "", nil)
	mux.expect("authorize", 404, "GET", "/oauth2/users/authorize", "", nil)
	mux.expect("signup", 404, "GET", "/oauth2/users/signup", "", nil)
	mux.expect("password reset", 404, "GET", "/oauth2/users/password-reset", "", nil)
	mux.expect("discovery", 200, "GET", "/oauth2/users/.well-known/openid-configuration", "", nil, `"grant_types_supported":["urn:ietf:params:oauth:grant-type:token-exchange"]`)
	mux.expect("refresh token", 400, "POST", "/oauth2/users/token", "grant_type=refresh_token&refresh_token=a&client_id=b", map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, "unsupported_grant_type")
	mux.expect("request email change", 400, "POST", "/api/collections/users/request-email-change", `{"newEmail":"a@example.com"}`, bearer(token))
	mux.expect("request verification", 400, "POST", "/api/collections/users/request-verification", `{}`, bearer(token))
	mux.expect("other collection login", 400, "GET", "/oauth2/clients/authorize", "", nil)

	// the AuthRule is checked with each request
	user, _ = app.FindRecordById("users", user.Id)
	user.Set("name", "blocked")
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	mux.expect("blocked by the AuthRule", 401, "GET", ownURL, "", bearer(token))
	user.Set("name", "")
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	mux.expect("unblocked", 200, "GET", ownURL, "", bearer(token))

	// staff impersonation
	superuser, _ := app.FindAuthRecordByEmail(core.CollectionNameSuperusers, "test@example.com")
	staffToken, err := tests.NewSessionAuthToken(app, superuser)
	if err != nil {
		t.Fatal(err)
	}
	exchange := url.Values{
		"grant_type":         {"urn:ietf:params:oauth:grant-type:token-exchange"},
		"client_id":          {core.OAuth2DashboardClientId},
		"subject_token":      {user.Id},
		"subject_token_type": {"urn:pocketbase:params:oauth:token-type:record_id"},
		"actor_token":        {staffToken},
		"actor_token_type":   {"urn:ietf:params:oauth:token-type:access_token"},
	}
	body := mux.expect("impersonate", 200, "POST", "/oauth2/users/token", exchange.Encode(), map[string]string{"Content-Type": "application/x-www-form-urlencoded"})
	data := map[string]any{}
	if err := json.Unmarshal([]byte(body), &data); err != nil {
		t.Fatal(err)
	}
	impersonation, _ := data["access_token"].(string)
	mux.expect("impersonation token", 200, "GET", ownURL, "", bearer(impersonation))
}

func TestExternalIssuerBackchannelLogout(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	mux := newAPIKeyMux(t, app)
	fake := tests.NewIssuer(t)
	form := func(token string) string { return url.Values{"logout_token": {token}}.Encode() }
	formHeaders := map[string]string{"Content-Type": "application/x-www-form-urlencoded"}
	logoutURL := "/oauth2/users/backchannel-logout"

	mux.expect("no external issuer", 404, "POST", logoutURL, form("a"), formHeaders)

	fake.Use(t, app, "users")

	token := fake.Token(t, map[string]any{"sub": "u1", "sid": "s1", "email": "test@example.com", "email_verified": true})
	auth := map[string]string{"Authorization": token}
	sessionsURL := "/api/collections/users/sessions"
	mux.expect("before", 200, "GET", sessionsURL, "", auth)

	clients := map[string]*subscriptions.DefaultClient{}
	for _, sid := range []string{"s1", "s2"} {
		client := subscriptions.NewDefaultClient()
		app.SubscriptionsBroker().Register(client)
		clients[sid] = client
		mux.expect("subscribe "+sid, 204, "POST", "/api/realtime", `{"clientId":"`+client.Id()+`","subscriptions":["demo2/*"]}`, map[string]string{
			"Authorization": fake.Token(t, map[string]any{"sub": "u1", "sid": sid}),
		})
	}

	mux.expect("missing token", 400, "POST", logoutURL, "", formHeaders, "invalid_request")
	mux.expect("invalid token", 400, "POST", logoutURL, form(token), formHeaders, "invalid_request")
	mux.expect("still valid", 200, "GET", sessionsURL, "", auth)

	mux.expect("logout", 200, "POST", logoutURL, form(fake.LogoutToken(t, map[string]any{"sid": "s1"})), formHeaders)
	mux.expect("after", 401, "GET", sessionsURL, "", auth)

	if clients["s1"].Get(apis.RealtimeClientAuthKey) != nil {
		t.Fatal("Expected the realtime client of the ended session to be unauthenticated")
	}
	if clients["s2"].Get(apis.RealtimeClientAuthKey) == nil {
		t.Fatal("Expected the realtime client of the other session to be preserved")
	}
}
