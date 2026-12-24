package core_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/pocketbase/dbx"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

func TestExternalIssuerConfigValidate(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	valid := core.ExternalIssuerConfig{Enabled: true, Issuer: "https://auth.example.com", Audience: "app"}

	clients, err := app.FindCollectionByNameOrId("clients")
	if err != nil {
		t.Fatal(err)
	}
	clients.ExternalIssuer = valid
	clients.ExternalIssuer.Audience = "used"
	if err := app.Save(clients); err != nil {
		t.Fatal(err)
	}

	scenarios := []struct {
		name       string
		collection string
		change     func(c *core.ExternalIssuerConfig)
		errKey     string
	}{
		{"valid", "users", func(c *core.ExternalIssuerConfig) {}, ""},
		{"disabled and empty", "users", func(c *core.ExternalIssuerConfig) { *c = core.ExternalIssuerConfig{} }, ""},
		{"missing issuer", "users", func(c *core.ExternalIssuerConfig) { c.Issuer = "" }, "issuer"},
		{"plain http", "users", func(c *core.ExternalIssuerConfig) { c.Issuer = "http://auth.example.com" }, "issuer"},
		{"issuer with query", "users", func(c *core.ExternalIssuerConfig) { c.Issuer += "?a=1" }, "issuer"},
		{"missing audience", "users", func(c *core.ExternalIssuerConfig) { c.Audience = "" }, "audience"},
		{"used issuer and audience", "users", func(c *core.ExternalIssuerConfig) { c.Audience = "used" }, "audience"},
		{"invalid jwks url", "users", func(c *core.ExternalIssuerConfig) { c.JWKSURL = "file:///etc/passwd" }, "jwksURL"},
		{"superusers", core.CollectionNameSuperusers, func(c *core.ExternalIssuerConfig) {}, "enabled"},
		{"system collection", core.CollectionNameApplicationInstallations, func(c *core.ExternalIssuerConfig) {}, "enabled"},
	}

	for _, s := range scenarios {
		t.Run(s.name, func(t *testing.T) {
			collection, err := app.FindCollectionByNameOrId(s.collection)
			if err != nil {
				t.Fatal(err)
			}
			collection.ExternalIssuer = valid
			s.change(&collection.ExternalIssuer)

			err = app.Validate(collection)
			if s.errKey == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}

			errs, _ := err.(validation.Errors)
			nested, _ := errs["externalIssuer"].(validation.Errors)
			if nested[s.errKey] == nil {
				t.Fatalf("Expected externalIssuer.%s error, got %v", s.errKey, err)
			}
		})
	}
}

func TestExternalIssuerNeverForSuperusers(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	collection, _ := app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	collection.ExternalIssuer = core.ExternalIssuerConfig{Enabled: true, Issuer: "https://example.com", Audience: "a"}
	if err := app.SaveNoValidate(collection); err != nil {
		t.Fatal(err)
	}

	collection, _ = app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	if collection.ExternalIssuer.Enabled {
		t.Fatal("Expected the superusers external issuer to be always disabled")
	}
}

func TestFindAuthRecordByExternalTokenCreate(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	ctx := context.Background()
	fake := tests.NewIssuer(t)
	fake.Use(t, app, "users", func(c *core.Collection) { c.OAuth2.MappedFields.Name = "name" })

	token := fake.Token(t, map[string]any{"sub": "u1", "sid": "s1", "email": "new@example.com", "email_verified": true, "name": "New"})

	// concurrent first requests must create a single record
	ids := make([]string, 8)
	var wg sync.WaitGroup
	for i := range ids {
		wg.Go(func() {
			record, _, err := app.FindAuthRecordByExternalToken(ctx, token)
			if err != nil {
				t.Error(err)
				return
			}
			ids[i] = record.Id
		})
	}
	wg.Wait()
	for _, id := range ids {
		if id == "" || id != ids[0] {
			t.Fatalf("Expected the same record, got %v", ids)
		}
	}

	record, err := app.FindAuthRecordByEmail("users", "new@example.com")
	if err != nil {
		t.Fatal(err)
	}
	if record.Id != ids[0] || !record.Verified() || record.GetString("name") != "New" {
		t.Fatalf("Unexpected record %v", record)
	}

	// changed email
	changed := fake.Token(t, map[string]any{"sub": "u1", "email": "changed@example.com", "email_verified": true})
	record, _, err = app.FindAuthRecordByExternalToken(ctx, changed)
	if err != nil || record.Id != ids[0] || record.Email() != "changed@example.com" {
		t.Fatalf("Expected updated email, got %v (%v)", record, err)
	}

	// not verified, or used by another record, emails are not synced
	for _, claims := range []map[string]any{
		{"sub": "u1", "email": "other@example.com"},
		{"sub": "u1", "email": "test@example.com", "email_verified": true},
	} {
		record, _, err = app.FindAuthRecordByExternalToken(ctx, fake.Token(t, claims))
		if err != nil || record.Id != ids[0] || record.Email() != "changed@example.com" {
			t.Fatalf("Expected unchanged email, got %v (%v)", record, err)
		}
	}

	// the link survives a manual verified change
	record.SetVerified(false)
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	record.SetVerified(true)
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	record, _, err = app.FindAuthRecordByExternalToken(ctx, fake.Token(t, map[string]any{"sub": "u1"}))
	if err != nil || record.Id != ids[0] {
		t.Fatalf("Expected the link to be preserved, got %v (%v)", record, err)
	}
}

func TestFindAuthRecordByExternalTokenLink(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	fake := tests.NewIssuer(t)

	setup := func(t *testing.T, change func(c *core.Collection)) (*tests.TestApp, *core.Record) {
		app, _ := tests.NewTestApp()
		t.Cleanup(app.Cleanup)
		fake.Use(t, app, "users", change)
		record, err := app.FindAuthRecordByEmail("users", "test@example.com")
		if err != nil {
			t.Fatal(err)
		}
		return app, record
	}
	noop := func(c *core.Collection) {}
	verified := map[string]any{"sub": "u1", "email": "test@example.com", "email_verified": true}

	t.Run("not verified issuer email", func(t *testing.T) {
		app, _ := setup(t, noop)
		token := fake.Token(t, map[string]any{"sub": "u1", "email": "test@example.com"})
		if _, _, err := app.FindAuthRecordByExternalToken(ctx, token); !errors.Is(err, core.ErrExternalEmailExists) {
			t.Fatal("Expected the existing account to not be linked")
		}
	})

	t.Run("disabled link by email", func(t *testing.T) {
		app, _ := setup(t, func(c *core.Collection) { c.ExternalIssuer.LinkByEmail = false })
		if _, _, err := app.FindAuthRecordByExternalToken(ctx, fake.Token(t, verified)); !errors.Is(err, core.ErrExternalEmailExists) {
			t.Fatal("Expected the existing account to not be linked")
		}
	})

	t.Run("disabled create", func(t *testing.T) {
		app, _ := setup(t, func(c *core.Collection) { c.ExternalIssuer.CreateRecords = false })
		_, _, err := app.FindAuthRecordByExternalToken(ctx, fake.Token(t, map[string]any{"sub": "u1", "email": "new@example.com", "email_verified": true}))
		if !errors.Is(err, core.ErrExternalRecordNotAllowed) {
			t.Fatalf("Expected ErrExternalRecordNotAllowed, got %v", err)
		}
	})

	t.Run("nil AuthRule", func(t *testing.T) {
		app, _ := setup(t, func(c *core.Collection) { c.AuthRule = nil })
		if _, _, err := app.FindAuthRecordByExternalToken(ctx, fake.Token(t, verified)); err == nil {
			t.Fatal("Expected error")
		}
	})

	for _, isVerified := range []bool{true, false} {
		t.Run("existing record", func(t *testing.T) {
			app, existing := setup(t, noop)
			if _, err := app.DB().Update("users", dbx.Params{"verified": isVerified}, dbx.HashExp{"id": existing.Id}).Execute(); err != nil {
				t.Fatal(err)
			}

			record, _, err := app.FindAuthRecordByExternalToken(ctx, fake.Token(t, verified))
			if err != nil {
				t.Fatal(err)
			}
			if record.Id != existing.Id || !record.Verified() {
				t.Fatalf("Expected the existing record, got %v", record)
			}

			// the credentials of a not verified record could be from someone else
			if record.ValidatePassword("1234567890") != isVerified {
				t.Fatalf("Unexpected password state (verified: %v)", isVerified)
			}

			// another subject of the same issuer with the same email
			_, _, err = app.FindAuthRecordByExternalToken(ctx, fake.Token(t, map[string]any{"sub": "u2", "email": "test@example.com", "email_verified": true}))
			if err == nil {
				t.Fatal("Expected the linked account to not be taken over")
			}

			// the collection issuer was replaced
			other := tests.NewIssuer(t)
			other.Use(t, app, "users")
			record, _, err = app.FindAuthRecordByExternalToken(ctx, other.Token(t, verified))
			if err != nil || record.Id != existing.Id {
				t.Fatalf("Expected the record to be linked to the new issuer, got %v (%v)", record, err)
			}
			if _, _, err = app.FindAuthRecordByExternalToken(ctx, fake.Token(t, verified)); !errors.Is(err, core.ErrNoExternalIssuer) {
				t.Fatalf("Expected the old issuer to be rejected, got %v", err)
			}
		})
	}
}

func TestRevokeExternalSessions(t *testing.T) {
	t.Parallel()

	app, _ := tests.NewTestApp()
	defer app.Cleanup()

	ctx := context.Background()
	fake := tests.NewIssuer(t)
	users := fake.Use(t, app, "users")

	past := time.Now().Add(-time.Minute).Unix()
	token := func(sid string, iat int64) string {
		return fake.Token(t, map[string]any{"sub": "u1", "sid": sid, "iat": iat, "email": "new@example.com", "email_verified": true})
	}
	expect := func(name string, token string, valid bool) {
		t.Helper()
		if _, _, err := app.FindAuthRecordByExternalToken(ctx, token); (err == nil) != valid {
			t.Fatalf("[%s] Expected valid %v, got %v", name, valid, err)
		}
	}

	expect("s1", token("s1", past), true)
	expect("s2", token("s2", past), true)

	if _, err := app.RevokeExternalSessions(ctx, users, fake.LogoutToken(t, map[string]any{"sub": "u1", "sid": "s1"})); err != nil {
		t.Fatal(err)
	}
	expect("logged out s1", token("s1", past), false)
	expect("new token of logged out s1", token("s1", time.Now().Unix()), false)
	expect("s2 after s1 logout", token("s2", past), true)

	record, _ := app.FindAuthRecordByEmail("users", "new@example.com")
	fileToken, _ := record.NewFileToken()

	logout := fake.LogoutToken(t, map[string]any{"sub": "u1", "iat": time.Now().Add(-10 * time.Second).Unix()})
	if _, err := app.RevokeExternalSessions(ctx, users, logout); err != nil {
		t.Fatal(err)
	}
	expect("s2 after subject logout", token("s2", past), false)
	expect("new login", token("s3", time.Now().Unix()), true)
	if _, err := app.FindAuthRecordByToken(fileToken, core.TokenTypeFile); err == nil {
		t.Fatal("Expected the file token to be invalidated")
	}

	// a replayed logout token doesn't affect the new login
	refreshed, _ := app.FindRecordById("users", record.Id)
	if _, err := app.RevokeExternalSessions(ctx, users, logout); err != nil {
		t.Fatal(err)
	}
	expect("new login after replay", token("s3", time.Now().Unix()), true)
	if current, _ := app.FindRecordById("users", record.Id); current.TokenKey() != refreshed.TokenKey() {
		t.Fatal("Expected the replayed logout token to be no-op")
	}

	if _, err := app.RevokeExternalSessions(ctx, users, token("s3", past)); err == nil {
		t.Fatal("Expected the access token to not be accepted as a logout token")
	}
}
