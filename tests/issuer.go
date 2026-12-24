package tests

import (
	"encoding/json/v2"
	"maps"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/security"
)

// IssuerAudience is the default audience of the [Issuer] tokens.
const IssuerAudience = "test_audience"

// Issuer is a fake external OpenID Connect issuer (see [core.ExternalIssuerConfig]).
type Issuer struct {
	*httptest.Server

	// Down makes all issuer endpoints to respond with an error.
	Down atomic.Bool

	// KeysRequests is the total number of the JWKS requests.
	KeysRequests atomic.Int32

	signer atomic.Pointer[security.JWTSigner]
}

// NewIssuer starts a new fake issuer that is closed at the end of the test.
func NewIssuer(t testing.TB) *Issuer {
	t.Helper()

	i := &Issuer{}
	i.RotateKey(t, "key1")

	i.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if i.Down.Load() {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}

		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			json.MarshalWrite(w, map[string]any{"issuer": i.URL, "jwks_uri": i.URL + "/jwks.json"})
		case "/jwks.json":
			i.KeysRequests.Add(1)
			signer := i.signer.Load()
			key, err := security.NewJWK(signer.Kid, signer.Alg, signer.Key.Public())
			if err != nil {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			raw := map[string]any{"kty": key.Kty, "kid": key.Kid, "crv": key.Crv, "x": key.X, "y": key.Y} // no optional alg
			unsupported := map[string]any{"kty": "OKP", "kid": "other", "crv": "Ed25519", "x": "invalid"}
			json.MarshalWrite(w, map[string]any{"keys": []any{unsupported, raw}})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(i.Close)

	return i
}

// RotateKey replaces the issuer signing key.
func (i *Issuer) RotateKey(t testing.TB, kid string) {
	t.Helper()

	raw, err := security.GeneratePrivateKeyPEM(security.JWTAlgES256)
	if err != nil {
		t.Fatal(err)
	}
	key, err := security.ParsePrivateKeyPEM(raw)
	if err != nil {
		t.Fatal(err)
	}

	i.signer.Store(&security.JWTSigner{Kid: kid, Alg: security.JWTAlgES256, Key: key})
}

// Token issues a new token. The provided claims are merged with the
// default ones (use nil value to remove a default claim).
func (i *Issuer) Token(t testing.TB, claims map[string]any) string {
	t.Helper()

	payload := jwt.MapClaims{
		"iss": i.URL,
		"aud": IssuerAudience,
		"iat": time.Now().Unix(),
		"exp": time.Now().Add(5 * time.Minute).Unix(),
	}
	maps.Copy(payload, claims)

	method := jwt.NewWithClaims(jwt.SigningMethodES256, payload)
	for k, v := range payload {
		if v == nil {
			delete(payload, k)
		}
	}

	signer := i.signer.Load()
	method.Header["kid"] = signer.Kid

	token, err := method.SignedString(signer.Key)
	if err != nil {
		t.Fatal(err)
	}

	return token
}

// LogoutToken issues a new back-channel logout token.
func (i *Issuer) LogoutToken(t testing.TB, claims map[string]any) string {
	t.Helper()

	payload := map[string]any{
		"events": map[string]any{"http://schemas.openid.net/event/backchannel-logout": map[string]any{}},
	}
	maps.Copy(payload, claims)

	return i.Token(t, payload)
}

// Use configures the auth collection to authenticate with the tokens of the issuer.
func (i *Issuer) Use(t testing.TB, app core.App, collectionName string, optChange ...func(c *core.Collection)) *core.Collection {
	t.Helper()

	app.Settings().Webhooks.AllowPrivateTargets = true

	collection, err := app.FindCollectionByNameOrId(collectionName)
	if err != nil {
		t.Fatal(err)
	}

	collection.ExternalIssuer = core.ExternalIssuerConfig{
		Enabled:       true,
		Issuer:        i.URL,
		Audience:      IssuerAudience,
		CreateRecords: true,
		LinkByEmail:   true,
	}
	for _, change := range optChange {
		change(collection)
	}

	if err := app.Save(collection); err != nil {
		t.Fatal(err)
	}

	return collection
}
