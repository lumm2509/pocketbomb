package apis_test

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
)

const oauth2TestPagesApp = "http://localhost:5174"

func oauth2CustomPages(c *core.Collection) {
	c.OAuth2Server.PagesURL = oauth2TestPagesApp + "/"
	c.PasswordAuth.Enabled = true
	c.OTP.Enabled = true
}

// json performs a step the way an app that renders its own pages does.
func (b *oauth2Browser) json(method string, path string, values map[string]string, headers map[string]string) (*http.Response, map[string]any) {
	b.t.Helper()

	all := map[string]string{"Accept": "application/json", "Origin": oauth2TestPagesApp}
	body := ""
	if values != nil {
		all["Content-Type"] = "application/x-www-form-urlencoded"
		body = oauth2Form(values)
	}
	for k, v := range headers {
		all[k] = v
	}

	res, raw := b.do(method, path, body, all)

	return res, parseJSONMap(b.t, raw)
}

func oauth2PageValue(t testing.TB, body map[string]any, path ...string) any {
	t.Helper()

	var value any = body
	for _, k := range path {
		m, ok := value.(map[string]any)
		if !ok {
			return nil
		}
		value = m[k]
	}

	return value
}

func TestOAuth2ServerCustomPages(t *testing.T) {
	t.Parallel()

	setup := func(t *testing.T) (*tests.TestApp, *oauth2Browser, string) {
		t.Helper()

		app, _ := tests.NewTestApp()
		t.Cleanup(app.Cleanup)

		oauth2AuthorizeSetup(t, app)
		oauth2PrepareIssuer(t, app, "users", oauth2CustomPages)

		b := newOAuth2Browser(t, app)
		res := b.authorize("users", "app", nil)
		query := oauth2ExpectRedirect(t, res, oauth2TestPagesApp+"/login?", map[string]string{"auth_state": "*"})

		for _, c := range res.Cookies() {
			if c.Path != "/" {
				t.Fatalf("Expected the app to receive the cookie %q, got path %q", c.Name, c.Path)
			}
		}

		return app, b, query.Get("auth_state")
	}

	t.Run("password", func(t *testing.T) {
		_, b, handle := setup(t)

		res, body := b.json(http.MethodGet, "/oauth2/users/login?auth_state="+handle, nil, nil)
		if res.StatusCode != http.StatusOK || body["step"] != "login" || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("Expected the login step, got %d %v", res.StatusCode, body)
		}
		if v := oauth2PageValue(t, body, "page", "passwordAction"); v != "/oauth2/users/login/password" {
			t.Fatalf("Expected the action to stay in the issuer, got %v", v)
		}
		if v, _ := oauth2PageValue(t, body, "page", "passwordResetURL").(string); !strings.HasPrefix(v, oauth2TestPagesApp+"/password-reset?") {
			t.Fatalf("Expected the link to go to the app, got %v", v)
		}

		form := map[string]string{
			"auth_state": handle,
			"csrf":       oauth2PageValue(t, body, "page", "csrf").(string),
			"identity":   "test@example.com",
			"password":   "wrong",
		}

		var known, unknown string
		for _, identity := range []string{"test@example.com", "missing@example.com"} {
			form["identity"] = identity
			res, body = b.json(http.MethodPost, "/oauth2/users/login/password", form, nil)
			if res.StatusCode != http.StatusBadRequest || oauth2PageValue(t, body, "page", "error", "code") != "invalid_credentials" {
				t.Fatalf("Expected invalid_credentials, got %d %v", res.StatusCode, body)
			}
			known, unknown = unknown, oauth2PageValue(t, body, "page", "error", "message").(string)
		}
		if known != unknown {
			t.Fatalf("Expected the same answer for both accounts, got %q and %q", known, unknown)
		}

		form["identity"], form["password"] = "test@example.com", "1234567890"

		// neither another site nor another browser can perform the step
		res, body = b.json(http.MethodPost, "/oauth2/users/login/password", form, map[string]string{"Origin": "http://evil.example"})
		if res.StatusCode != http.StatusBadRequest || oauth2PageValue(t, body, "page", "code") != "invalid_form" {
			t.Fatalf("Expected invalid_form, got %d %v", res.StatusCode, body)
		}
		res, body = b.clone(false).json(http.MethodGet, "/oauth2/users/login?auth_state="+handle, nil, nil)
		if res.StatusCode != http.StatusBadRequest || oauth2PageValue(t, body, "page", "code") != "expired_flow" {
			t.Fatalf("Expected expired_flow, got %d %v", res.StatusCode, body)
		}

		res, body = b.json(http.MethodPost, "/oauth2/users/login/password", form, nil)
		location, _ := body["url"].(string)
		if res.StatusCode != http.StatusOK || body["step"] != "redirect" || !strings.HasPrefix(location, oauth2TestRedirectURI+"?") {
			t.Fatalf("Expected the client redirect, got %d %v", res.StatusCode, body)
		}
		u, _ := url.Parse(location)
		if res, tokens := b.exchange("users", "app", u.Query().Get("code"), nil); res.StatusCode != http.StatusOK || tokens["access_token"] == nil {
			t.Fatalf("Expected tokens, got %d %v", res.StatusCode, tokens)
		}
	})

	t.Run("one-time code", func(t *testing.T) {
		app, b, handle := setup(t)

		_, body := b.json(http.MethodGet, "/oauth2/users/login/otp?auth_state="+handle, nil, nil)
		if body["step"] != "otp" {
			t.Fatalf("Expected the otp step, got %v", body)
		}
		form := map[string]string{"auth_state": handle, "csrf": oauth2PageValue(t, body, "page", "csrf").(string), "email": "test2@example.com"}

		_, known := b.json(http.MethodPost, "/oauth2/users/login/otp", form, nil)
		form["email"] = "missing@example.com"
		_, unknown := b.json(http.MethodPost, "/oauth2/users/login/otp", form, nil)
		if known["step"] != "otp" || oauth2PageValue(t, known, "page", "sentInfo") != oauth2PageValue(t, unknown, "page", "sentInfo") {
			t.Fatalf("Expected the same answer, got %v and %v", known, unknown)
		}

		form["code"] = "000"
		_, body = b.json(http.MethodPost, "/oauth2/users/login/otp/verify", form, nil)
		if oauth2PageValue(t, body, "page", "error", "code") != "invalid_code" {
			t.Fatalf("Expected invalid_code, got %v", body)
		}

		oauth2SetOTPPassword(t, app, b.sessionByHandle(handle).Id, "12345678")
		form["code"] = "12345678"
		_, body = b.json(http.MethodPost, "/oauth2/users/login/otp/verify", form, nil)
		if location, _ := body["url"].(string); !strings.HasPrefix(location, oauth2TestRedirectURI+"?code=") {
			t.Fatalf("Expected the client redirect, got %v", body)
		}
	})

	t.Run("rejected fields", func(t *testing.T) {
		app, b, handle := setup(t)

		collection, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			t.Fatal(err)
		}
		rule := ""
		collection.CreateRule = &rule
		if err := app.Save(collection); err != nil {
			t.Fatal(err)
		}

		_, body := b.json(http.MethodGet, "/oauth2/users/signup?auth_state="+handle, nil, nil)
		_, body = b.json(http.MethodPost, "/oauth2/users/signup", map[string]string{
			"auth_state":      handle,
			"csrf":            oauth2PageValue(t, body, "page", "csrf").(string),
			"email":           "invalid",
			"password":        "1234567890",
			"passwordConfirm": "1234567890",
		}, nil)
		if oauth2PageValue(t, body, "page", "error", "code") != "signup_failed" ||
			oauth2PageValue(t, body, "page", "error", "fields", "email") != "validation_is_email" {
			t.Fatalf("Expected the code of the email field, got %v", body)
		}
	})

	t.Run("browsers are sent to the app", func(t *testing.T) {
		_, b, handle := setup(t)

		for path, expected := range map[string]string{
			"/login?error=upstream&auth_state=" + handle: "/login?auth_state=" + handle + "&error=upstream",
			"/login?auth_state=missing":                  "/message?code=expired_flow",
			"/verify-email?token=missing":                "/message?code=invalid_link",
			"/password-reset":                            "/password-reset?",
			"/verify-email/request?auth_state=x":         "/verify-email/request?auth_state=x",
		} {
			res, _ := b.get("/oauth2/users" + path)
			if location := res.Header.Get("Location"); location != oauth2TestPagesApp+expected {
				t.Fatalf("%s: expected %q, got %d %q", path, expected, res.StatusCode, location)
			}
		}

		// the logout confirmation has no page in the app
		res, body := b.get("/oauth2/users/logout")
		b.expectStatus(res, body, http.StatusOK)
		if !strings.Contains(body, "Do you want to sign out?") {
			t.Fatalf("Expected the builtin confirmation:\n%s", body)
		}
	})
}

func TestOAuth2ServerPagesURLValidation(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	for value, valid := range map[string]bool{
		"":                             true,
		"https://accounts.example.com": true,
		"http://localhost:5174/x":      true,
		"/login":                       false,
		"javascript:alert(1)":          false,
		"https://a:b@example.com":      false,
		"https://example.com?a=1":      false,
		"https://example.com#a":        false,
	} {
		collection, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			t.Fatal(err)
		}
		collection.OAuth2Server.PagesURL = value
		if err := app.Validate(collection); (err == nil) != valid {
			t.Errorf("%q: expected valid=%v, got %v", value, valid, err)
		}
	}
}

// The attempts against one account are counted together no matter where they come from.
func TestOAuth2ServerSubjectRateLimit(t *testing.T) {
	t.Parallel()

	for _, identity := range []string{"test@example.com", "missing@example.com"} {
		t.Run(identity, func(t *testing.T) {
			t.Parallel()

			app, _ := tests.NewTestApp()
			defer app.Cleanup()

			oauth2AuthorizeSetup(t, app)
			oauth2PrepareIssuer(t, app, "users", oauth2CustomPages)
			app.Settings().TrustedProxy.Headers = []string{"X-Forwarded-For"}

			b := newOAuth2Browser(t, app)
			res := b.authorize("users", "app", nil)
			handle := oauth2ExpectRedirect(t, res, oauth2TestPagesApp+"/login?", nil).Get("auth_state")
			_, body := b.json(http.MethodGet, "/oauth2/users/login?auth_state="+handle, nil, nil)

			attempt := func(i int, identity string, password string) (int, any) {
				res, answer := b.json(http.MethodPost, "/oauth2/users/login/password", map[string]string{
					"auth_state": handle,
					"csrf":       oauth2PageValue(t, body, "page", "csrf").(string),
					"identity":   identity,
					"password":   password,
				}, map[string]string{"X-Forwarded-For": fmt.Sprintf("203.0.113.%d", i)})
				return res.StatusCode, oauth2PageValue(t, answer, "page", "error", "code")
			}

			for i := range 20 {
				if status, code := attempt(i, identity, "wrong"); status != http.StatusBadRequest || code != "invalid_credentials" {
					t.Fatalf("attempt %d: got %d %v", i, status, code)
				}
			}
			// not even with the right password, or written in another way
			for _, v := range []string{identity, strings.ToUpper(identity)} {
				if status, code := attempt(200, v, "1234567890"); status != http.StatusTooManyRequests || code != "too_many_attempts" {
					t.Fatalf("%s: expected too_many_attempts, got %d %v", v, status, code)
				}
			}
			if status, code := attempt(201, "other@example.com", "wrong"); status != http.StatusBadRequest {
				t.Fatalf("expected the other accounts to continue, got %d %v", status, code)
			}
		})
	}
}
