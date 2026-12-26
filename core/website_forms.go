package core

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

// Built-in types of the {% form %} tag.
const (
	WebsiteFormCreate = "create"
	WebsiteFormUpdate = "update"
	WebsiteFormDelete = "delete"
	WebsiteFormLogout = "logout"
	WebsiteFormChat   = "chat"
)

// WebsiteFormOptionProfile is the option of the "chat" forms with the name of the LLM profile.
const WebsiteFormOptionProfile = "profile"

// websiteFormTypes are the built-in types. They are submitted by the API actions, see the apis package.
var websiteFormTypes = []theme.FormType{
	{Name: WebsiteFormCreate, Description: "Creates a record of the collection."},
	{Name: WebsiteFormUpdate, Description: "Updates the record."},
	{Name: WebsiteFormDelete, Description: "Deletes the record."},
	{Name: WebsiteFormLogout, Description: "Signs out the visitor."},
	{Name: WebsiteFormChat, Description: "Sends a message to a LLM profile.", Options: []theme.TagOption{
		{Name: WebsiteFormOptionProfile, Description: "Name of the LLM profile.", Required: true},
	}},
}

// WebsiteForm is a type of {% form %} registered by the app, see [Website.RegisterForm].
type WebsiteForm struct {
	theme.FormType

	// Submit performs the action of the form. The visitor sees the error, that should be an api one.
	Submit func(e *WebsiteFormEvent) error
}

// WebsiteFormEvent is a submitted {% form %}.
type WebsiteFormEvent struct {
	*RequestEvent

	// Form is the definition of the form, that can't be changed by the visitor.
	Form *theme.Form

	// Body are the submitted values.
	Body map[string]any

	// State is the "form" variable of the page that is rendered after the submit.
	//
	// Its errors are always the ones of the error returned by the form.
	State *theme.FormState

	// RecordId is the id of the changed record (if any), used by the "return_to" of the form.
	RecordId string

	// SkipRedirect renders the page instead of redirecting to it, because the State isn't stored.
	SkipRedirect bool
}

var websiteFormNameRegex = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)

// RegisterForm adds a type of {% form %} to the themes. It should be called before serving the app.
//
// Example:
//
//	app.Website().RegisterForm(&core.WebsiteForm{
//		FormType: theme.FormType{Name: "newsletter", Description: "Subscribes an email."}, // {% form 'newsletter' %}
//		Submit: func(e *core.WebsiteFormEvent) error {
//			return subscribe(cast.ToString(e.Body["email"]))
//		},
//	})
func (w *Website) RegisterForm(form *WebsiteForm) error {
	if form == nil || form.Submit == nil || !websiteFormNameRegex.MatchString(form.Name) {
		return errors.New("invalid form type")
	}

	w.extensionsMu.Lock()
	if slices.ContainsFunc(w.formTypes(), func(t theme.FormType) bool { return t.Name == form.Name }) {
		w.extensionsMu.Unlock()
		return fmt.Errorf("the form type %q is already registered", form.Name)
	}
	w.forms = append(w.forms, form)
	w.extensionsMu.Unlock()

	w.resetLive() // the published theme could use it

	return nil
}

// FindForm returns a type of form registered by the app (nil for the built-in ones).
func (w *Website) FindForm(name string) *WebsiteForm {
	w.extensionsMu.RLock()
	defer w.extensionsMu.RUnlock()

	for _, form := range w.forms {
		if form.Name == name {
			return form
		}
	}
	return nil
}

// formTypes must be called with the lock of the extensions.
func (w *Website) formTypes() []theme.FormType {
	result := slices.Clone(websiteFormTypes)
	for _, form := range w.forms {
		result = append(result, form.FormType)
	}
	return result
}

// -------------------------------------------------------------------

// signForm returns a value with the form definition that can't be changed by the visitors, aka. only
// the forms of the theme can be submitted (the API rules are always checked too).
func (w *Website) signForm(form theme.Form) string {
	key, err := w.formKey()
	if err != nil {
		return ""
	}
	raw, err := json.Marshal(form)
	if err != nil {
		return ""
	}
	payload := base64.RawURLEncoding.EncodeToString(raw)

	return payload + "." + formSignature(key, payload)
}

// ParseForm returns the definition of a submitted form from the value of its [theme.FormField] input.
func (w *Website) ParseForm(token string) (*theme.Form, error) {
	invalidErr := errors.New("invalid website form")

	payload, signature, ok := strings.Cut(token, ".")
	if !ok {
		return nil, invalidErr
	}
	key, err := w.formKey()
	if err != nil {
		return nil, err
	}
	if !hmac.Equal([]byte(signature), []byte(formSignature(key, payload))) {
		return nil, invalidErr
	}
	raw, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return nil, invalidErr
	}
	form := &theme.Form{}
	if err := json.Unmarshal(raw, form); err != nil {
		return nil, invalidErr
	}

	return form, nil
}

func formSignature(key string, payload string) string {
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte("pb_website_form:" + payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// formKey is a secret that is unique for each app and doesn't change after a restart.
func (w *Website) formKey() (string, error) {
	superusers, err := w.app.FindCachedCollectionByNameOrId(CollectionNameSuperusers)
	if err != nil {
		return "", err
	}
	if superusers.AuthToken.Secret == "" {
		return "", ErrMissingSigningKey
	}
	return superusers.AuthToken.Secret, nil
}
