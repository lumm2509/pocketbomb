package apis

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// Section rendering
// -------------------------------------------------------------------
//
// It is how the JS of the themes updates a part of a page: it never reads the records, it asks for the final
// HTML of some sections of any page url, with the same context and access of the page.
//
//	GET  /products?page=2&section_id=main    -> HTML
//	GET  /products?page=2&sections=main,cart -> {"main": "<div...", "cart": null}
//	POST /products?sections=main             -> submits a form and returns the updated sections

type websiteSections struct {
	ids    []string
	single bool // aka. as HTML instead of JSON
}

// websiteSectionsParam returns the requested sections (nil for the whole page).
func websiteSectionsParam(e *core.RequestEvent) (*websiteSections, error) {
	query := e.Request.URL.Query()

	result := &websiteSections{}
	if query.Has(theme.SectionParam) {
		result.single = true
		result.ids = []string{query.Get(theme.SectionParam)}
	} else if query.Has(theme.SectionsParam) || query.Has(theme.SectionsListParam) {
		for _, value := range append(query[theme.SectionsParam], query[theme.SectionsListParam]...) {
			for _, id := range strings.Split(value, ",") {
				if id = strings.TrimSpace(id); id != "" && !slices.Contains(result.ids, id) {
					result.ids = append(result.ids, id)
				}
			}
		}
	} else {
		return nil, nil
	}

	if len(result.ids) == 0 || len(result.ids) > theme.MaxSections || slices.ContainsFunc(result.ids, func(id string) bool { return !theme.IsSectionId(id) }) {
		return nil, e.BadRequestError("Invalid sections.", nil)
	}

	return result, nil
}

func renderWebsiteSections(e *core.RequestEvent, ctx context.Context, visit core.WebsiteVisit, sections *websiteSections) error {
	result, err := e.App.Website().RenderSections(ctx, e.Request.URL.Path, visit, sections.ids)
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("", err)
	}
	if err != nil {
		e.Response.Header().Set("Cache-Control", "no-store")
		return e.InternalServerError("Failed to load the sections.", err)
	}

	if sections.single {
		content := result[sections.ids[0]]
		if content == nil {
			return e.NotFoundError("", nil)
		}
		return serveWebsiteContent(e, "text/html; charset=utf-8", *content)
	}

	raw, err := json.Marshal(result)
	if err != nil {
		return e.InternalServerError("", err)
	}

	return serveWebsiteContent(e, "application/json", string(raw))
}

// websiteFormResult is the response of the forms submitted with some sections to update.
type websiteFormResult struct {
	Success bool              `json:"success"`
	Id      string            `json:"id"` // of the record
	Message string            `json:"message"`
	Errors  map[string]string `json:"errors"`

	// Redirect is the "return_to" of the form (if any).
	Redirect string `json:"redirect"`

	Sections map[string]*string `json:"sections"`
}

// sendWebsiteFormResult renders the sections after the changes of the
// form, therefore their errors don't affect the response status.
func sendWebsiteFormResult(e *core.WebsiteFormEvent, status int, redirect string, sections *websiteSections) error {
	loadWebsiteAuth(e.RequestEvent) // e.g. after a sign out or a change of the user

	result := websiteFormResult{
		Success: e.State.Success, Id: e.RecordId, Message: e.State.Message, Errors: e.State.Errors, Redirect: redirect,
	}
	if result.Errors == nil {
		result.Errors = map[string]string{}
	}

	ctx, visit, err := websiteVisit(e.RequestEvent, e.State)
	if err == nil {
		result.Sections, err = e.App.Website().RenderSections(ctx, e.Request.URL.Path, visit, sections.ids)
	}
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) { // e.g. it was the page of the deleted record
			e.App.Logger().Warn("Failed to render the sections of a website form", "error", err)
		}
		result.Sections = map[string]*string{}
		for _, id := range sections.ids {
			result.Sections[id] = nil
		}
	}

	return e.JSON(status, result)
}
