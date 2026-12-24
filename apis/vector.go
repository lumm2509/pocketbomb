package apis

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/dbutils"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/search"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

const (
	vectorSearchDefaultLimit = 10
	vectorSearchMaxLimit     = 100
	vectorSearchMaxLength    = 2000
)

// bindVectorApi registers the api endpoints to search the records by their meaning.
func bindVectorApi(app core.App, rg *router.RouterGroup[*core.RequestEvent]) {
	sub := rg.Group("/vectors/{collection}")

	write := RequirePermission(core.PermissionResourceVectors, core.PermissionLevelWrite)

	// note: it requires auth because every search is a paid request to the LLM provider
	sub.POST("/search", vectorSearch).Unbind(DefaultRateLimitMiddlewareId).Bind(RequireAuth())
	sub.PUT("/{id}", vectorSave).Bind(write)
	sub.DELETE("/{id}", vectorDelete).Bind(write)
}

type vectorSearchItem struct {
	*core.VectorMatch
	Record *core.Record `json:"record"`
}

// vectorSearch handles the "POST /api/vectors/{collection}/search" requests.
//
// It returns only records that the request actor can list.
func vectorSearch(e *core.RequestEvent) error {
	collection, err := e.App.FindCachedCollectionByNameOrId(e.Request.PathValue("collection"))
	if err != nil {
		return e.NotFoundError("Missing collection context.", err)
	}

	if err := checkCollectionRateLimit(e, collection, "search"); err != nil {
		return err
	}

	body := struct {
		Query  string `json:"query"`
		Filter string `json:"filter"`
		Limit  int    `json:"limit"`
	}{Limit: vectorSearchDefaultLimit}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}

	err = validation.ValidateStruct(&body,
		validation.Field(&body.Query, validation.Required, validation.RuneLength(1, vectorSearchMaxLength)),
		validation.Field(&body.Limit, validation.Required, validation.Min(1), validation.Max(vectorSearchMaxLimit)),
	)
	if err != nil {
		return e.BadRequestError("Invalid search request.", err)
	}

	requestInfo, err := e.RequestInfo()
	if err != nil {
		return firstApiError(err, e.BadRequestError("", err))
	}

	provider, access, err := recordsListProvider(e, requestInfo, collection, e.App.RecordQuery(collection), body.Filter, "")
	if err != nil {
		return firstApiError(err, e.BadRequestError("", err))
	}

	allowed, err := provider.AddFilter(search.FilterData(body.Filter)).BuildQuery()
	if err != nil {
		return e.BadRequestError("Invalid search filter.", err)
	}
	allowed.Select("[[" + dbutils.AliasOrIdentifier(collection.Name) + ".id]]")

	matches, err := e.App.SearchVectors(vectorContext(e), collection, allowed, body.Query, body.Limit)
	if err != nil {
		return vectorError(e, err)
	}

	ids := make([]string, len(matches))
	for i, m := range matches {
		ids[i] = m.RecordId
	}

	records, err := e.App.FindRecordsByIds(collection, ids)
	if err != nil {
		return e.InternalServerError("", err)
	}

	if err := EnrichRecords(e, records); err != nil {
		return firstApiError(err, e.InternalServerError("Failed to enrich records", err))
	}

	byId := make(map[string]*core.Record, len(records))
	for _, r := range records {
		byId[r.Id] = r
	}

	items := make([]*vectorSearchItem, 0, len(matches))
	for _, m := range matches {
		if record := byId[m.RecordId]; record != nil {
			items = append(items, &vectorSearchItem{VectorMatch: m, Record: record})
		}
	}

	throttleEmptyFilteredList(e, collection, access.BypassRules, body.Filter, len(items))

	return e.JSON(http.StatusOK, map[string]any{"items": items})
}

// vectorSave handles the "PUT /api/vectors/{collection}/{id}" requests.
func vectorSave(e *core.RequestEvent) error {
	record, err := vectorRecord(e)
	if err != nil {
		return err
	}

	body := struct {
		Contents []core.VectorContent `json:"contents"`
	}{}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}

	if len(body.Contents) == 0 {
		return e.BadRequestError("Invalid vectors request.", validation.Errors{"contents": validation.ErrRequired})
	}

	if err := e.App.SaveVectors(vectorContext(e), record, body.Contents...); err != nil {
		return vectorError(e, err)
	}

	return e.NoContent(http.StatusNoContent)
}

// vectorDelete handles the "DELETE /api/vectors/{collection}/{id}" requests.
func vectorDelete(e *core.RequestEvent) error {
	record, err := vectorRecord(e)
	if err != nil {
		return err
	}

	if err := e.App.DeleteVectors(record); err != nil {
		return e.InternalServerError("Failed to delete the vectors.", err)
	}

	return e.NoContent(http.StatusNoContent)
}

// vectorRecord returns the record of the request path.
//
// The system collections are not allowed since their fields could be sensitive.
func vectorRecord(e *core.RequestEvent) (*core.Record, error) {
	collection, err := e.App.FindCachedCollectionByNameOrId(e.Request.PathValue("collection"))
	if err != nil || collection.System || collection.IsView() {
		return nil, e.NotFoundError("Missing or unsupported collection.", err)
	}

	record, err := e.App.FindRecordById(collection, e.Request.PathValue("id"))
	if err != nil {
		return nil, e.NotFoundError("", err)
	}

	return record, nil
}

// vectorError normalizes the errors of the vectors methods.
func vectorError(e *core.RequestEvent, err error) error {
	switch {
	case errors.Is(err, core.ErrInvalidVectorContent):
		return e.BadRequestError("Invalid content: "+err.Error(), nil)
	case errors.Is(err, llm.ErrUnsupported):
		return e.BadRequestError("The embeddings model doesn't support this kind of content.", nil)
	case errors.Is(err, core.ErrVectorsNotConfigured):
		return e.BadRequestError("Missing LLM provider with embeddings (e.g. Gemini or OpenAI).", nil)
	case errors.Is(err, sql.ErrNoRows):
		return e.NotFoundError("", err)
	default:
		return llmCallError(e, err)
	}
}

// vectorContext attaches the request actor to the LLM usage logs.
func vectorContext(e *core.RequestEvent) context.Context {
	return core.WithLLMCallInfo(e.Request.Context(), &core.LLMCallInfo{Auth: e.Auth, IP: e.RealIP()})
}
