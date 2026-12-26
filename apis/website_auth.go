package apis

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/security"
)

// Website sessions
// -------------------------------------------------------------------
//
// The website is a first-party client of the OAuth2 server like any other app: the visitors sign in with
// the hosted pages of their auth collection and the authorization code is exchanged by the server itself.
//
// The browser only has the refresh token of the resulting auth session in a HttpOnly cookie. It is used only by the
// pages, their forms and the protected files, aka. the API never accepts the cookie (it doesn't need CSRF protection).

const (
	websiteSessionCookie = "pb_website_session"

	// websiteLoginCookiePrefix is the prefix of the cookie of a pending sign
	// in (there could be more than one, e.g. in different tabs).
	websiteLoginCookiePrefix = "pb_website_login_"

	websiteAuthPath      = "/api/website/auth/"
	websiteLoginDuration = core.AuthSessionFlowDuration
)

type websitePendingLogin struct {
	State    string `json:"state"`
	Verifier string `json:"verifier"`
	ReturnTo string `json:"returnTo"`
}

func bindWebsiteAuthApi(rg *router.RouterGroup[*core.RequestEvent]) {
	rg.GET("/auth/login", websiteLogin)
	rg.GET("/auth/callback", websiteLoginCallback)
}

// websiteLogin redirects to the hosted sign in page.
func websiteLogin(e *core.RequestEvent) error {
	collection, err := e.App.Website().AuthCollection()
	if err != nil {
		return websiteAuthError(e, err)
	}
	client, err := e.App.Website().Client(collection)
	if err != nil {
		return websiteAuthError(e, err)
	}

	query := e.Request.URL.Query()

	login := websitePendingLogin{
		State:    security.RandomString(40),
		Verifier: security.RandomString(64),
		ReturnTo: websiteReturnPath(query.Get("return_to")),
	}
	raw, err := json.Marshal(login)
	if err != nil {
		return e.InternalServerError("", err)
	}
	setWebsiteCookie(e, websiteLoginCookie(login.State), base64.RawURLEncoding.EncodeToString(raw), websiteAuthPath, int(websiteLoginDuration.Seconds()))

	challenge := sha256.Sum256([]byte(login.Verifier))

	params := url.Values{}
	params.Set("client_id", client.ClientId())
	params.Set("redirect_uri", websiteOrigin(e)+core.WebsiteLoginCallbackPath)
	params.Set("response_type", "code")
	params.Set("scope", strings.Join(client.Scopes(), " "))
	params.Set("state", login.State)
	params.Set("code_challenge", base64.RawURLEncoding.EncodeToString(challenge[:]))
	params.Set("code_challenge_method", "S256")
	if query.Get("register") != "" && oauth2SignupAllowed(collection) {
		params.Set("prompt", oauth2PromptCreate)
	}

	setOAuth2NoStoreHeaders(e)

	return e.Redirect(http.StatusFound, oauth2IssuerPath(e.App, collection)+"/authorize?"+params.Encode())
}

func websiteAuthError(e *core.RequestEvent, err error) error {
	if errors.Is(err, core.ErrWebsiteAuth) {
		return e.BadRequestError(err.Error()+".", err)
	}
	return e.InternalServerError("Failed to start the sign in.", err)
}

// websiteLoginCallback creates the session of the visitor.
func websiteLoginCallback(e *core.RequestEvent) error {
	setOAuth2NoStoreHeaders(e)

	query := e.Request.URL.Query()

	login := websitePendingLogin{}
	cookieName := websiteLoginCookie(query.Get("state"))
	if cookie, err := e.Request.Cookie(cookieName); err == nil {
		raw, _ := base64.RawURLEncoding.DecodeString(cookie.Value)
		_ = json.Unmarshal(raw, &login)
	}
	if login.State == "" || !security.Equal(login.State, query.Get("state")) {
		return e.BadRequestError("The sign in has expired. Please go back to the website and try again.", nil)
	}
	setWebsiteCookie(e, cookieName, "", websiteAuthPath, -1)

	returnTo := websiteReturnPath(login.ReturnTo)

	if code := query.Get("error"); code != "" {
		if code == oauth2ErrAccessDenied {
			return e.Redirect(http.StatusFound, returnTo) // e.g. cancelled by the visitor
		}
		return e.BadRequestError("Failed to sign in. Please go back to the website and try again.", errors.New(code+": "+query.Get("error_description")))
	}

	collection, err := e.App.Website().AuthCollection()
	if err != nil {
		return websiteAuthError(e, err)
	}
	client, err := e.App.Website().Client(collection)
	if err != nil {
		return websiteAuthError(e, err)
	}

	token, err := websiteExchangeCode(e, collection, client, query.Get("code"), login.Verifier)
	if err != nil {
		return e.BadRequestError("Failed to sign in. Please go back to the website and try again.", err)
	}
	session, err := e.App.FindAuthSessionByRefreshToken(token)
	if err != nil {
		return e.InternalServerError("Failed to load the session.", err)
	}

	// e.g. signed in again with another account
	if previous := findWebsiteSession(e); previous != nil && previous.Id != session.Id {
		oauth2EndSession(e.App, previous, "website sign in")
	}

	setWebsiteCookie(e, websiteSessionCookie, token, "/", max(1, int(time.Until(session.ExpiresAt().Time()).Seconds())))

	return e.Redirect(http.StatusFound, returnTo)
}

// websiteExchangeCode calls the token endpoint (with its checks and hooks) and returns the refresh token.
func websiteExchangeCode(e *core.RequestEvent, collection *core.Collection, client *core.OAuth2Client, code string, verifier string) (string, error) {
	body := url.Values{}
	body.Set("grant_type", oauth2GrantTypeAuthorizationCode)
	body.Set("client_id", client.ClientId())
	body.Set("code", code)
	body.Set("redirect_uri", websiteOrigin(e)+core.WebsiteLoginCallbackPath)
	body.Set("code_verifier", verifier)

	r, err := http.NewRequestWithContext(e.Request.Context(), http.MethodPost, oauth2IssuerPath(e.App, collection)+"/token", strings.NewReader(body.Encode()))
	if err != nil {
		return "", err
	}
	r.SetPathValue("collection", collection.Name)
	r.Host, r.RemoteAddr, r.TLS = e.Request.Host, e.Request.RemoteAddr, e.Request.TLS
	r.Header = e.Request.Header.Clone()
	r.Header.Del("Authorization") // it would be used as the client credentials
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Body = &router.RereadableReadCloser{ReadCloser: r.Body}
	defer r.Body.Close()

	rec := httptest.NewRecorder()
	event := &core.RequestEvent{App: e.App}
	event.Request = r
	event.Response = &router.ResponseWriter{ResponseWriter: rec}

	if err := oauth2ServerToken(event); err != nil {
		return "", err
	}

	result := oauth2TokenResponse{}
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		return "", err
	}
	if rec.Code != http.StatusOK || result.RefreshToken == "" {
		oerr := oauth2Error{}
		_ = json.Unmarshal(rec.Body.Bytes(), &oerr)
		return "", &oerr
	}

	return result.RefreshToken, nil
}

// findWebsiteSession returns the session of the website cookie (nil if missing or not active).
func findWebsiteSession(e *core.RequestEvent) *core.AuthSession {
	cookie, err := e.Request.Cookie(websiteSessionCookie)
	if err != nil || cookie.Value == "" || len(cookie.Value) > 255 {
		return nil
	}
	session, err := e.App.FindAuthSessionByRefreshToken(cookie.Value)
	if err != nil || !session.IsActive() || session.HasRefreshExpired() {
		return nil
	}
	return session
}

// websiteAuth returns the signed in visitor with the related token data (nil for the guests).
//
// The visitor has exactly the same access as with an access token of its session.
func websiteAuth(e *core.RequestEvent) (*core.Record, *core.RequestInfoOAuth2) {
	session := findWebsiteSession(e)
	if session == nil {
		return nil, nil
	}

	fail := func(err error) (*core.Record, *core.RequestInfoOAuth2) {
		e.App.Logger().Debug("Invalid website session", "error", err, "sessionId", session.Id)
		return nil, nil
	}

	client, err := e.App.FindOAuth2ClientById(session.Client())
	if err != nil {
		return fail(err)
	}
	if !client.IsWebsite() {
		return fail(errors.New("the session is of another client"))
	}
	collection, err := e.App.FindCachedCollectionByNameOrId(session.CollectionRef())
	if err != nil {
		return fail(err)
	}
	if collection.System {
		return fail(errors.New("the staff can't have a website session"))
	}
	record, err := e.App.FindRecordById(collection, session.RecordRef())
	if err != nil {
		return fail(err)
	}
	if err := session.AttachActor(record, client); err != nil {
		return fail(err)
	}

	// all checks of the tokens are applied too (e.g. ended root session or disabled client)
	token, err := session.NewAccessToken()
	if err != nil {
		return fail(err)
	}
	record, err = e.App.FindAuthRecordByToken(token, core.TokenTypeAuth)
	if err != nil {
		return fail(err)
	}

	return record, newAuthTokenOAuth2Info(e.App, record, token)
}

// loadWebsiteAuth replaces the auth state of the request with the one of the website cookie.
func loadWebsiteAuth(e *core.RequestEvent) {
	record, info := websiteAuth(e)
	e.Auth = record
	if info != nil {
		e.Set(core.RequestEventKeyOAuth2, info)
	} else {
		e.Set(core.RequestEventKeyOAuth2, nil)
	}
}

// websiteLogout ends the session and the related single sign-on one, otherwise
// the next sign in wouldn't ask for the credentials.
func websiteLogout(e *core.RequestEvent) {
	if session := findWebsiteSession(e); session != nil {
		if root, err := e.App.FindAuthSessionById(session.Parent()); err == nil && !root.IsTerminal() {
			oauth2EndSession(e.App, root, "website sign out")
		}
		if session, err := e.App.FindAuthSessionById(session.Id); err == nil && !session.IsTerminal() {
			oauth2EndSession(e.App, session, "website sign out")
		}
	}

	setWebsiteCookie(e, websiteSessionCookie, "", "/", -1)
}

// websiteLogoutForm handles the "logout" forms.
func websiteLogoutForm(e *core.WebsiteFormEvent) error {
	websiteLogout(e.RequestEvent)
	return nil
}

// -------------------------------------------------------------------

// websiteLoginCookie returns the cookie name of a pending sign in (only a part of the state is needed).
func websiteLoginCookie(state string) string {
	name := []byte{}
	for i := 0; i < len(state) && len(name) < 10; i++ {
		if c := state[i]; c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' {
			name = append(name, c)
		}
	}
	return websiteLoginCookiePrefix + string(name)
}

func setWebsiteCookie(e *core.RequestEvent, name string, value string, path string, maxAge int) {
	e.SetCookie(&http.Cookie{
		Name:     name,
		Value:    value,
		Path:     path,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   strings.HasPrefix(websiteOrigin(e), "https://"),
		SameSite: http.SameSiteLaxMode,
	})
}

// websiteOrigin returns the public origin of the request.
//
// The scheme is the one of the app url if it has the same
// host, e.g. behind a TLS proxy that isn't configured as trusted.
func websiteOrigin(e *core.RequestEvent) string {
	u, err := url.Parse(e.App.Settings().Meta.AppURL)
	if err == nil && u.Host != "" && strings.EqualFold(u.Host, e.Request.Host) && (u.Scheme == "http" || u.Scheme == "https") {
		return u.Scheme + "://" + strings.ToLower(u.Host)
	}
	return e.RequestOrigin()
}

// websiteReturnPath returns the path if it is of the same website or otherwise the home page.
func websiteReturnPath(value string) string {
	u, err := url.Parse(value)
	if err != nil || u.Scheme != "" || u.Host != "" || !strings.HasPrefix(value, "/") ||
		strings.HasPrefix(value, "//") || strings.ContainsFunc(value, func(r rune) bool { return r < ' ' || r == '\\' || r == 0x7f }) {
		return "/"
	}
	return value
}
