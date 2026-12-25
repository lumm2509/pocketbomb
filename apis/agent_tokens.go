package apis

import (
	"database/sql"
	"errors"
	"net/http"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/types"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

const agentTokenMaxDays = 3650

// bindAgentTokensApi registers the endpoints to manage the tokens of the MCP server (see [bindMCPApi]).
func bindAgentTokensApi(app core.App, rg *router.RouterGroup[*core.RequestEvent]) {
	sub := rg.Group("/agent-tokens").Bind(RequireAuth(core.CollectionNameSuperusers)).BindFunc(func(e *core.RequestEvent) error {
		// neither the applications nor the third-party clients
		perms := e.ActorInfo().Permissions(e.App)
		if !perms.IsStaff() || perms.ThirdParty || perms.IsOnBehalfOfApplication() {
			return e.ForbiddenError("The authorized record is not allowed to perform this action.", nil)
		}
		return e.Next()
	})
	sub.GET("", agentTokenList)
	sub.POST("", agentTokenCreate)
	sub.DELETE("/{id}", agentTokenDelete)
}

type agentTokenItem struct {
	*core.AgentToken
	Staff   string `json:"staff"`
	Expired bool   `json:"expired"`
}

func agentTokenList(e *core.RequestEvent) error {
	staffId := e.Auth.Id
	if e.IsOwner() {
		staffId = ""
	}
	tokens, err := core.FindAgentTokens(e.App, staffId)
	if err != nil {
		return e.InternalServerError("Failed to load the tokens.", err)
	}

	result := make([]*agentTokenItem, len(tokens))
	for i, token := range tokens {
		result[i] = &agentTokenItem{AgentToken: token, Expired: !token.ExpiresAt.IsZero() && token.ExpiresAt.Time().Before(time.Now())}
		if staff, err := e.App.FindRecordById(core.CollectionNameSuperusers, token.StaffId); err == nil {
			result[i].Staff = staff.Email()
		}
	}

	return e.JSON(http.StatusOK, result)
}

type agentTokenForm struct {
	Name   string   `json:"name"`
	Scopes []string `json:"scopes"`

	// ExpiresIn is the duration in days (0 for a token that doesn't expire).
	ExpiresIn int `json:"expiresIn"`
}

func agentTokenCreate(e *core.RequestEvent) error {
	form := &agentTokenForm{}
	if err := e.BindBody(form); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}

	scopes := make([]any, len(core.AgentScopes))
	for i, scope := range core.AgentScopes {
		scopes[i] = scope
	}
	err := validation.ValidateStruct(form,
		validation.Field(&form.Name, validation.Required, validation.Length(1, 100)),
		validation.Field(&form.Scopes, validation.Required, validation.Each(validation.In(scopes...))),
		validation.Field(&form.ExpiresIn, validation.Min(0), validation.Max(agentTokenMaxDays)),
	)
	if err != nil {
		return e.BadRequestError("Failed to create the token.", err)
	}

	token := &core.AgentToken{Name: form.Name, StaffId: e.Auth.Id, Scopes: form.Scopes}
	if form.ExpiresIn > 0 {
		token.ExpiresAt = types.NowDateTime().AddDate(0, 0, form.ExpiresIn)
	}
	plain, err := core.CreateAgentToken(e.App, token)
	if err != nil {
		return e.InternalServerError("Failed to create the token.", err)
	}

	return e.JSON(http.StatusOK, map[string]any{"agentToken": &agentTokenItem{AgentToken: token, Staff: e.Auth.Email()}, "token": plain})
}

func agentTokenDelete(e *core.RequestEvent) error {
	token, err := core.FindAgentTokenById(e.App, e.Request.PathValue("id"))
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return e.InternalServerError("Failed to load the token.", err)
	}
	if err != nil || (token.StaffId != e.Auth.Id && !e.IsOwner()) {
		return e.NotFoundError("", err)
	}
	if err := core.DeleteAgentToken(e.App, token.Id); err != nil {
		return e.InternalServerError("Failed to delete the token.", err)
	}

	return e.NoContent(http.StatusNoContent)
}
