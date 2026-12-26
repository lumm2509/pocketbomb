package apis

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websiteFormHandlers perform the actions of the built-in types of forms. The ones
// registered by the app have their own, see [core.Website.RegisterForm].
var websiteFormHandlers = map[string]func(e *core.WebsiteFormEvent) error{
	core.WebsiteFormCreate: websiteRecordCreate,
	core.WebsiteFormUpdate: websiteRecordUpdate,
	core.WebsiteFormDelete: websiteRecordDelete,
	core.WebsiteFormLogout: websiteLogoutForm,
	core.WebsiteFormChat:   websiteChat,
}

func findWebsiteFormHandler(app core.App, name string) func(e *core.WebsiteFormEvent) error {
	if form := app.Website().FindForm(name); form != nil {
		return form.Submit
	}
	return websiteFormHandlers[name]
}

// websiteForm handles the submitted {% form %} of a page.
//
// After a success the visitor is redirected, otherwise the same page is rendered again with the errors.
func websiteForm(e *core.RequestEvent) error {
	event, err := newWebsiteFormEvent(e)
	if err != nil {
		return err
	}
	handler := findWebsiteFormHandler(e.App, event.Form.Type)
	if handler == nil {
		return e.BadRequestError("The form isn't available.", nil)
	}
	sections, err := websiteSectionsParam(e) // before any change
	if err != nil {
		return err
	}

	setOAuth2NoStoreHeaders(e)

	loadWebsiteAuth(e)

	if err := handler(event); err != nil {
		return websiteFormError(event, err, sections)
	}
	event.State.Success = true

	redirect := ""
	if event.Form.ReturnTo != "" {
		redirect = websiteReturnPath(strings.ReplaceAll(event.Form.ReturnTo, "{id}", url.PathEscape(event.RecordId)))
	}

	if sections != nil {
		return sendWebsiteFormResult(event, http.StatusOK, redirect, sections)
	}
	if event.SkipRedirect {
		return renderWebsitePage(e, http.StatusOK, event.State)
	}
	if redirect == "" {
		redirect = websiteReturnPath(websiteFormPostedURL(e, event.Form))
	}

	return e.Redirect(http.StatusSeeOther, redirect)
}

// newWebsiteFormEvent reads and authenticates the submitted form.
func newWebsiteFormEvent(e *core.RequestEvent) (*core.WebsiteFormEvent, error) {
	info, err := e.RequestInfo()
	if err != nil {
		return nil, firstApiError(err, e.BadRequestError("Failed to read the submitted data.", err))
	}
	token, _ := info.Body[theme.FormField].(string)
	if token == "" {
		return nil, e.NotFoundError("", nil)
	}
	form, err := e.App.Website().ParseForm(token)
	if err != nil {
		return nil, e.BadRequestError("Invalid form. Please reload the page and try again.", err)
	}
	if !isWebsiteSameOrigin(e) {
		return nil, e.ForbiddenError("Cross-site form submissions aren't allowed.", nil)
	}

	return &core.WebsiteFormEvent{RequestEvent: e, Form: form, Body: info.Body, State: &theme.FormState{Id: form.Id}}, nil
}

// websiteFormPostedURL returns the url of the current page with the success of the form.
func websiteFormPostedURL(e *core.RequestEvent, form *theme.Form) string {
	query := e.Request.URL.Query()
	query.Set(theme.FormPostedParam, form.Id)
	return (&url.URL{Path: e.Request.URL.Path, RawQuery: query.Encode()}).String()
}

// websiteFormError renders the page of the form with the submitted values and the errors.
func websiteFormError(e *core.WebsiteFormEvent, err error, sections *websiteSections) error {
	apiErr := firstApiError(err, e.InternalServerError("Something went wrong. Please try again.", err))
	if apiErr.Status >= 500 {
		e.App.Logger().Error("Failed to submit a website form", "error", err, "form", e.Form.Id, "type", e.Form.Type, "collection", e.Form.Collection)
	}

	state := e.State
	state.Success, state.Message, state.Errors = false, apiErr.Message, websiteFieldErrors(apiErr.Data)

	if state.Values == nil {
		state.Values = map[string]any{}
	}
	for name, value := range e.Body {
		_, isSet := state.Values[name]
		_, isHidden := state.Hidden[name]
		if !isSet && !isHidden && name != theme.FormField && !strings.Contains(strings.ToLower(name), "password") {
			state.Values[name] = value
		}
	}

	if sections != nil {
		return sendWebsiteFormResult(e, apiErr.Status, "", sections)
	}

	return renderWebsitePage(e.RequestEvent, apiErr.Status, state)
}

// websiteFieldErrors returns the message of each field of an api error.
func websiteFieldErrors(data map[string]any) map[string]string {
	result := make(map[string]string, len(data))
	for name, item := range data {
		field := struct {
			Message string `json:"message"`
		}{}
		if err := decodeWebsiteResult(item, &field); err == nil && field.Message != "" {
			result[name] = field.Message
		} else {
			result[name] = fmt.Sprint(item)
		}
	}
	return result
}

func decodeWebsiteResult(value any, target any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, target)
}

// isWebsiteSameOrigin reports whether the form was submitted from a page of the website. All browsers
// send at least one of the headers, therefore the forms (and the cached pages) don't need a CSRF token.
func isWebsiteSameOrigin(e *core.RequestEvent) bool {
	if site := e.Request.Header.Get("Sec-Fetch-Site"); site != "" {
		return site == "same-origin"
	}

	u, err := url.Parse(e.Request.Header.Get("Origin"))
	if err != nil || u.Host == "" {
		return false
	}
	if strings.EqualFold(u.Host, e.Request.Host) {
		return true
	}
	app, err := url.Parse(e.App.Settings().Meta.AppURL)

	return err == nil && strings.EqualFold(u.Host, app.Host) && strings.EqualFold(u.Scheme, app.Scheme)
}
