package core

import (
	"errors"
	"fmt"
	"sync"

	"github.com/lumm2509/pocketbomb/tools/theme"
	"golang.org/x/sync/singleflight"
)

// Website
// -------------------------------------------------------------------
//
// The theme files (see [theme.Files]) are parsed once and kept in memory. Every visit finds the
// template of its path (and the record, if the template has a source) and renders the Liquid files.
//
// There could be many themes but only one of them is published. The others are drafts.
//
// The files are always validated on save. The pages of the published theme are also rendered
// once before being saved, therefore an invalid change never replaces a working website.
//
// The pages have only the records and fields that are accessible with the API rules of the collections.
//
// Where to find everything:
//
//	website_themes.go    library of themes            website_live.go     published theme and its visits
//	website_files.go     files of a theme             website_render.go   render of a single page
//	website_versions.go  history of the files         website_records.go  records accessible by the visitor
//	website_preview.go   previews of the editor       website_forms.go    types of forms and their signature
//	website_media.go     uploaded media               website_auth.go     visitors
//	website_tag_*.go     each capability of the app that is available as a Liquid tag (see [Website.RegisterTag])

// ErrWebsiteTheme wraps the errors caused by the content of the theme files.
var ErrWebsiteTheme = errors.New("invalid website theme")

// Website is the app website service.
type Website struct {
	app  App
	base *BaseApp

	embeds *websiteCache[*embeddedContents] // vectors of the last searched texts
	texts  *websiteCache[websiteText]       // last generated texts
	flight singleflight.Group               // of the texts that are being generated

	previews websitePreviews

	saveMu sync.Mutex // serializes the changes of the themes

	liveMu  sync.RWMutex
	live    *websiteLive // nil if it has to be loaded
	liveErr error

	extensionsMu sync.RWMutex
	tags         []*theme.Tag
	forms        []*WebsiteForm
}

func newWebsite(app *BaseApp) *Website {
	return &Website{
		app:    app,
		base:   app,
		embeds: newWebsiteCache[*embeddedContents](),
		texts:  newWebsiteCache[websiteText](),
	}
}

// Website returns the app website service (theme files and pages).
func (app *BaseApp) Website() *Website {
	return app.website
}

// parse parses and validates the files of a theme.
func (w *Website) parse(files theme.Files) (*theme.Theme, error) {
	if len(files) > theme.MaxFiles {
		return nil, fmt.Errorf("%w: the theme has more than %d files", ErrWebsiteTheme, theme.MaxFiles)
	}
	total := 0
	for _, content := range files {
		total += len(content)
	}
	if total > theme.MaxTotalSize {
		return nil, fmt.Errorf("%w: the theme exceeds the max allowed size of %d bytes", ErrWebsiteTheme, theme.MaxTotalSize)
	}

	result, err := theme.Parse(files, w.appTags()...)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
	}

	return result, nil
}

// -------------------------------------------------------------------

// appTags returns the built-in and the registered tags of the app.
func (w *Website) appTags() []*theme.Tag {
	w.extensionsMu.RLock()
	defer w.extensionsMu.RUnlock()

	tags := []*theme.Tag{
		newWebsiteQueryTag(),
		newWebsitePaginateTag(),
		newWebsiteRecordTag(),
		newWebsiteSearchTag(),
		newWebsiteSimilarTag(),
		newWebsiteLLMTag(),
		newWebsiteEventTag(),
		theme.NewFormTag(w.formTypes(), w.signForm),
	}
	return append(tags, w.tags...)
}

// Tags returns the definition of all Liquid tags available in the themes, except the standard ones.
func (w *Website) Tags() ([]*theme.Tag, error) {
	return theme.Tags(w.appTags()...)
}

// RegisterTag adds a Liquid tag to the themes. The visitor of the page is
// available with [WebsiteVisitFromContext]. It should be called before serving the app.
//
// Example:
//
//	app.Website().RegisterTag(&theme.Tag{
//		Name:     "weather", // {% weather 'Madrid' %}{{ weather.degrees }}
//		Argument: "city",
//		Render: func(call *theme.TagCall) error {
//			degrees, err := findDegrees(call.Context(), fmt.Sprint(call.Argument()))
//			call.SetResult(map[string]any{"degrees": degrees})
//			return err
//		},
//	})
func (w *Website) RegisterTag(tag *theme.Tag) error {
	// also checks that the name isn't already used
	if _, err := theme.Tags(append(w.appTags(), tag)...); err != nil {
		return err
	}

	w.extensionsMu.Lock()
	w.tags = append(w.tags, tag)
	w.extensionsMu.Unlock()

	w.resetLive() // the published theme could use it

	return nil
}
