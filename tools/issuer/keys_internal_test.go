package issuer

import (
	"context"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/tools/security"
)

func TestReplaceKeyWithSameKid(t *testing.T) {
	t.Parallel()

	v := NewVerifier()
	config := Config{Issuer: "https://example.com", Audience: "a"}
	old := &security.JWK{Kid: "k", X: "old"}

	cached := v.cachedKeys(config)
	cached.set = &security.JWKSet{Keys: []*security.JWK{old}}
	cached.fetchedAt = time.Now()
	cached.triedAt = cached.fetchedAt // no fetch is allowed yet

	if v.replaceKey(context.Background(), config, old) {
		t.Fatal("Expected the key to not be replaced")
	}

	// refreshed by another request
	cached.set = &security.JWKSet{Keys: []*security.JWK{{Kid: "k", X: "new"}}}
	if !v.replaceKey(context.Background(), config, old) {
		t.Fatal("Expected the key to be replaced")
	}
}
