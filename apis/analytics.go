package apis

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/analytics"
	"github.com/lumm2509/pocketbomb/tools/analytics/posthog"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/search"
	"github.com/lumm2509/pocketbomb/tools/security"
)

// analyticsMaxBodySize is the max allowed raw (aka. usually compressed) size of a capture request.
const analyticsMaxBodySize int64 = 10 << 20

// bindAnalyticsApi registers the analytics api endpoints.
//
// The capture endpoints are compatible with the PostHog SDKs, e.g.:
//
//	posthog.init("PROJECT_TOKEN", { api_host: "https://example.com/api/analytics" })
func bindAnalyticsApi(app core.App, rg *router.RouterGroup[*core.RequestEvent]) {
	sub := rg.Group("/analytics").Bind(SkipSuccessActivityLog())

	// public (governed by the project token)
	// ---
	for _, path := range []string{"/e", "/i/v0/e", "/batch", "/capture", "/track", "/engage"} {
		for _, suffix := range []string{"", "/{$}"} {
			sub.POST(path+suffix, analyticsCapture).Bind(BodyLimit(analyticsMaxBodySize))
		}
	}
	for _, path := range []string{"/i/v1/analytics/events", "/i/v1/ai/events"} {
		sub.POST(path, analyticsCaptureV1).Bind(BodyLimit(analyticsMaxBodySize))
	}
	for _, path := range []string{"/flags", "/decide"} {
		for _, suffix := range []string{"", "/{$}"} {
			sub.POST(path+suffix, analyticsFlags).Bind(BodyLimit(analyticsMaxBodySize))
		}
	}
	sub.GET("/array/{token}/config", analyticsRemoteConfig)
	sub.GET("/array/{token}/config.js", analyticsRemoteConfigScript)

	// staff only
	// ---
	read := RequirePermission(core.PermissionResourceAnalytics, core.PermissionLevelRead)
	write := RequirePermission(core.PermissionResourceAnalytics, core.PermissionLevelWrite)

	sub.GET("/info", analyticsInfo).Bind(read)
	sub.POST("/query/events", analyticsQueryEvents).Bind(read)
	sub.POST("/query/trends", analyticsQueryTrends).Bind(read)
	sub.POST("/query/top", analyticsQueryTop).Bind(read)
	sub.POST("/query/overview", analyticsQueryOverview).Bind(read)
	sub.POST("/query/funnel", analyticsQueryFunnel).Bind(read)
	sub.GET("/properties", analyticsProperties).Bind(read)
	sub.GET("/persons", analyticsPersonsList).Bind(read)
	sub.GET("/persons/{id}", analyticsPersonView).Bind(read)
	sub.DELETE("/events", analyticsTruncate).Bind(write)
}

// -------------------------------------------------------------------
// PostHog SDKs compatible endpoints
// -------------------------------------------------------------------

func isValidAnalyticsToken(e *core.RequestEvent, token string) bool {
	config := e.App.Analytics().Config()

	return config.Enabled && config.ProjectToken != "" && security.Equal(config.ProjectToken, token)
}

func analyticsCapture(e *core.RequestEvent) error {
	body, err := io.ReadAll(e.Request.Body)
	if err != nil {
		return err // e.g. ErrRequestEntityTooLarge
	}

	batch, err := posthog.Decode(body, e.Request.URL.Query(), time.Now())
	if err != nil {
		if errors.Is(err, posthog.ErrTooLarge) {
			return ErrRequestEntityTooLarge
		}
		return e.BadRequestError("Invalid capture payload.", err)
	}

	if !isValidAnalyticsToken(e, batch.Token) {
		return e.UnauthorizedError("Missing or invalid project token.", nil)
	}

	if err := analyticsCaptureEvents(e, batch.Events); err != nil {
		return err
	}

	return e.JSON(http.StatusOK, map[string]any{"status": 1})
}

// analyticsCaptureV1 handles the "Capture V1" protocol of the newer server-side SDKs.
func analyticsCaptureV1(e *core.RequestEvent) error {
	if !isValidAnalyticsToken(e, getAuthTokenFromRequest(e)) {
		return e.UnauthorizedError("Missing or invalid project token.", nil)
	}

	body, err := io.ReadAll(e.Request.Body)
	if err != nil {
		return err
	}

	batch, err := posthog.DecodeV1(
		body,
		e.Request.Header.Get("Content-Encoding"),
		e.Request.Header.Get("PostHog-Request-Timestamp"),
		time.Now(),
	)
	if err != nil {
		if errors.Is(err, posthog.ErrTooLarge) {
			return ErrRequestEntityTooLarge
		}
		return e.BadRequestError("Invalid capture payload.", err)
	}

	if err := analyticsCaptureEvents(e, batch.Events); err != nil {
		return err
	}

	return e.JSON(http.StatusOK, map[string]any{"results": batch.Results})
}

func analyticsCaptureEvents(e *core.RequestEvent, events []*posthog.Event) error {
	captureIP := e.App.Analytics().Config().CaptureIP
	for _, event := range events {
		event.SetIP(e.RealIP(), captureIP)
	}

	if err := e.App.Analytics().Capture(events); err != nil {
		// the SDKs will retry later
		return e.Error(http.StatusServiceUnavailable, "The events cannot be accepted at the moment.", err)
	}

	return nil
}

// analyticsRemoteConfigData returns the SDKs remote config.
//
// The features that are not supported are explicitly disabled so
// that the SDKs don't try to load additional scripts or send data for them.
func analyticsRemoteConfigData(token string) map[string]any {
	return map[string]any{
		"token":                 token,
		"supportedCompression":  []string{"gzip", "gzip-js"},
		"hasFeatureFlags":       false,
		"autocapture_opt_out":   false,
		"captureDeadClicks":     false,
		"capturePerformance":    false,
		"autocaptureExceptions": false,
		"errorTracking":         map[string]any{"autocaptureExceptions": false, "suppressionRules": []any{}},
		"analytics":             map[string]any{"endpoint": "/i/v0/e/"},
		"elementsChainAsString": true,
		"sessionRecording":      false,
		"heatmaps":              false,
		"conversations":         false,
		"productTours":          false,
		"logs":                  map[string]any{"captureConsoleLogs": false},
		"surveys":               false,
		"defaultIdentifiedOnly": true,
		"siteApps":              []any{},
		"isAuthenticated":       false,
		"toolbarParams":         map[string]any{},
	}
}

func analyticsRemoteConfig(e *core.RequestEvent) error {
	token := e.Request.PathValue("token")
	if !isValidAnalyticsToken(e, token) {
		return e.NotFoundError("", nil)
	}

	return e.JSON(http.StatusOK, analyticsRemoteConfigData(token))
}

func analyticsRemoteConfigScript(e *core.RequestEvent) error {
	token := e.Request.PathValue("token")
	if !isValidAnalyticsToken(e, token) {
		return e.NotFoundError("", nil)
	}

	// always leave the SDK to fallback to the JSON config
	return e.Blob(http.StatusOK, "text/javascript", []byte("/* no remote site apps */\n"))
}

// analyticsFlags always responds without any flags because the feature flags are not supported.
func analyticsFlags(e *core.RequestEvent) error {
	body, err := io.ReadAll(e.Request.Body)
	if err != nil {
		return err
	}

	raw, err := posthog.DecodeBody(body)
	if err != nil {
		return e.BadRequestError("Invalid payload.", err)
	}

	props := store.ParseProperties(raw)
	token := store.ValueString(props["token"])
	if token == "" {
		token = store.ValueString(props["api_key"])
	}
	if !isValidAnalyticsToken(e, token) {
		return e.UnauthorizedError("Missing or invalid project token.", nil)
	}

	result := analyticsRemoteConfigData(token)
	result["flags"] = map[string]any{}
	result["featureFlags"] = map[string]any{}
	result["featureFlagPayloads"] = map[string]any{}
	result["errorsWhileComputingFlags"] = false
	result["quotaLimited"] = []string{}

	return e.JSON(http.StatusOK, result)
}

// -------------------------------------------------------------------
// Staff endpoints
// -------------------------------------------------------------------

func analyticsInfo(e *core.RequestEvent) error {
	config := e.App.Analytics().Config()

	return e.JSON(http.StatusOK, map[string]any{
		"enabled":         config.Enabled,
		"provider":        config.Provider,
		"projectToken":    config.ProjectToken,
		"maxDays":         config.MaxDays,
		"duckdbAvailable": analytics.DuckDBAvailable,
	})
}

func analyticsQueryError(e *core.RequestEvent, err error) error {
	switch {
	case errors.Is(err, analytics.ErrInvalidQuery):
		return e.BadRequestError(err.Error(), err)
	case errors.Is(err, core.ErrAnalyticsBusy):
		return e.Error(http.StatusServiceUnavailable, "The analytics are temporary unavailable, please try again later.", err)
	}

	return e.InternalServerError("Failed to query the analytics events.", err)
}

// analyticsQuery binds the request body to the query and responds with the exec result.
func analyticsQuery[Q any, R any](e *core.RequestEvent, exec func(q Q) (R, error)) error {
	var q Q
	if err := e.BindBody(&q); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}

	result, err := exec(q)
	if err != nil {
		return analyticsQueryError(e, err)
	}

	return e.JSON(http.StatusOK, result)
}

func analyticsQueryEvents(e *core.RequestEvent) error {
	return analyticsQuery(e, func(q analytics.EventsQuery) ([]*analytics.Event, error) {
		return e.App.Analytics().Events(e.Request.Context(), q)
	})
}

func analyticsQueryTrends(e *core.RequestEvent) error {
	return analyticsQuery(e, func(q analytics.TrendsQuery) (*analytics.Trends, error) {
		return e.App.Analytics().Trends(e.Request.Context(), q)
	})
}

func analyticsQueryTop(e *core.RequestEvent) error {
	return analyticsQuery(e, func(q analytics.TopQuery) ([]*analytics.TopItem, error) {
		return e.App.Analytics().Top(e.Request.Context(), q)
	})
}

func analyticsQueryOverview(e *core.RequestEvent) error {
	return analyticsQuery(e, func(q analytics.Query) (*analytics.Overview, error) {
		return e.App.Analytics().Overview(e.Request.Context(), q)
	})
}

func analyticsQueryFunnel(e *core.RequestEvent) error {
	return analyticsQuery(e, func(q analytics.FunnelQuery) ([]*analytics.FunnelStep, error) {
		return e.App.Analytics().Funnel(e.Request.Context(), q)
	})
}

// analyticsProperties returns the names of the properties used in the latest events.
func analyticsProperties(e *core.RequestEvent) error {
	events, err := e.App.Analytics().Events(e.Request.Context(), analytics.EventsQuery{
		Query: analytics.Query{From: time.Now().AddDate(0, 0, -30)},
		Limit: 500,
	})
	if err != nil {
		return analyticsQueryError(e, err)
	}

	names := map[string]struct{}{}
	for _, event := range events {
		for name := range store.ParseProperties(event.Properties) {
			names[name] = struct{}{}
		}
	}

	result := make([]string, 0, len(names))
	for name := range names {
		result = append(result, name)
	}

	// custom properties first
	slices.SortFunc(result, func(a, b string) int {
		if aSystem, bSystem := a[:min(1, len(a))] == "$", b[:min(1, len(b))] == "$"; aSystem != bSystem {
			if aSystem {
				return 1
			}
			return -1
		}
		return strings.Compare(a, b)
	})

	return e.JSON(http.StatusOK, result)
}

var analyticsPersonFilterFields = []string{
	"id", "identified", "created", "updated", "properties",
	`^properties\.[\w\.\:]*\w+$`,
}

func analyticsPersonsList(e *core.RequestEvent) error {
	result, err := search.NewProvider(search.NewSimpleFieldResolver(analyticsPersonFilterFields...)).
		Query(e.App.Analytics().PersonQuery()).
		ParseAndExec(e.Request.URL.Query().Encode(), &[]*core.AnalyticsPerson{})
	if err != nil {
		return e.BadRequestError("", err)
	}

	return e.JSON(http.StatusOK, result)
}

func analyticsPersonView(e *core.RequestEvent) error {
	person, distinctIds, err := e.App.Analytics().FindPerson(e.Request.PathValue("id"))
	if err != nil {
		return e.InternalServerError("", err)
	}

	return e.JSON(http.StatusOK, map[string]any{
		"id":          distinctIds[0],
		"person":      person,
		"distinctIds": distinctIds,
	})
}

func analyticsTruncate(e *core.RequestEvent) error {
	if err := e.App.Analytics().Truncate(e.Request.Context()); err != nil {
		return analyticsQueryError(e, err)
	}

	return e.NoContent(http.StatusNoContent)
}
