package apis

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/pages"
)

// human readable descriptions of the builtin scopes (used in the consent page)
var oauth2ScopeDescriptions = map[string]string{
	core.OAuth2ScopeOpenId:        "Verify your identity",
	core.OAuth2ScopeEmail:         "View your email address",
	core.OAuth2ScopeProfile:       "View your basic profile info",
	core.OAuth2ScopeOfflineAccess: "Stay signed in (access your data while you are not using the app)",
}

// oauth2RenderPage renders one of the hosted pages (see [pages.Render])
// with the issuer collection branding.
//
// The requests that accept JSON receive the page data instead, and the browsers
// are redirected to the matching page of the collection PagesURL app (if set).
func oauth2RenderPage(e *core.RequestEvent, collection *core.Collection, status int, name string, page any) error {
	if oauth2WantsJSON(e) {
		e.Response.Header().Set("Cache-Control", "no-store")

		return e.JSON(status, map[string]any{
			"step":     strings.TrimPrefix(name, "oauth2/"),
			"branding": pages.NewBranding(e.App, collection),
			"page":     page,
		})
	}

	if collection.OAuth2Server.PagesURL != "" {
		if path := oauth2CustomPagePath(e, name, page); path != "" {
			return e.Redirect(oauth2RedirectStatus(e), oauth2PagesURL(e.App, collection)+path)
		}
	}

	if err := pages.Render(e.Response, status, name, pages.NewBranding(e.App, collection), page); err != nil {
		return e.InternalServerError("Failed to render the hosted page.", err)
	}

	return nil
}

// oauth2WantsJSON reports whether the client performs the hosted steps itself.
//
// Browser navigations always accept text/html.
func oauth2WantsJSON(e *core.RequestEvent) bool {
	accept := e.Request.Header.Get("Accept")

	return strings.Contains(accept, "application/json") && !strings.Contains(accept, "text/html")
}

// oauth2Redirect redirects the browser or tells to the client that
// performs the hosted steps itself where the browser has to go.
func oauth2Redirect(e *core.RequestEvent, location string) error {
	if oauth2WantsJSON(e) {
		e.Response.Header().Set("Cache-Control", "no-store")

		return e.JSON(http.StatusOK, map[string]any{"step": "redirect", "url": location})
	}

	return e.Redirect(oauth2RedirectStatus(e), location)
}

// oauth2CustomPagePath returns the path and query of a page in the PagesURL app
// or empty string if the builtin page has to be used (e.g. the logout confirmation).
func oauth2CustomPagePath(e *core.RequestEvent, name string, page any) string {
	var path string
	var pageErr *pages.Error

	query := url.Values{}

	switch p := page.(type) {
	case pages.LoginPage:
		path, pageErr = "/login", p.Error
		query.Set("auth_state", p.AuthState)
	case pages.OTPPage:
		path, pageErr = "/login/otp", p.Error
		query.Set("auth_state", p.AuthState)
	case pages.MFAPage:
		path, pageErr = "/login/mfa", p.Error
		query.Set("auth_state", p.AuthState)
	case pages.SignupPage:
		path, pageErr = "/signup", p.Error
		query.Set("auth_state", p.AuthState)
	case pages.ConsentPage:
		path = "/consent"
		query.Set("auth_state", p.AuthState)
	case pages.PasswordResetPage:
		path, pageErr = "/password-reset", p.Error
		if name == "oauth2/verify_email_request" {
			path = "/verify-email/request"
		}
		if p.AuthState != "" {
			query.Set("auth_state", p.AuthState)
		}
	case pages.TokenFormPage:
		switch name {
		case "oauth2/verify_email":
			path = "/verify-email"
		case "oauth2/password_reset_confirm":
			path = "/password-reset/confirm"
		case "oauth2/email_change_confirm":
			path = "/email-change/confirm"
		}
		pageErr = p.Error
		query.Set("token", p.Token)
	case pages.MessagePage:
		if p.Action != "" {
			return ""
		}
		path = "/message"
		query.Set("code", p.Code)
	}

	if path == "" {
		e.App.Logger().Warn("Missing custom hosted page path", "name", name)
		return ""
	}

	if pageErr != nil {
		query.Set("error", pageErr.Code)
	}

	return path + "?" + query.Encode()
}

// oauth2RenderErrorPage renders the hosted error page.
func oauth2RenderErrorPage(e *core.RequestEvent, collection *core.Collection, status int, oerr *oauth2Error) error {
	code := oerr.reason
	if code == "" {
		code = oerr.Code
	}

	return oauth2RenderPage(e, collection, status, "oauth2/message", pages.MessagePage{
		Code:      code,
		Heading:   "Something went wrong",
		Message:   oerr.Description,
		ErrorCode: oerr.Code,
	})
}

// oauth2RenderMessagePage renders a hosted info page.
func oauth2RenderMessagePage(e *core.RequestEvent, collection *core.Collection, status int, code string, heading string, message string) error {
	return oauth2RenderPage(e, collection, status, "oauth2/message", pages.MessagePage{
		Code:    code,
		Heading: heading,
		Message: message,
	})
}

func oauth2RenderInvalidFormPage(e *core.RequestEvent, collection *core.Collection, err error) error {
	e.App.Logger().Debug("Invalid OAuth2 hosted page submission", "error", err)

	return oauth2RenderErrorPage(e, collection, http.StatusBadRequest, newOAuth2Error(
		http.StatusBadRequest,
		oauth2ErrInvalidRequest,
		"Invalid or expired form submission. Please go back to the application and try again.",
	).withReason("invalid_form"))
}

// oauth2PageForm returns the common hidden fields of the flow forms.
func oauth2PageForm(e *core.RequestEvent, flow *oauth2Flow) pages.Form {
	return pages.Form{
		AuthState: flow.handle,
		CSRF:      oauth2CSRFToken(e, flow.collection),
	}
}

func oauth2PageClient(client *core.OAuth2Client) pages.Client {
	return pages.Client{Name: client.Name(), Logo: client.Logo()}
}

func oauth2UserLabel(record *core.Record) string {
	if record == nil {
		return ""
	}

	if email := record.Email(); email != "" {
		return email
	}

	return record.Id
}

func oauth2IdentityLabel(collection *core.Collection) string {
	fields := collection.PasswordAuth.IdentityFields
	if len(fields) == 0 {
		return "Email"
	}

	labels := make([]string, len(fields))
	for i, f := range fields {
		labels[i] = f
		if i == 0 && len(f) > 0 {
			labels[i] = strings.ToUpper(f[:1]) + f[1:]
		}
	}

	return strings.Join(labels, " or ")
}
