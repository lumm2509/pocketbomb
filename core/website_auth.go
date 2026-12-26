package core

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

const (
	// OAuth2WebsiteClientIdPrefix is the prefix of the public client_id of the built-in first-party
	// OAuth2 clients of the website (one for each auth collection, created with the first sign in).
	//
	// They are public PKCE clients and their only allowed redirect URI is [WebsiteLoginCallbackPath].
	OAuth2WebsiteClientIdPrefix = "pb_website_"

	// WebsiteLoginPath starts the sign in of a visitor.
	WebsiteLoginPath = "/api/website/auth/login"

	// WebsiteLoginCallbackPath receives the visitors after the sign in.
	WebsiteLoginCallbackPath = "/api/website/auth/callback"
)

// ErrWebsiteAuth is returned when the visitors can't sign in because of the app configuration.
var ErrWebsiteAuth = errors.New("the website sign in isn't available")

// IsWebsite reports whether the client is a built-in one of the website.
func (m *OAuth2Client) IsWebsite() bool {
	return strings.HasPrefix(m.ClientId(), OAuth2WebsiteClientIdPrefix)
}

// AuthCollection returns the auth collection of the website visitors: the default one
// of the OAuth2 server settings or, if not set, the only one of the app.
func (w *Website) AuthCollection() (*Collection, error) {
	var collection *Collection

	if name := w.app.Settings().OAuth2Server.DefaultCollection; name != "" {
		var err error
		if collection, err = w.app.FindCachedCollectionByNameOrId(name); err != nil {
			return nil, err
		}
	} else {
		collections, err := w.app.FindAllCollections(CollectionTypeAuth)
		if err != nil {
			return nil, err
		}
		for _, c := range collections {
			if c.System {
				continue
			}
			if collection != nil {
				return nil, fmt.Errorf("%w: select the default auth collection in the OAuth2 server settings", ErrWebsiteAuth)
			}
			collection = c
		}
	}

	// the staff must never have a session in the public website
	if collection == nil || !collection.IsAuth() || collection.System {
		return nil, fmt.Errorf("%w: missing auth collection", ErrWebsiteAuth)
	}
	if collection.ExternalIssuer.Enabled {
		return nil, fmt.Errorf("%w: the auth collection has an external issuer", ErrWebsiteAuth)
	}

	return collection, nil
}

// Client returns the built-in OAuth2 client of the auth collection (it is created if it doesn't exist).
func (w *Website) Client(collection *Collection) (*OAuth2Client, error) {
	clientId := OAuth2WebsiteClientIdPrefix + collection.Id

	client, err := w.app.FindOAuth2ClientByClientId(clientId)
	if err != nil {
		client = NewOAuth2Client(w.app)
		client.SetClientId(clientId)
		client.SetName(w.app.Settings().Meta.AppName)
		if client.Name() == "" {
			client.SetName("Website")
		}
		client.SetType(OAuth2ClientTypePublic)
		client.SetFirstParty(true)
		client.SetCollectionRef(collection.Id)
		client.SetScopes([]string{OAuth2ScopeOpenId, OAuth2ScopeEmail, OAuth2ScopeProfile})

		if saveErr := w.app.Save(client); saveErr != nil {
			// it could be created by a concurrent request
			if client, err = w.app.FindOAuth2ClientByClientId(clientId); err != nil {
				return nil, saveErr
			}
		}
	}
	if !client.IsUsable() {
		return nil, fmt.Errorf("%w: its OAuth2 client is disabled", ErrWebsiteAuth)
	}

	return client, nil
}

// user returns the public fields of the signed in visitor (nil for the guests).
func (r *websiteRender) user() (map[string]any, error) {
	if r.visit.Info.Auth == nil {
		return nil, nil
	}

	// the flags and hooks must not affect the record of the request
	record := r.visit.Info.Auth.Fresh()
	if err := r.enrich([]*Record{record}); err != nil {
		return nil, err
	}

	return theme.Normalize(record.PublicExport())
}

// GuestId returns an anonymous id of a guest that changes every day,
// aka. the visitors aren't followed and it doesn't need a cookie.
func (w *Website) GuestId(ip string, userAgent string) (string, error) {
	key, err := w.formKey()
	if err != nil {
		return "", err
	}
	return "guest_" + formSignature(key, "guest:"+time.Now().UTC().Format(time.DateOnly)+"|"+ip+"|"+userAgent)[:22], nil
}
