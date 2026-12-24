package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/tools/issuer"
	"github.com/pocketbase/dbx"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

const (
	// ExternalIssuerProvider is the [ExternalAuth] provider name of
	// the records linked to an external issuer subject.
	ExternalIssuerProvider = "external"

	// ExternalIssuerRevocationsTableName is the name of the table with
	// the external sessions and subjects that were logged out.
	ExternalIssuerRevocationsTableName = "_externalIssuerRevocations"
)

const (
	externalRevocationSession = "sid"
	externalRevocationSubject = "sub"
)

// externalRevocationTTL must outlive every token that could have been issued before the revocation.
const externalRevocationTTL = issuer.MaxTokenLifetime + time.Hour

var (
	// ErrNoExternalIssuer is returned when no auth collection trusts the issuer of the token.
	ErrNoExternalIssuer = errors.New("no auth collection with matching external issuer")

	// ErrExternalRecordNotAllowed is returned when the external subject has no
	// auth record and the collection options don't allow to link or create one.
	ErrExternalRecordNotAllowed = errors.New("the external subject has no auth record")

	// ErrExternalEmailExists is returned when there is already another auth record with the email
	// of the external subject and it can't be linked (LinkByEmail is disabled or the issuer has not verified the email).
	ErrExternalEmailExists = errors.New("an auth record with the same email already exists and cannot be linked")
)

// ExternalIssuerConfig defines the options for using an external OpenID Connect
// compatible issuer as the source of the auth collection tokens and sessions.
//
// While enabled the collection local auth methods and hosted pages are not available.
// The API rules, the roles and the relations continue to work with the local auth
// records, which are linked to the issuer subjects.
type ExternalIssuerConfig struct {
	Enabled bool `form:"enabled" json:"enabled"`

	// Issuer is the exact "iss" claim of the tokens (absolute https url).
	Issuer string `form:"issuer" json:"issuer"`

	// Audience is the "aud" claim that the tokens must have.
	Audience string `form:"audience" json:"audience"`

	// JWKSURL is an optional url of the issuer public keys
	// (by default it is resolved from the issuer discovery document).
	JWKSURL string `form:"jwksURL" json:"jwksURL"`

	// CreateRecords specifies whether to create an auth record on the first use of an unknown subject.
	CreateRecords bool `form:"createRecords" json:"createRecords"`

	// LinkByEmail specifies whether to link an unknown subject to
	// the existing auth record with the same email.
	//
	// It applies only for the emails that are verified by the issuer.
	LinkByEmail bool `form:"linkByEmail" json:"linkByEmail"`
}

func (c ExternalIssuerConfig) verifierConfig() issuer.Config {
	return issuer.Config{Issuer: c.Issuer, Audience: c.Audience, JWKSURL: c.JWKSURL}
}

func (c ExternalIssuerConfig) validate(cv *collectionValidator) error {
	allowHTTP := allowPrivateIssuers(cv.app)

	checkURL := func(value any) error {
		raw, _ := value.(string)
		if raw == "" {
			return nil
		}
		if issuer.CheckURL(raw, allowHTTP) != nil {
			return validation.NewError("validation_invalid_issuer_url", "Must be an absolute https URL without credentials and fragment.")
		}
		return nil
	}

	checkIssuer := func(value any) error {
		if raw, _ := value.(string); strings.Contains(raw, "?") {
			return validation.NewError("validation_invalid_issuer_url", "The issuer cannot have query parameters.")
		}
		return checkURL(value)
	}

	err := validation.ValidateStruct(&c,
		validation.Field(&c.Issuer, validation.When(c.Enabled, validation.Required, validation.By(checkIssuer)), validation.Length(0, 1000)),
		validation.Field(&c.Audience, validation.When(c.Enabled, validation.Required), validation.Length(0, 255)),
		validation.Field(&c.JWKSURL, validation.When(c.Enabled, validation.By(checkURL)), validation.Length(0, 1000)),
	)
	if err != nil || !c.Enabled {
		return err
	}

	if cv.new.System || cv.new.Name == CollectionNameSuperusers {
		return validation.Errors{"enabled": validation.NewError(
			"validation_external_issuer_system_collection",
			"The system collections cannot use an external issuer.",
		)}
	}

	// a token must always resolve to a single collection
	collections, err := cv.app.FindAllCollections(CollectionTypeAuth)
	if err != nil {
		return err
	}
	for _, other := range collections {
		if other.Id != cv.new.Id &&
			other.ExternalIssuer.Enabled &&
			other.ExternalIssuer.Issuer == c.Issuer &&
			other.ExternalIssuer.Audience == c.Audience {
			return validation.Errors{"audience": validation.NewError(
				"validation_external_issuer_duplicated",
				"The issuer and audience are already used by the {{.collection}} collection.",
			).SetParams(map[string]any{"collection": other.Name})}
		}
	}

	return nil
}

// allowPrivateIssuers reports whether the issuers could be plain http or private network urls
// (the same condition as for the other server-side requests to user configured urls).
func allowPrivateIssuers(app App) bool {
	return app.IsDev() || app.Settings().webhooksConfig().AllowPrivateTargets
}

// NewExternalRequestInfoOAuth2 returns the request token data of a verified external token
// (see [App.FindAuthRecordByExternalToken] and [RequestEventKeyOAuth2]).
func NewExternalRequestInfoOAuth2(authRecord *Record, claims *issuer.Claims) *RequestInfoOAuth2 {
	if authRecord == nil || claims == nil {
		return nil
	}

	return &RequestInfoOAuth2{
		Scopes:           []string{},
		FirstParty:       true,
		SessionId:        claims.SessionId,
		External:         true,
		authRecordId:     authRecord.Id,
		authCollectionId: authRecord.Collection().Id,
	}
}

// -------------------------------------------------------------------

// FindAuthRecordByExternalToken verifies the provided access token of an external issuer
// (see [ExternalIssuerConfig]) and returns its auth record and claims.
//
// The record is linked or created on the first use of the token subject
// (if allowed by the collection options).
//
// Returns [ErrNoExternalIssuer] if there is no auth collection that trusts the token issuer.
//
// Note that the collection AuthRule is not evaluated.
func (app *BaseApp) FindAuthRecordByExternalToken(ctx context.Context, token string) (*Record, *issuer.Claims, error) {
	collection, err := app.findExternalIssuerCollection(token)
	if err != nil {
		return nil, nil, err
	}

	if collection.AuthRule == nil {
		return nil, nil, errors.New("the collection is not allowed to authenticate")
	}

	claims, err := app.verifier().VerifyToken(ctx, collection.ExternalIssuer.verifierConfig(), token)
	if err != nil {
		return nil, nil, err
	}

	revoked, err := app.isExternalTokenRevoked(collection, claims)
	if err != nil {
		return nil, nil, err
	}
	if revoked {
		return nil, nil, errors.New("the external session has ended")
	}

	record, err := app.findOrLinkExternalRecord(ctx, collection, claims)
	if err != nil {
		// the token is valid, aka. this is most likely a
		// configuration or data issue that the user can't resolve
		app.Logger().Warn(
			"Failed to resolve the auth record of a valid external token",
			"collection", collection.Name,
			"sub", claims.Subject,
			"error", err,
		)
		return nil, nil, err
	}

	return record, claims, nil
}

func (app *BaseApp) verifier() *issuer.Verifier {
	app.issuerVerifier.AllowPrivateTargets(allowPrivateIssuers(app))

	return app.issuerVerifier
}

func (app *BaseApp) findExternalIssuerCollection(token string) (*Collection, error) {
	iss, audiences, err := issuer.Peek(token)
	if err != nil || iss == "" {
		return nil, ErrNoExternalIssuer
	}

	collections, _ := app.Store().Get(StoreKeyCachedCollections).([]*Collection)
	if collections == nil {
		// the cache is not initialized yet
		collections, err = app.FindAllCollections(CollectionTypeAuth)
		if err != nil {
			return nil, err
		}
	}

	var result *Collection
	for _, c := range collections {
		if !c.IsAuth() ||
			c.System ||
			!c.ExternalIssuer.Enabled ||
			c.ExternalIssuer.Issuer != iss ||
			!slices.Contains(audiences, c.ExternalIssuer.Audience) {
			continue
		}
		if result != nil {
			return nil, errors.New("the token audiences match with more than one auth collection")
		}
		result = c
	}

	if result == nil {
		return nil, ErrNoExternalIssuer
	}

	return result, nil
}

// externalId returns the unique identifier of an issuer subject or session.
//
// The issuer is part of the identifier because the same subject
// of another issuer is a different person ("|" is not a valid issuer url character).
func externalId(iss string, value string) string {
	return iss + "|" + value
}

func findExternalIssuerLink(app App, collection *Collection, iss string, subject string) (*ExternalAuth, error) {
	link, err := app.FindFirstExternalAuthByExpr(dbx.HashExp{
		"collectionRef": collection.Id,
		"provider":      ExternalIssuerProvider,
		"providerId":    externalId(iss, subject),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}

	return link, err
}

func (app *BaseApp) findOrLinkExternalRecord(ctx context.Context, collection *Collection, claims *issuer.Claims) (*Record, error) {
	link, err := findExternalIssuerLink(app, collection, claims.Issuer, claims.Subject)
	if err != nil {
		return nil, err
	}

	if link != nil {
		record, err := app.FindRecordById(collection, link.RecordRef())
		if err != nil {
			return nil, err
		}

		return app.syncExternalRecordEmail(ctx, record, claims), nil
	}

	if !collection.ExternalIssuer.CreateRecords && !collection.ExternalIssuer.LinkByEmail {
		return nil, ErrExternalRecordNotAllowed
	}

	var record *Record

	err = app.RunInTransaction(func(txApp App) error {
		// linked by a concurrent request
		link, err := findExternalIssuerLink(txApp, collection, claims.Issuer, claims.Subject)
		if err != nil {
			return err
		}
		if link != nil {
			record, err = txApp.FindRecordById(collection, link.RecordRef())
			return err
		}

		record, err = linkableExternalRecord(ctx, txApp, collection, claims)
		if err != nil {
			return err
		}

		if record == nil {
			if !collection.ExternalIssuer.CreateRecords {
				return ErrExternalRecordNotAllowed
			}

			if claims.Email != "" {
				if _, err := txApp.FindAuthRecordByEmail(collection, claims.Email); err == nil {
					return ErrExternalEmailExists
				}
			}

			record = newExternalRecord(txApp, collection, claims)
			if err := txApp.SaveWithContext(ctx, record); err != nil {
				return fmt.Errorf("failed to create the auth record of the external subject: %w", err)
			}
		}

		link = NewExternalAuth(txApp)
		link.SetCollectionRef(collection.Id)
		link.SetRecordRef(record.Id)
		link.SetProvider(ExternalIssuerProvider)
		link.SetProviderId(externalId(claims.Issuer, claims.Subject))

		if err := txApp.SaveWithContext(ctx, link); err != nil {
			return fmt.Errorf("failed to link the external subject: %w", err)
		}

		return nil
	})
	if err != nil {
		return nil, err
	}

	return record, nil
}

// linkableExternalRecord returns the existing record to which the subject could be linked by email
// (nil if there is none).
func linkableExternalRecord(ctx context.Context, txApp App, collection *Collection, claims *issuer.Claims) (*Record, error) {
	// an email that is not verified by the issuer doesn't prove the account ownership
	if !collection.ExternalIssuer.LinkByEmail || claims.Email == "" || !claims.EmailVerified {
		return nil, nil
	}

	record, err := txApp.FindAuthRecordByEmail(collection, claims.Email)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	if !record.Verified() {
		// prevent pre-hijacking - the record could have been created by someone
		// else, therefore remove all credentials and links that it already has
		if err := txApp.DeleteAllExternalAuthsByRecord(record); err != nil {
			return nil, err
		}
		record.SetRandomPassword()
		record.SetVerified(true)

		if err := txApp.SaveWithContext(ctx, record); err != nil {
			return nil, err
		}

		return record, nil
	}

	links, err := txApp.FindAllExternalAuthsByRecord(record)
	if err != nil {
		return nil, err
	}
	for _, link := range links {
		if link.Provider() != ExternalIssuerProvider {
			continue
		}

		// another subject of the same issuer with a reused email is a different person
		if strings.HasPrefix(link.ProviderId(), externalId(claims.Issuer, "")) {
			return nil, errors.New("the record with the same email is already linked to another subject of the issuer")
		}

		// the collection issuer was replaced
		if err := txApp.Delete(link); err != nil {
			return nil, err
		}
	}

	return record, nil
}

func newExternalRecord(app App, collection *Collection, claims *issuer.Claims) *Record {
	record := NewRecord(collection)
	record.SetEmail(claims.Email)
	record.SetVerified(claims.Email != "" && claims.EmailVerified)
	record.SetRandomPassword()

	mapped := collection.OAuth2.MappedFields

	if mapped.Id != "" {
		record.Set(mapped.Id, claims.Subject)
	}
	if mapped.Name != "" {
		record.Set(mapped.Name, claims.Name)
	}
	if mapped.Username != "" && claims.PreferredUsername != "" {
		// skip the username if it is already taken instead of rejecting the user
		_, err := app.FindFirstRecordByData(collection, mapped.Username, claims.PreferredUsername)
		if errors.Is(err, sql.ErrNoRows) {
			record.Set(mapped.Username, claims.PreferredUsername)
		}
	}
	if field := collection.Fields.GetByName(mapped.AvatarURL); field != nil && field.Type() != FieldTypeFile {
		record.Set(mapped.AvatarURL, claims.Picture)
	}

	return record
}

// syncExternalRecordEmail updates the record email if it was changed by the issuer.
//
// A failure doesn't prevent the authentication (the subject is what identifies the record).
func (app *BaseApp) syncExternalRecordEmail(ctx context.Context, record *Record, claims *issuer.Claims) *Record {
	if claims.Email == "" || !claims.EmailVerified || (record.Verified() && strings.EqualFold(record.Email(), claims.Email)) {
		return record
	}

	// already used by another record
	if other, err := app.FindAuthRecordByEmail(record.Collection(), claims.Email); err == nil && other.Id != record.Id {
		return record
	}

	updated := record.Fresh()
	updated.SetEmail(claims.Email)
	updated.SetVerified(true)

	if err := app.SaveWithContext(ctx, updated); err != nil {
		app.Logger().Warn("Failed to update the external auth record email", "recordId", record.Id, "error", err)
		return record
	}

	return updated
}

// -------------------------------------------------------------------

func (app *BaseApp) isExternalTokenRevoked(collection *Collection, claims *issuer.Claims) (bool, error) {
	conditions := []dbx.Expression{
		dbx.And(
			dbx.HashExp{"kind": externalRevocationSubject, "value": externalId(claims.Issuer, claims.Subject)},
			// a subject logout affects only the already issued tokens
			dbx.NewExp("[[revokedAt]] >= {:issuedAt}", dbx.Params{"issuedAt": claims.IssuedAt.Unix()}),
		),
	}
	if claims.SessionId != "" {
		conditions = append(conditions, dbx.HashExp{
			"kind":  externalRevocationSession,
			"value": externalId(claims.Issuer, claims.SessionId),
		})
	}

	var exists int
	err := app.DB().Select("(1)").
		From(ExternalIssuerRevocationsTableName).
		Where(dbx.HashExp{"collectionRef": collection.Id}).
		AndWhere(dbx.Or(conditions...)).
		Limit(1).
		Row(&exists)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}

	return exists > 0, nil
}

// RevokeExternalSessions verifies the provided back-channel logout token of the collection
// external issuer and rejects from now on the access tokens of the logged out session
// (or all previously issued access tokens of the subject if the logout token has no session).
func (app *BaseApp) RevokeExternalSessions(ctx context.Context, collection *Collection, logoutToken string) (*issuer.LogoutClaims, error) {
	if !collection.IsAuth() || !collection.ExternalIssuer.Enabled {
		return nil, ErrNoExternalIssuer
	}

	claims, err := app.verifier().VerifyLogoutToken(ctx, collection.ExternalIssuer.verifierConfig(), logoutToken)
	if err != nil {
		return nil, err
	}

	kind, value := externalRevocationSession, claims.SessionId
	if value == "" {
		kind, value = externalRevocationSubject, claims.Subject
	}

	return claims, app.RunInTransaction(func(txApp App) error {
		// note: the revocation date is the one of the token so that
		// resending it doesn't end the sessions created in the meantime
		result, err := txApp.DB().NewQuery(`
			INSERT INTO {{` + ExternalIssuerRevocationsTableName + `}} ([[collectionRef]], [[kind]], [[value]], [[revokedAt]], [[expiresAt]])
			VALUES ({:collectionRef}, {:kind}, {:value}, {:revokedAt}, {:expiresAt})
			ON CONFLICT ([[collectionRef]], [[kind]], [[value]]) DO UPDATE
			SET [[revokedAt]] = excluded.[[revokedAt]], [[expiresAt]] = excluded.[[expiresAt]]
			WHERE excluded.[[revokedAt]] > [[revokedAt]]
		`).Bind(dbx.Params{
			"collectionRef": collection.Id,
			"kind":          kind,
			"value":         externalId(claims.Issuer, value),
			"revokedAt":     claims.IssuedAt.Unix(),
			"expiresAt":     claims.IssuedAt.Add(externalRevocationTTL).Unix(),
		}).WithContext(ctx).Execute()
		if err != nil {
			return err
		}

		if affected, err := result.RowsAffected(); err != nil || affected == 0 || kind != externalRevocationSubject {
			return err
		}

		// also invalidate everything that was locally issued to the record
		// (file tokens, impersonation sessions, realtime connections)
		link, err := findExternalIssuerLink(txApp, collection, claims.Issuer, claims.Subject)
		if err != nil || link == nil {
			return err
		}
		record, err := txApp.FindRecordById(collection, link.RecordRef())
		if err != nil {
			return err
		}
		record.RefreshTokenKey()

		return txApp.SaveNoValidateWithContext(ctx, record)
	})
}

func (app *BaseApp) registerExternalIssuerHooks() {
	app.Cron().Add("__pbExternalIssuerCleanup__", "0 * * * *", func() {
		_, err := app.NonconcurrentDB().Delete(
			ExternalIssuerRevocationsTableName,
			dbx.NewExp("[[expiresAt]] < {:now}", dbx.Params{"now": time.Now().Unix()}),
		).Execute()
		if err != nil {
			app.Logger().Warn("Failed to delete the expired external issuer revocations", "error", err)
		}
	})
}
