package issuer_test

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/issuer"
)

func newVerifier() *issuer.Verifier {
	v := issuer.NewVerifier()
	v.AllowPrivateTargets(true)
	return v
}

func TestVerifyToken(t *testing.T) {
	t.Parallel()

	fake := tests.NewIssuer(t)
	other := tests.NewIssuer(t)
	v := newVerifier()
	config := issuer.Config{Issuer: fake.URL, Audience: tests.IssuerAudience}
	now := time.Now()

	unsigned, err := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{
		"iss": fake.URL, "aud": tests.IssuerAudience, "sub": "u1", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
	}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatal(err)
	}

	valid := fake.Token(t, map[string]any{"sub": "u1", "sid": "s1", "email": "a@example.com", "email_verified": true})

	scenarios := []struct {
		name  string
		token string
		err   string
	}{
		{"valid", valid, ""},
		{"multiple audiences", fake.Token(t, map[string]any{"sub": "u1", "aud": []string{"x", tests.IssuerAudience}}), ""},
		{"empty", "", "malformed"},
		{"unsigned", unsigned, "signing method"},
		{"tampered", valid[:len(valid)-8] + "AAAAAAAA", "signature"},
		{"signed by another issuer", other.Token(t, map[string]any{"iss": fake.URL, "sub": "u1"}), "signature"},
		{"other iss", fake.Token(t, map[string]any{"iss": "https://example.com", "sub": "u1"}), "issuer"},
		{"other aud", fake.Token(t, map[string]any{"aud": "x", "sub": "u1"}), "audience"},
		{"missing aud", fake.Token(t, map[string]any{"aud": nil, "sub": "u1"}), "aud"},
		{"expired", fake.Token(t, map[string]any{"sub": "u1", "iat": now.Add(-time.Hour).Unix(), "exp": now.Add(-time.Minute).Unix()}), "expired"},
		{"missing exp", fake.Token(t, map[string]any{"sub": "u1", "exp": nil}), "exp"},
		{"missing iat", fake.Token(t, map[string]any{"sub": "u1", "iat": nil}), "iat"},
		{"future iat", fake.Token(t, map[string]any{"sub": "u1", "iat": now.Add(time.Minute * 2).Unix()}), "issued"},
		{"too long lifetime", fake.Token(t, map[string]any{"sub": "u1", "exp": now.Add(25 * time.Hour).Unix()}), "lifetime"},
		{"missing sub", fake.Token(t, nil), "sub"},
		{"non string sub", fake.Token(t, map[string]any{"sub": 123}), "sub"},
		{"too long sub", fake.Token(t, map[string]any{"sub": strings.Repeat("a", 513)}), "sub"},
		{"logout token", fake.LogoutToken(t, map[string]any{"sub": "u1"}), "not an access token"},
	}

	for _, s := range scenarios {
		t.Run(s.name, func(t *testing.T) {
			claims, err := v.VerifyToken(context.Background(), config, s.token)
			if s.err == "" {
				if err != nil {
					t.Fatal(err)
				}
				if claims.Subject != "u1" || claims.Issuer != fake.URL {
					t.Fatalf("Unexpected claims %+v", claims)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), s.err) {
				t.Fatalf("Expected %q error, got %v", s.err, err)
			}
		})
	}

	claims, err := v.VerifyToken(context.Background(), config, valid)
	if err != nil || claims.SessionId != "s1" || claims.Email != "a@example.com" || !claims.EmailVerified {
		t.Fatalf("Unexpected claims %+v (%v)", claims, err)
	}
}

func TestVerifyLogoutToken(t *testing.T) {
	t.Parallel()

	fake := tests.NewIssuer(t)
	v := newVerifier()
	config := issuer.Config{Issuer: fake.URL, Audience: tests.IssuerAudience}

	scenarios := []struct {
		name  string
		token string
		err   string
	}{
		{"sid", fake.LogoutToken(t, map[string]any{"sid": "s1"}), ""},
		{"sub without exp", fake.LogoutToken(t, map[string]any{"sub": "u1", "exp": nil}), ""},
		{"access token", fake.Token(t, map[string]any{"sub": "u1", "sid": "s1"}), "logout event"},
		{"nonce", fake.LogoutToken(t, map[string]any{"sid": "s1", "nonce": "a"}), "nonce"},
		{"no sub and sid", fake.LogoutToken(t, nil), "missing sub or sid"},
		{"old", fake.LogoutToken(t, map[string]any{"sid": "s1", "iat": time.Now().Add(-time.Hour).Unix()}), "too old"},
		{"other aud", fake.LogoutToken(t, map[string]any{"sid": "s1", "aud": "x"}), "audience"},
	}

	for _, s := range scenarios {
		t.Run(s.name, func(t *testing.T) {
			_, err := v.VerifyLogoutToken(context.Background(), config, s.token)
			if s.err == "" && err != nil {
				t.Fatal(err)
			}
			if s.err != "" && (err == nil || !strings.Contains(err.Error(), s.err)) {
				t.Fatalf("Expected %q error, got %v", s.err, err)
			}
		})
	}
}

func TestVerifierKeysCache(t *testing.T) {
	t.Parallel()

	fake := tests.NewIssuer(t)
	v := newVerifier()
	config := issuer.Config{Issuer: fake.URL, Audience: tests.IssuerAudience}
	token := fake.Token(t, map[string]any{"sub": "u1"})

	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			if _, err := v.VerifyToken(context.Background(), config, token); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()

	if total := fake.KeysRequests.Load(); total != 1 {
		t.Fatalf("Expected 1 keys request, got %d", total)
	}

	// the unknown keys are not refetched right after the last fetch
	fake.RotateKey(t, "key2")
	rotated := fake.Token(t, map[string]any{"sub": "u1"})
	for range 5 {
		if _, err := v.VerifyToken(context.Background(), config, rotated); err == nil {
			t.Fatal("Expected unknown kid error")
		}
	}
	if total := fake.KeysRequests.Load(); total != 1 {
		t.Fatalf("Expected 1 keys request, got %d", total)
	}

	// the cached keys continue to work while the issuer is down
	fake.Down.Store(true)
	if _, err := v.VerifyToken(context.Background(), config, token); err != nil {
		t.Fatal(err)
	}

	// a new verifier picks the new key
	fake.Down.Store(false)
	if _, err := newVerifier().VerifyToken(context.Background(), config, rotated); err != nil {
		t.Fatal(err)
	}
}

func TestVerifierFetchProtections(t *testing.T) {
	t.Parallel()

	fake := tests.NewIssuer(t)
	token := fake.Token(t, map[string]any{"sub": "u1"})
	config := issuer.Config{Issuer: fake.URL, Audience: tests.IssuerAudience}

	// http and private targets are not allowed by default
	if _, err := issuer.NewVerifier().VerifyToken(context.Background(), config, token); err == nil {
		t.Fatal("Expected the plain http issuer to be rejected")
	}
	if total := fake.KeysRequests.Load(); total != 0 {
		t.Fatalf("Expected no keys requests, got %d", total)
	}

	// explicit JWKS url
	config.JWKSURL = fake.URL + "/jwks.json"
	if _, err := newVerifier().VerifyToken(context.Background(), config, token); err != nil {
		t.Fatal(err)
	}

	// the discovery document must be of the same issuer
	mismatched := issuer.Config{Issuer: fake.URL + "/", Audience: tests.IssuerAudience}
	_, err := newVerifier().VerifyToken(context.Background(), mismatched, fake.Token(t, map[string]any{"iss": fake.URL + "/", "sub": "u1"}))
	if err == nil || !strings.Contains(err.Error(), "discovery document issuer") {
		t.Fatalf("Expected discovery issuer mismatch error, got %v", err)
	}
}
