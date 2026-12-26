package core

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

const websiteRenderTimeout = 5 * time.Second

// Paid capabilities that are limited for each visitor, see [WebsiteVisit.Allow].
const (
	WebsiteLimitSearch = "search" // searches by meaning (the next ones are by text)
	WebsiteLimitLLM    = "llm"    // generated texts
)

// WebsiteVisit is the data of a single visit.
type WebsiteVisit struct {
	// Info is the request data used by the API rules (nil for a guest). Only the records
	// and fields that are accessible with it are available in the page.
	Info *RequestInfo

	// Form is the result of the submitted form (if any).
	Form *theme.FormState

	// Host is the host of the request.
	Host string

	// Allow reports whether the visitor can use a paid capability once more (nil for never). The collection is optional.
	Allow func(limit string, collection *Collection) bool

	// Track sends an analytics event of the visitor (nil to ignore them).
	Track func(name string, properties map[string]any)

	// IsCheck indicates that it isn't a real visit, but the check of a changed theme or a preview.
	//
	// The render must fail with the first error (aka. there is someone to report it to) and it must not have
	// side effects nor use the paid capabilities.
	IsCheck bool
}

func (v *WebsiteVisit) allows(limit string, collection *Collection) bool {
	return v.Allow != nil && v.Allow(limit, collection)
}

type websiteRenderKey struct{}

// WebsiteVisitFromContext returns the visit of the page that is
// being rendered, from the context of a [theme.TagCall] (nil if there isn't any).
func WebsiteVisitFromContext(ctx context.Context) *WebsiteVisit {
	if r, _ := ctx.Value(websiteRenderKey{}).(*websiteRender); r != nil {
		return &r.visit
	}
	return nil
}

// websiteRenderOf returns the render of the page of a built-in tag.
func websiteRenderOf(call *theme.TagCall) *websiteRender {
	return call.Context().Value(websiteRenderKey{}).(*websiteRender)
}

// websiteRender is the state of a single page render.
type websiteRender struct {
	website  *Website
	ctx      context.Context
	deadline *websiteDeadline
	theme    *theme.Theme
	visit    WebsiteVisit
	preview  bool
	warn     func(message string)

	lists map[string]*websiteList // see [websiteRender.cached]

	totalTexts, totalEvents int // see their tags
}

// newRender returns a new render. The cancel function must be always called.
func (w *Website) newRender(ctx context.Context, parsed *theme.Theme, visit WebsiteVisit) (*websiteRender, context.CancelFunc) {
	if visit.Info == nil {
		visit.Info = newWebsiteGuestInfo()
	}

	r := &websiteRender{
		website:  w,
		deadline: newWebsiteDeadline(ctx, websiteRenderTimeout),
		theme:    parsed,
		visit:    visit,
		warn:     func(string) {},
		lists:    map[string]*websiteList{},
	}
	r.ctx = context.WithValue(r.deadline.ctx, websiteRenderKey{}, r)

	return r, r.deadline.stop
}

func newWebsiteGuestInfo() *RequestInfo {
	return &RequestInfo{
		Context: RequestInfoContextDefault,
		Method:  "GET",
		Query:   map[string]string{},
		Headers: map[string]string{},
		Body:    map[string]any{},
	}
}

// report handles an error that shouldn't break a real visit, e.g. because the collection isn't public anymore.
func (r *websiteRender) report(err error) error {
	if err == nil || r.visit.IsCheck || r.ctx.Err() != nil {
		return err
	}
	r.warn(err.Error())
	return nil
}

// match returns the template of the path, with its record if it has a source.
func (r *websiteRender) match(path string) (*theme.Template, map[string]any, error) {
	for _, tpl := range r.theme.Templates() {
		if tpl.Source == nil {
			if tpl.Match(path) != nil {
				return tpl, nil, nil
			}
			continue
		}

		record, err := r.matchRecord(tpl, path)
		if err != nil {
			if r.ctx.Err() != nil {
				return nil, nil, err
			}
			// e.g. the collection isn't public anymore
			r.warn(fmt.Sprintf("templates/%s.json: %s", tpl.FileName, err.Error()))
			continue
		}
		if record != nil {
			return tpl, record, nil
		}
	}

	return nil, nil, sql.ErrNoRows
}

func (r *websiteRender) render(tpl *theme.Template, path string, record map[string]any) (string, error) {
	page, err := r.page(path, record)
	if err != nil {
		return "", err
	}
	return r.theme.Render(r.ctx, tpl, page)
}

func (r *websiteRender) page(path string, record map[string]any) (*theme.Page, error) {
	settings := r.website.app.Settings()

	user, err := r.user()
	if err != nil {
		return nil, err
	}

	loginURL := WebsiteLoginPath + "?return_to=" + url.QueryEscape(path)

	return &theme.Page{
		Path:  path,
		Host:  r.visit.Host,
		Query: r.visit.Info.Query,
		Site: map[string]any{
			"name": settings.Meta.AppName,
			"url":  strings.TrimRight(settings.Meta.AppURL, "/"),
		},
		Routes: map[string]any{
			"login_url":    loginURL,
			"register_url": loginURL + "&register=1",
		},
		Record:      record,
		User:        user,
		Form:        r.visit.Form,
		Collections: r.website.collectionNames,
		Records:     r.records,
		Preview:     r.preview,
	}, nil
}

// -------------------------------------------------------------------

// check renders the templates with the provided names (nil for all) to report the errors that
// don't depend on the visitor, e.g. a missing collection. Only the first record of each source is used.
func (w *Website) check(ctx context.Context, parsed *theme.Theme, names map[string]struct{}) (*WebsiteBuild, error) {
	build := &WebsiteBuild{Warnings: []string{}}

	for _, tpl := range parsed.Templates() {
		if _, ok := names[tpl.FileName]; names != nil && !ok {
			continue
		}
		if err := w.checkTemplate(ctx, parsed, tpl, build); err != nil {
			return nil, fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
		}
	}

	return build, nil
}

func (w *Website) checkTemplate(ctx context.Context, parsed *theme.Theme, tpl *theme.Template, build *WebsiteBuild) error {
	r, cancel := w.newRender(ctx, parsed, WebsiteVisit{IsCheck: true})
	defer cancel()
	r.warn = func(message string) {
		if len(build.Warnings) < websiteMaxWarnings {
			build.Warnings = append(build.Warnings, message)
		}
	}

	path := tpl.Route
	var record map[string]any

	if tpl.Source != nil {
		var err error
		if record, err = r.sourceRecord(tpl, ""); err != nil {
			return fmt.Errorf("templates/%s.json: %w", tpl.FileName, err)
		}
		if record != nil {
			if path, err = tpl.Path(record); err != nil {
				r.warn(fmt.Sprintf("templates/%s.json: record %v doesn't have a page: %s", tpl.FileName, record["id"], err.Error()))
				path = tpl.Route
			} else if _, err := r.matchRecord(tpl, path); err != nil {
				return fmt.Errorf("templates/%s.json: the route fields can't be used to find the records: %w", tpl.FileName, err)
			}
		}
	}

	_, err := r.render(tpl, path, record)

	return err
}

// -------------------------------------------------------------------

// websiteDeadline is a time limit that can be paused, e.g. while a text is being generated.
type websiteDeadline struct {
	ctx     context.Context
	cancel  context.CancelFunc
	timer   *time.Timer
	started time.Time
	left    time.Duration
}

func newWebsiteDeadline(ctx context.Context, timeout time.Duration) *websiteDeadline {
	d := &websiteDeadline{started: time.Now(), left: timeout}
	d.ctx, d.cancel = context.WithCancel(ctx)
	d.timer = time.AfterFunc(timeout, d.cancel)
	return d
}

func (d *websiteDeadline) pause() {
	d.timer.Stop()
	d.left -= time.Since(d.started)
}

func (d *websiteDeadline) resume() {
	d.started = time.Now()
	d.timer.Reset(max(d.left, 0))
}

func (d *websiteDeadline) stop() {
	d.timer.Stop()
	d.cancel()
}
