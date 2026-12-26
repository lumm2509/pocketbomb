package apis

import (
	"context"
	"maps"
	"net/http"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websiteLimitRule is the default limit of each paid capability of the pages for a single visitor.
var websiteLimitRule = core.RateLimitRule{MaxRequests: 30, Duration: 60}

// allowWebsiteLimit reports whether the visitor can use a paid capability once more, see [core.WebsiteVisit].
func allowWebsiteLimit(e *core.RequestEvent, name string, collection *core.Collection) bool {
	// the ones that are shared with the API
	var err error
	switch name {
	case core.WebsiteLimitSearch:
		err = checkCollectionRateLimit(e, collection, "search")
	case core.WebsiteLimitLLM:
		err = checkLLMChatRateLimit(e)
	}
	if err != nil {
		return false
	}

	return checkRateLimit(e, "@pb_website_"+name, websiteLimitRule) == nil
}

// websiteSectionParams are the parameters of the section rendering, that aren't a part of the page url.
var websiteSectionParams = []string{theme.SectionParam, theme.SectionsParam, theme.SectionsListParam}

// websiteVisit returns the data of the current visit. The auth state must
// be already the one of the website session (see [loadWebsiteAuth]).
func websiteVisit(e *core.RequestEvent, form *theme.FormState) (context.Context, core.WebsiteVisit, error) {
	info, err := e.RequestInfo()
	if err != nil {
		return nil, core.WebsiteVisit{}, e.BadRequestError("", err)
	}

	// otherwise they would be in the links of the sections
	query := maps.Clone(info.Query)
	for _, name := range websiteSectionParams {
		delete(query, name)
	}

	return vectorContext(e), core.WebsiteVisit{
		Track: websiteTracker(e),
		Allow: func(name string, collection *core.Collection) bool { return allowWebsiteLimit(e, name, collection) },
		Form:  form,
		Host:  e.Request.Host,
		Info: &core.RequestInfo{
			Context: core.RequestInfoContextDefault,
			Method:  http.MethodGet, // also for the HEAD requests and the submitted forms
			Query:   query,
			Headers: info.Headers,
			Body:    map[string]any{},
			Auth:    info.Auth,
			OAuth2:  info.OAuth2,
		},
	}, nil
}

// websiteTracker returns the function that tracks the {% event %} tags (nil if they must be ignored).
func websiteTracker(e *core.RequestEvent) func(name string, properties map[string]any) {
	header := e.Request.Header

	isPrefetch := strings.Contains(header.Get("Sec-Purpose"), "prefetch") || strings.Contains(header.Get("Purpose"), "prefetch")
	config := e.App.Analytics().Config()
	if !config.Enabled || isPrefetch || e.Request.Method == http.MethodHead {
		return nil
	}

	pageURL := *e.Request.URL
	query := pageURL.Query()
	for _, name := range websiteSectionParams {
		query.Del(name)
	}
	pageURL.RawQuery = query.Encode()

	return func(name string, properties map[string]any) {
		err := func() error {
			all := map[string]any{
				"$current_url":    websiteOrigin(e) + pageURL.RequestURI(),
				"$host":           e.Request.Host,
				"$pathname":       e.Request.URL.Path,
				"$referrer":       header.Get("Referer"),
				"$raw_user_agent": header.Get("User-Agent"),
			}
			if config.CaptureIP {
				all["$ip"] = e.RealIP()
			}
			maps.Copy(all, properties)

			var id string
			if e.Auth != nil {
				id = e.Auth.Id
			} else {
				var err error
				if id, err = e.App.Website().GuestId(e.RealIP(), header.Get("User-Agent")); err != nil {
					return err
				}
				all["$process_person_profile"] = false
			}

			return e.App.Analytics().Track(id, name, all)
		}()
		if err != nil {
			e.App.Logger().Warn("Failed to track a website event", "event", name, "error", err)
		}
	}
}
