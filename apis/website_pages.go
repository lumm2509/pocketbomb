package apis

import (
	"database/sql"
	"errors"
	"io/fs"
	"net/http"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// Website is the handler of the website pages (see [core.Website]).
//
// It also handles the submitted forms of the pages (see [websiteForm]).
//
// The files of the optional publicFS have precedence over the pages. If indexFallback is
// true and publicFS has an index.html, it handles all paths by itself (aka. it is a SPA; see [Static]).
//
// It is registered by default as the fallback of the missing routes. The
// API paths and the other non GET requests are always regular JSON 404 errors.
//
// Example:
//
//	router.GET("/{path...}", apis.Website(os.DirFS("./pb_public"), true))
func Website(publicFS fs.FS, indexFallback bool) func(*core.RequestEvent) error {
	var static func(*core.RequestEvent) error
	if publicFS != nil {
		static = Static(publicFS, indexFallback)
	}

	return func(e *core.RequestEvent) error {
		if static != nil && hasPublicFile(publicFS, e.Request.PathValue(StaticWildcardParam), indexFallback) {
			return static(e)
		}

		return websitePage(e)
	}
}

func hasPublicFile(fsys fs.FS, name string, indexFallback bool) bool {
	isFile := func(name string) bool {
		fi, err := fs.Stat(fsys, name)
		return err == nil && !fi.IsDir()
	}

	if indexFallback && isFile(router.IndexPage) {
		return true
	}

	name = strings.TrimPrefix(filepath.ToSlash(filepath.Clean("/"+name)), "/")

	return (name != "" && isFile(name)) || isFile(path.Join(name, router.IndexPage))
}

func websitePage(e *core.RequestEvent) error {
	urlPath := e.Request.URL.Path

	isRead := e.Request.Method == http.MethodGet || e.Request.Method == http.MethodHead
	first, _, _ := strings.Cut(strings.TrimPrefix(urlPath, "/"), "/")
	isReserved := slices.Contains(theme.ReservedSegments, first)

	if e.Request.Method == http.MethodPost && !isReserved && isFormContentType(e) {
		return websiteForm(e)
	}
	if !isRead || (isReserved && first != "assets") {
		return e.NotFoundError("", nil)
	}

	if e.Get(requestEventKeySkipSuccessActivityLog) == nil {
		e.Set(requestEventKeySkipSuccessActivityLog, true)
	}

	if first == "assets" {
		return websiteAsset(e)
	}

	loadWebsiteAuth(e)

	var form *theme.FormState
	if id := e.Request.URL.Query().Get(theme.FormPostedParam); id != "" {
		form = &theme.FormState{Id: id, Success: true}
	}

	return renderWebsitePage(e, http.StatusOK, form)
}

func isFormContentType(e *core.RequestEvent) bool {
	contentType := e.Request.Header.Get("Content-Type")
	return strings.HasPrefix(contentType, "multipart/form-data") || strings.HasPrefix(contentType, "application/x-www-form-urlencoded")
}

// renderWebsitePage sends the page of the request path. The auth state must be already the one
// of the website session (see [loadWebsiteAuth]), aka. the auth tokens are ignored.
func renderWebsitePage(e *core.RequestEvent, status int, form *theme.FormState) error {
	website, urlPath := e.App.Website(), e.Request.URL.Path

	sections, err := websiteSectionsParam(e)
	if err != nil {
		return err
	}
	ctx, visit, err := websiteVisit(e, form)
	if err != nil {
		return err
	}

	header := e.Response.Header()
	header.Add("Vary", "Cookie")
	if e.Auth != nil || status != http.StatusOK || e.Request.Method == http.MethodPost {
		header.Set("Cache-Control", "private, no-store")
	} else {
		header.Set("Cache-Control", "public, no-cache") // aka. always validate the ETag
	}

	if sections != nil {
		return renderWebsiteSections(e, ctx, visit, sections)
	}

	content, err := website.Render(ctx, urlPath, visit)
	if errors.Is(err, sql.ErrNoRows) {
		if trimmed := strings.TrimRight(urlPath, "/"); trimmed != urlPath && trimmed != "" && website.HasPage(ctx, trimmed, visit) {
			target := *e.Request.URL
			target.Path, target.RawPath = safeRedirectPath(trimmed), ""
			return e.Redirect(http.StatusMovedPermanently, target.RequestURI())
		}
		return websiteNotFound(e, visit)
	}
	if err != nil {
		header.Set("Cache-Control", "no-store")
		return e.InternalServerError("Failed to load the page.", err)
	}

	if status != http.StatusOK || e.Request.Method == http.MethodPost {
		return e.HTML(status, content)
	}

	return serveWebsiteContent(e, "text/html; charset=utf-8", content)
}

func serveWebsiteContent(e *core.RequestEvent, contentType string, content string) error {
	e.Response.Header().Set("Content-Type", contentType)
	if e.Auth == nil {
		e.Response.Header().Set("ETag", `"`+theme.Hash(content)[:32]+`"`)
	}

	http.ServeContent(e.Response, e.Request, "", time.Time{}, strings.NewReader(content))

	return nil
}

func websiteAsset(e *core.RequestEvent) error {
	urlPath := e.Request.URL.Path

	asset, err := e.App.Website().Asset(urlPath)
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("", nil)
	}
	if err != nil {
		return e.InternalServerError("Failed to load the file.", err)
	}

	header := e.Response.Header()
	header.Set("ETag", `"`+asset.Hash[:32]+`"`)
	header.Set("Content-Type", theme.ContentType(urlPath))
	// the sandboxed previews have an opaque origin (e.g. for the modules and fonts)
	header.Set("Access-Control-Allow-Origin", "*")

	if version := e.Request.URL.Query().Get("v"); version != "" && strings.HasPrefix(asset.Hash, version) {
		header.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		header.Set("Cache-Control", "public, no-cache") // aka. always validate the ETag
	}

	http.ServeContent(e.Response, e.Request, "", time.Time{}, strings.NewReader(asset.Content))

	return nil
}

func websiteNotFound(e *core.RequestEvent, visit core.WebsiteVisit) error {
	accept := e.Request.Header.Get("Accept")
	if strings.Contains(accept, "application/json") && !strings.Contains(accept, "text/html") {
		return e.NotFoundError("", nil)
	}

	content, err := e.App.Website().RenderNotFound(e.Request.Context(), e.Request.URL.Path, visit)
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("", err)
	}
	if err != nil {
		return e.InternalServerError("Failed to load the page.", err)
	}

	return e.HTML(http.StatusNotFound, content)
}
