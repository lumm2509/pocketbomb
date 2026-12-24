package apis

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/hook"
	"github.com/lumm2509/pocketbomb/tools/inflector"
)

// externalIssuerAllowedRoutes is the list of the OAuth2 server routes (relative to /oauth2/{collection})
// that remain available for the auth collections with an external issuer.
//
// They are needed for the staff impersonation tokens, which are always issued locally.
var externalIssuerAllowedRoutes = []string{
	"/.well-known/openid-configuration",
	"/.well-known/oauth-authorization-server",
	"/jwks.json",
	"/token", // token exchange only
	"/userinfo",
	"/revoke",
	"/introspect",
	"/backchannel-logout",
}

const externalIssuerForbiddenMessage = "The accounts of this collection are managed by an external issuer."

// externalIssuerGuard rejects the hosted login and account pages
// of the auth collections that use an external issuer.
func externalIssuerGuard() *hook.Handler[*core.RequestEvent] {
	return &hook.Handler[*core.RequestEvent]{
		Func: func(e *core.RequestEvent) error {
			collection, err := e.App.FindCachedCollectionByNameOrId(e.Request.PathValue("collection"))
			if err != nil || !collection.IsAuth() || !collection.ExternalIssuer.Enabled {
				return e.Next()
			}

			_, route, _ := strings.Cut(e.Request.Pattern, "/oauth2/{collection}")
			if !slices.Contains(externalIssuerAllowedRoutes, route) {
				return e.NotFoundError(externalIssuerForbiddenMessage, nil)
			}

			return e.Next()
		},
	}
}

// loadExternalAuthToken authenticates the request with an access token of an
// external issuer (see [core.ExternalIssuerConfig]).
//
// Returns [core.ErrNoExternalIssuer] if the token is not from a trusted issuer.
func loadExternalAuthToken(e *core.RequestEvent, token string) error {
	record, claims, err := e.App.FindAuthRecordByExternalToken(e.Request.Context(), token)
	if err != nil {
		return err
	}

	// there is no local login and therefore the AuthRule is checked with each request
	//
	// note: the request body is not loaded because the
	// middleware is executed before the body limit ones
	info := &core.RequestInfo{
		Context: core.RequestInfoContextOAuth2,
		Method:  e.Request.Method,
		Query:   map[string]string{},
		Headers: map[string]string{},
		Body:    map[string]any{},
	}
	for k, v := range e.Request.URL.Query() {
		if len(v) > 0 {
			info.Query[k] = v[0]
		}
	}
	for k, v := range e.Request.Header {
		if len(v) > 0 {
			info.Headers[inflector.Snakecase(k)] = v[0]
		}
	}

	ok, err := e.App.CanAccessRecord(record, info, record.Collection().AuthRule)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("the external auth record doesn't satisfy the collection AuthRule")
	}

	e.Auth = record
	e.Set(core.RequestEventKeyOAuth2, core.NewExternalRequestInfoOAuth2(record, claims))

	return nil
}

// isSameTokenClient reports whether the request access token could be used together
// with an API key of the provided OAuth2 client.
//
// The external issuers tokens have no local client and are
// accepted with the keys of any client of the same auth collection.
func isSameTokenClient(app core.App, auth *core.Record, info *core.RequestInfoOAuth2, clientId string) bool {
	if auth == nil || info == nil {
		return false
	}

	if !info.External {
		return info.ClientId == clientId
	}

	client, err := app.FindOAuth2ClientByClientId(clientId)

	return err == nil && client.CollectionRef() == auth.Collection().Id
}

// POST {issuer}/backchannel-logout (OpenID Connect Back-Channel Logout 1.0 section 2.5)
func externalIssuerBackchannelLogout(e *core.RequestEvent) error {
	collection, err := findOAuth2ServerCollection(e)
	if err != nil {
		return err
	}

	if !collection.ExternalIssuer.Enabled {
		return e.NotFoundError("The collection has no external issuer.", nil)
	}

	e.Response.Header().Set("Cache-Control", "no-store")

	form := struct {
		LogoutToken string `form:"logout_token" json:"logout_token"`
	}{}
	if err := oauth2BindBody(e, &form); err != nil || form.LogoutToken == "" {
		return oauth2JSONError(e, newOAuth2Error(http.StatusBadRequest, oauth2ErrInvalidRequest, "Missing logout_token parameter."))
	}

	claims, err := e.App.RevokeExternalSessions(e.Request.Context(), collection, form.LogoutToken)
	if err != nil {
		e.App.Logger().Warn("Failed external issuer back-channel logout", "collection", collection.Name, "error", err)
		return oauth2JSONError(e, newOAuth2Error(http.StatusBadRequest, oauth2ErrInvalidRequest, "Invalid logout_token."))
	}

	// note: the subject logout changes the record tokenKey, which already resets its realtime clients
	if claims.SessionId != "" {
		realtimeUnsetExternalSession(e.App, collection, claims.SessionId)
	}

	return e.NoContent(http.StatusOK)
}

// realtimeUnsetExternalSession unsets the auth state of the realtime
// clients that were authenticated with the provided external session.
func realtimeUnsetExternalSession(app core.App, collection *core.Collection, sessionId string) {
	for _, chunk := range app.SubscriptionsBroker().ChunkedClients(clientsChunkSize) {
		for _, client := range chunk {
			auth, _ := client.Get(RealtimeClientAuthKey).(*core.Record)
			info, _ := client.Get(RealtimeClientOAuth2Key).(core.RequestInfoOAuth2)
			if auth != nil && auth.Collection().Id == collection.Id && info.External && info.SessionId == sessionId {
				client.Unset(RealtimeClientAuthKey)
			}
		}
	}
}
