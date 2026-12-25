package core

import (
	"database/sql"
	"slices"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/tools/security"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

const AgentTokensTableName = "_agentTokens"

// AgentTokenPrefix is the prefix of the plain tokens.
const AgentTokenPrefix = "pb_at_"

// Agent token scopes. The write ones include the related read scope.
const (
	AgentScopeRecordsRead      = "records:read"
	AgentScopeRecordsWrite     = "records:write"
	AgentScopeCollectionsRead  = "collections:read"
	AgentScopeCollectionsWrite = "collections:write"
	AgentScopeWebsiteRead      = "website:read"
	AgentScopeWebsiteWrite     = "website:write"
	AgentScopeWebsitePublish   = "website:publish"
	AgentScopeLogsRead         = "logs:read"
)

// AgentScopes is the list of all agent token scopes.
var AgentScopes = []string{
	AgentScopeRecordsRead, AgentScopeRecordsWrite,
	AgentScopeCollectionsRead, AgentScopeCollectionsWrite,
	AgentScopeWebsiteRead, AgentScopeWebsiteWrite, AgentScopeWebsitePublish,
	AgentScopeLogsRead,
}

// AgentToken allows an AI agent to act as a staff member, only with the MCP server tools of its scopes.
//
// It isn't a regular auth token (aka. it is useless in the rest of the API) and
// it never has more access than the current one of its staff member.
type AgentToken struct {
	Id          string                  `db:"id" json:"id"`
	Name        string                  `db:"name" json:"name"`
	StaffId     string                  `db:"staffId" json:"staffId"`
	TokenHash   string                  `db:"tokenHash" json:"-"`
	TokenPrefix string                  `db:"tokenPrefix" json:"tokenPrefix"`
	Scopes      types.JSONArray[string] `db:"scopes" json:"scopes"`
	ExpiresAt   types.DateTime          `db:"expiresAt" json:"expiresAt"`
	LastUsedAt  types.DateTime          `db:"lastUsedAt" json:"lastUsedAt"`
	Created     types.DateTime          `db:"created" json:"created"`
}

// HasScope reports whether the token has the scope or the write one that includes it.
func (t *AgentToken) HasScope(scope string) bool {
	if slices.Contains(t.Scopes, scope) {
		return true
	}
	resource, isRead := strings.CutSuffix(scope, ":read")
	return isRead && slices.Contains(t.Scopes, resource+":write")
}

// CreateAgentToken stores the token (its id, hash and dates are populated) and returns its plain value, that can't be retrieved later.
func CreateAgentToken(app App, token *AgentToken) (string, error) {
	plain := AgentTokenPrefix + security.RandomStringWithAlphabet(apiKeyTokenRandomLength, base62Alphabet)

	token.Id = GenerateDefaultRandomId()
	token.TokenHash = security.SHA256(plain)
	token.TokenPrefix = plain[:len(AgentTokenPrefix)+4]
	token.Created = types.NowDateTime()

	_, err := app.DB().Insert(AgentTokensTableName, dbx.Params{
		"id": token.Id, "name": token.Name, "staffId": token.StaffId, "tokenHash": token.TokenHash, "tokenPrefix": token.TokenPrefix,
		"scopes": token.Scopes, "expiresAt": token.ExpiresAt.String(), "lastUsedAt": "", "created": token.Created.String(),
	}).Execute()
	if err != nil {
		return "", err
	}

	return plain, nil
}

// FindAgentTokens returns the tokens of a staff member (an empty id for all of them), the latest first.
func FindAgentTokens(app App, staffId string) ([]*AgentToken, error) {
	result := []*AgentToken{}
	query := app.DB().Select("*").From(AgentTokensTableName).OrderBy("created DESC", "id")
	if staffId != "" {
		query.Where(dbx.HashExp{"staffId": staffId})
	}
	err := query.All(&result)

	return result, err
}

// FindAgentTokenById returns a single token.
func FindAgentTokenById(app App, id string) (*AgentToken, error) {
	return findAgentToken(app, dbx.HashExp{"id": id})
}

func findAgentToken(app App, where dbx.HashExp) (*AgentToken, error) {
	result := &AgentToken{}
	if err := app.DB().Select("*").From(AgentTokensTableName).Where(where).Limit(1).One(result); err != nil {
		return nil, err
	}
	return result, nil
}

// FindAgentTokenByPlain returns the not expired token with the provided plain value and its staff member.
func FindAgentTokenByPlain(app App, plain string) (*AgentToken, *Record, error) {
	if !strings.HasPrefix(plain, AgentTokenPrefix) {
		return nil, nil, sql.ErrNoRows
	}

	token, err := findAgentToken(app, dbx.HashExp{"tokenHash": security.SHA256(plain)})
	if err != nil {
		return nil, nil, err
	}
	if !token.ExpiresAt.IsZero() && token.ExpiresAt.Time().Before(time.Now()) {
		return nil, nil, sql.ErrNoRows
	}

	staff, err := app.FindRecordById(CollectionNameSuperusers, token.StaffId)
	if err != nil {
		return nil, nil, err
	}

	// to not write on each request
	if now := types.NowDateTime(); now.Time().Sub(token.LastUsedAt.Time()) > time.Minute {
		_, err := app.NonconcurrentDB().Update(AgentTokensTableName, dbx.Params{"lastUsedAt": now.String()}, dbx.HashExp{"id": token.Id}).Execute()
		if err != nil {
			app.Logger().Warn("Failed to update the agent token lastUsedAt", "tokenId", token.Id, "error", err)
		}
	}

	return token, staff, nil
}

// DeleteAgentToken revokes a token.
func DeleteAgentToken(app App, id string) error {
	_, err := app.DB().Delete(AgentTokensTableName, dbx.HashExp{"id": id}).Execute()
	return err
}

func (app *BaseApp) registerAgentTokenHooks() {
	app.OnRecordAfterDeleteSuccess(CollectionNameSuperusers).BindFunc(func(e *RecordEvent) error {
		if _, err := e.App.DB().Delete(AgentTokensTableName, dbx.HashExp{"staffId": e.Record.Id}).Execute(); err != nil {
			e.App.Logger().Warn("Failed to delete the agent tokens", "staffId", e.Record.Id, "error", err)
		}
		return e.Next()
	})
}
