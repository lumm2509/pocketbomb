// Package issuer verifies the tokens issued by an external OpenID Connect compatible issuer
// (e.g. a gateway in front of a hosted auth vendor).
//
// Only the RS256 and ES256 signed JWTs are supported. The issuer public keys are resolved
// from its discovery document (or from an explicit JWKS url) and cached in memory.
package issuer

import (
	"context"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/lumm2509/pocketbomb/tools/safehttp"
	"github.com/lumm2509/pocketbomb/tools/security"
)

const (
	// MaxTokenLifetime is the max allowed lifetime (exp - iat) of the issuer tokens.
	//
	// It also bounds for how long a revocation must be remembered.
	MaxTokenLifetime = 24 * time.Hour

	// Leeway is the allowed clock skew between the issuer and the current server.
	Leeway = 30 * time.Second

	// maxLogoutTokenAge is the max allowed age of the logout tokens.
	maxLogoutTokenAge = 10 * time.Minute

	// keysTTL specifies how long the fetched keys are used without checking for changes.
	keysTTL = 10 * time.Minute

	// keysStaleTTL specifies how long the last fetched keys could be used while the issuer is down.
	keysStaleTTL = 24 * time.Hour

	// keysMinRefreshInterval is the min interval between 2 fetches of the same issuer keys
	// (e.g. so that tokens with random "kid" can't be used to flood the issuer).
	keysMinRefreshInterval = 10 * time.Second

	fetchTimeout    = 5 * time.Second
	maxDocumentSize = 256 << 10
	maxClaimLength  = 512

	logoutEvent    = "http://schemas.openid.net/event/backchannel-logout"
	logoutTokenTyp = "logout+jwt"
)

// Config defines the trusted issuer.
type Config struct {
	// Issuer is the exact expected "iss" claim (and the base url of the discovery document).
	Issuer string

	// Audience is the expected "aud" claim.
	Audience string

	// JWKSURL is an optional JWKS url (resolved from the discovery document if empty).
	JWKSURL string
}

// Claims defines the supported claims of a verified token.
type Claims struct {
	Issuer    string
	Subject   string
	SessionId string

	Email             string
	EmailVerified     bool
	Name              string
	PreferredUsername string
	Picture           string

	IssuedAt  time.Time
	ExpiresAt time.Time
}

// LogoutClaims defines the claims of a verified back-channel logout token.
//
// At least one of SessionId and Subject is always set.
type LogoutClaims struct {
	Issuer    string
	Subject   string
	SessionId string
	IssuedAt  time.Time
}

// Peek returns the NOT verified issuer and audiences of the provided token.
//
// It is intended only for resolving the config with which the token must be verified.
func Peek(token string) (iss string, audiences []string, err error) {
	claims := jwt.MapClaims{}
	if _, _, err := jwt.NewParser().ParseUnverified(token, claims); err != nil {
		return "", nil, err
	}

	iss, err = claims.GetIssuer()
	if err != nil {
		return "", nil, err
	}

	aud, err := claims.GetAudience()
	if err != nil {
		return "", nil, err
	}

	return iss, aud, nil
}

// Verifier verifies the tokens of the external issuers and caches their public keys.
//
// It is safe for concurrent use.
type Verifier struct {
	client *safehttp.Client

	mu   sync.Mutex
	sets map[Config]*keys
}

// NewVerifier creates a new Verifier.
func NewVerifier() *Verifier {
	return &Verifier{
		client: safehttp.NewClient(safehttp.Options{Timeout: fetchTimeout}),
		sets:   map[Config]*keys{},
	}
}

// AllowPrivateTargets toggles the requests to private addresses and to plain http urls.
func (v *Verifier) AllowPrivateTargets(allow bool) {
	v.client.SetOptions(safehttp.Options{Timeout: fetchTimeout, AllowPrivateTargets: allow})
}

// VerifyToken verifies the provided access (or id) token and returns its claims.
func (v *Verifier) VerifyToken(ctx context.Context, config Config, token string) (*Claims, error) {
	parsed, claims, err := v.verify(ctx, config, token, jwt.WithExpirationRequired())
	if err != nil {
		return nil, err
	}

	// a logout token must never be accepted as an access token
	if typ, _ := parsed.Header["typ"].(string); strings.EqualFold(typ, logoutTokenTyp) || claims["events"] != nil {
		return nil, errors.New("the token is not an access token")
	}

	result := &Claims{Issuer: config.Issuer}

	if result.IssuedAt, err = issuedAt(claims); err != nil {
		return nil, err
	}

	exp, err := claims.GetExpirationTime()
	if err != nil {
		return nil, err
	}
	result.ExpiresAt = exp.Time

	if result.ExpiresAt.Sub(result.IssuedAt) > MaxTokenLifetime {
		return nil, fmt.Errorf("the token lifetime exceeds the max allowed %s", MaxTokenLifetime)
	}

	if result.Subject, err = stringClaim(claims, "sub"); err != nil {
		return nil, err
	}
	if result.Subject == "" {
		return nil, errors.New("missing sub claim")
	}

	if result.SessionId, err = stringClaim(claims, "sid"); err != nil {
		return nil, err
	}

	// optional profile claims
	result.Email, _ = claims["email"].(string)
	result.EmailVerified, _ = claims["email_verified"].(bool)
	result.Name, _ = claims["name"].(string)
	result.PreferredUsername, _ = claims["preferred_username"].(string)
	result.Picture, _ = claims["picture"].(string)

	return result, nil
}

// VerifyLogoutToken verifies the provided OpenID Connect Back-Channel Logout 1.0 token (section 2.6).
func (v *Verifier) VerifyLogoutToken(ctx context.Context, config Config, token string) (*LogoutClaims, error) {
	_, claims, err := v.verify(ctx, config, token)
	if err != nil {
		return nil, err
	}

	events, _ := claims["events"].(map[string]any)
	if _, ok := events[logoutEvent].(map[string]any); !ok {
		return nil, errors.New("missing back-channel logout event")
	}

	if claims["nonce"] != nil {
		return nil, errors.New("the logout tokens must not have a nonce")
	}

	result := &LogoutClaims{Issuer: config.Issuer}

	if result.IssuedAt, err = issuedAt(claims); err != nil {
		return nil, err
	}
	if time.Since(result.IssuedAt) > maxLogoutTokenAge {
		return nil, errors.New("the logout token is too old")
	}

	if result.Subject, err = stringClaim(claims, "sub"); err != nil {
		return nil, err
	}
	if result.SessionId, err = stringClaim(claims, "sid"); err != nil {
		return nil, err
	}
	if result.Subject == "" && result.SessionId == "" {
		return nil, errors.New("missing sub or sid claim")
	}

	return result, nil
}

func issuedAt(claims jwt.MapClaims) (time.Time, error) {
	iat, err := claims.GetIssuedAt()
	if err != nil {
		return time.Time{}, err
	}
	if iat == nil {
		return time.Time{}, errors.New("missing iat claim")
	}

	return iat.Time, nil
}

func stringClaim(claims jwt.MapClaims, name string) (string, error) {
	raw, ok := claims[name]
	if !ok || raw == nil {
		return "", nil
	}

	value, ok := raw.(string)
	if !ok || len(value) > maxClaimLength {
		return "", fmt.Errorf("invalid %s claim", name)
	}

	return value, nil
}

func (v *Verifier) verify(ctx context.Context, config Config, token string, opts ...jwt.ParserOption) (*jwt.Token, jwt.MapClaims, error) {
	if config.Issuer == "" || config.Audience == "" {
		return nil, nil, errors.New("missing issuer or audience")
	}

	parser := jwt.NewParser(append([]jwt.ParserOption{
		jwt.WithValidMethods([]string{security.JWTAlgRS256, security.JWTAlgES256}),
		jwt.WithIssuer(config.Issuer),
		jwt.WithAudience(config.Audience),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(Leeway),
	}, opts...)...)

	var usedKey *security.JWK

	keyFunc := func(t *jwt.Token) (any, error) {
		// no critical extensions are supported (RFC 7515 section 4.1.11)
		if _, ok := t.Header["crit"]; ok {
			return nil, errors.New("unsupported crit header")
		}

		kid, _ := t.Header["kid"].(string)
		if kid == "" {
			return nil, errors.New("missing kid header")
		}

		key, err := v.findKey(ctx, config, kid)
		if err != nil {
			return nil, err
		}

		if key.Alg != t.Method.Alg() {
			return nil, fmt.Errorf("token alg %q doesn't match with the key alg %q", t.Method.Alg(), key.Alg)
		}

		usedKey = key

		return key.PublicKey()
	}

	claims := jwt.MapClaims{}
	parsed, err := parser.ParseWithClaims(token, claims, keyFunc)

	// the issuer could have replaced the key without changing its kid
	// (e.g. a gateway that generates its key on start)
	if errors.Is(err, jwt.ErrTokenSignatureInvalid) && v.replaceKey(ctx, config, usedKey) {
		claims = jwt.MapClaims{}
		parsed, err = parser.ParseWithClaims(token, claims, keyFunc)
	}

	if err != nil {
		return nil, nil, err
	}

	return parsed, claims, nil
}

// -------------------------------------------------------------------

// keys is the cached key set of a single issuer.
type keys struct {
	fetchMu sync.Mutex // held while fetching

	mu        sync.RWMutex
	set       *security.JWKSet
	fetchedAt time.Time // last successful fetch
	triedAt   time.Time // last fetch attempt
	lastErr   error
}

func (k *keys) find(kid string) (key *security.JWK, age time.Duration) {
	k.mu.RLock()
	defer k.mu.RUnlock()

	if k.set == nil {
		return nil, 0
	}

	return k.set.Find(kid), time.Since(k.fetchedAt)
}

func (v *Verifier) cachedKeys(config Config) *keys {
	// the keys don't depend on the audience
	config.Audience = ""

	v.mu.Lock()
	defer v.mu.Unlock()

	cached := v.sets[config]
	if cached == nil {
		cached = &keys{}
		v.sets[config] = cached
	}

	return cached
}

// replaceKey refetches the issuer keys (if allowed by the refresh interval)
// and reports whether the provided key was replaced by another one with the same kid.
func (v *Verifier) replaceKey(ctx context.Context, config Config, old *security.JWK) bool {
	if old == nil {
		return false
	}

	cached := v.cachedKeys(config)

	isReplaced := func() bool {
		key, _ := cached.find(old.Kid)
		return key != nil && *key != *old
	}

	// note: a fetch error is not important because the old key is already known to not match
	_ = v.refresh(ctx, config, cached, isReplaced)

	return isReplaced()
}

func (v *Verifier) findKey(ctx context.Context, config Config, kid string) (*security.JWK, error) {
	cached := v.cachedKeys(config)

	key, age := cached.find(kid)
	if key != nil && age < keysTTL {
		return key, nil
	}

	fetchErr := v.refresh(ctx, config, cached, func() bool {
		key, age := cached.find(kid)
		return key != nil && age < keysTTL
	})

	key, age = cached.find(kid)
	if key != nil && age < keysStaleTTL {
		return key, nil
	}

	if fetchErr != nil {
		return nil, fmt.Errorf("failed to fetch the issuer keys: %w", fetchErr)
	}

	return nil, fmt.Errorf("unknown kid %q", kid)
}

// refresh refetches the issuer keys at most once per [keysMinRefreshInterval].
//
// isFresh reports whether the keys were already refreshed by another goroutine.
func (v *Verifier) refresh(ctx context.Context, config Config, cached *keys, isFresh func() bool) error {
	cached.fetchMu.Lock()
	defer cached.fetchMu.Unlock()

	// refreshed while waiting for the lock
	if isFresh() {
		return nil
	}

	cached.mu.RLock()
	triedAt, lastErr := cached.triedAt, cached.lastErr
	cached.mu.RUnlock()

	if time.Since(triedAt) < keysMinRefreshInterval {
		return lastErr
	}

	// note: detached from the request so that a canceled request can't
	// fail the fetch for the others that wait for it
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*fetchTimeout)
	defer cancel()

	set, err := v.fetchKeys(ctx, config)

	cached.mu.Lock()
	defer cached.mu.Unlock()

	cached.triedAt = time.Now()
	cached.lastErr = err
	if err == nil {
		cached.set = set
		cached.fetchedAt = cached.triedAt
	}

	return err
}

func (v *Verifier) fetchKeys(ctx context.Context, config Config) (*security.JWKSet, error) {
	jwksURL := config.JWKSURL

	if jwksURL == "" {
		document := struct {
			Issuer  string `json:"issuer"`
			JWKSURI string `json:"jwks_uri"`
		}{}

		// OpenID Connect Discovery 1.0 section 4
		err := v.fetchJSON(ctx, strings.TrimSuffix(config.Issuer, "/")+"/.well-known/openid-configuration", &document)
		if err != nil {
			return nil, err
		}
		if document.Issuer != config.Issuer {
			return nil, fmt.Errorf("the discovery document issuer %q doesn't match with %q", document.Issuer, config.Issuer)
		}
		if document.JWKSURI == "" {
			return nil, errors.New("missing jwks_uri in the discovery document")
		}
		jwksURL = document.JWKSURI
	}

	raw := struct {
		Keys []jsontext.Value `json:"keys"`
	}{}
	if err := v.fetchJSON(ctx, jwksURL, &raw); err != nil {
		return nil, err
	}

	set := &security.JWKSet{}
	for _, rawKey := range raw.Keys {
		// the unsupported keys are ignored
		if key := parseKey(rawKey); key != nil {
			set.Keys = append(set.Keys, key)
		}
	}
	if len(set.Keys) == 0 {
		return nil, errors.New("the issuer has no RS256 or ES256 signature keys")
	}

	return set, nil
}

func parseKey(raw jsontext.Value) *security.JWK {
	key := &security.JWK{}
	if err := json.Unmarshal(raw, key); err != nil {
		return nil
	}

	if key.Kid == "" || (key.Use != "" && key.Use != "sig") {
		return nil
	}

	expectedAlg := map[string]string{"RSA": security.JWTAlgRS256, "EC": security.JWTAlgES256}[key.Kty]
	if key.Alg == "" {
		key.Alg = expectedAlg // the "alg" is optional (RFC 7517 section 4.4)
	}
	if expectedAlg == "" || key.Alg != expectedAlg {
		return nil
	}

	public, err := key.PublicKey()
	if err != nil || security.CheckPublicKeyAlg(public, key.Alg) != nil {
		return nil
	}

	return key
}

func (v *Verifier) fetchJSON(ctx context.Context, rawURL string, dst any) error {
	if err := CheckURL(rawURL, v.client.Options().AllowPrivateTargets); err != nil {
		return err
	}

	res, err := v.client.Fetch(ctx, rawURL, safehttp.FetchOptions{
		MaxBodySize:  maxDocumentSize,
		MaxRedirects: 3,
		Accept:       "application/json",
	})
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("unexpected response status %d from %s", res.StatusCode, rawURL)
	}

	if err := json.Unmarshal(res.Body, dst); err != nil {
		return fmt.Errorf("invalid JSON response from %s: %w", rawURL, err)
	}

	return nil
}

// CheckURL checks whether the provided issuer or JWKS url is an absolute https url
// (or http if allowHTTP is set) without credentials and fragment.
func CheckURL(rawURL string, allowHTTP bool) error {
	schemes := []string{"https"}
	if allowHTTP {
		schemes = append(schemes, "http")
	}

	u, err := url.Parse(rawURL)
	if err != nil || !slices.Contains(schemes, u.Scheme) || u.Host == "" || u.User != nil || u.Fragment != "" {
		return fmt.Errorf("invalid url %q - must be an absolute %s url without credentials and fragment", rawURL, strings.Join(schemes, " or "))
	}

	return nil
}
