package core

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"sync"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websiteMaxWarnings is the limit of the warnings of a published theme, and of the ones of a save.
const websiteMaxWarnings = 100

// WebsiteAsset is a public "/assets/*" file.
type WebsiteAsset struct {
	Content string
	Hash    string
}

// websiteLive is the parsed published theme. It is shared by all visits.
type websiteLive struct {
	theme  *theme.Theme
	assets map[string]*WebsiteAsset

	// warned are the already logged warnings (to not repeat them on every visit)
	warnedMu sync.Mutex
	warned   map[string]struct{}
}

func (l *websiteLive) warn(app App, message string) {
	l.warnedMu.Lock()
	_, isLogged := l.warned[message]
	isLogged = isLogged || len(l.warned) >= websiteMaxWarnings
	if !isLogged {
		l.warned[message] = struct{}{}
	}
	l.warnedMu.Unlock()

	if !isLogged {
		app.Logger().Warn("Website warning", slog.String("warning", message))
	}
}

// loadLive returns the published theme, that is parsed only after a change.
func (w *Website) loadLive() (*websiteLive, error) {
	w.liveMu.RLock()
	live, err := w.live, w.liveErr
	w.liveMu.RUnlock()
	if live != nil || err != nil {
		return live, err
	}

	// note: the files are read with the lock, otherwise an older state could be stored after a reset
	w.liveMu.Lock()
	defer w.liveMu.Unlock()

	if w.live != nil || w.liveErr != nil {
		return w.live, w.liveErr
	}

	parsed, err := w.Theme("", nil)
	if err != nil {
		if errors.Is(err, ErrWebsiteTheme) {
			w.liveErr = err // it will fail until the files are changed
		}
		return nil, err
	}

	live = &websiteLive{theme: parsed, assets: make(map[string]*WebsiteAsset, len(parsed.Assets)), warned: map[string]struct{}{}}
	for path, content := range parsed.Assets {
		live.assets[path] = &WebsiteAsset{Content: content, Hash: theme.Hash(content)}
	}
	w.live = live

	return live, nil
}

// resetLive must be called after each change of the published theme.
func (w *Website) resetLive() {
	w.liveMu.Lock()
	defer w.liveMu.Unlock()

	w.live, w.liveErr = nil, nil
}

// Asset returns a file of the published theme by its public path, e.g. "/assets/theme.css".
//
// It returns [sql.ErrNoRows] if it doesn't exist.
func (w *Website) Asset(path string) (*WebsiteAsset, error) {
	live, err := w.loadLive()
	if err != nil {
		return nil, err
	}
	if asset := live.assets[path]; asset != nil {
		return asset, nil
	}
	return nil, sql.ErrNoRows
}

// visit returns the render of a page of the published theme. The cancel function must be always called.
func (w *Website) visit(ctx context.Context, visit WebsiteVisit) (*websiteRender, context.CancelFunc, error) {
	live, err := w.loadLive()
	if err != nil {
		return nil, nil, err
	}

	r, cancel := w.newRender(ctx, live.theme, visit)
	r.warn = func(message string) { live.warn(w.app, message) }

	return r, cancel, nil
}

// Render returns the HTML of the page with the provided path.
//
// It returns [sql.ErrNoRows] if there is no such page.
func (w *Website) Render(ctx context.Context, path string, visit WebsiteVisit) (string, error) {
	r, cancel, err := w.visit(ctx, visit)
	if err != nil {
		return "", err
	}
	defer cancel()

	tpl, record, err := r.match(path)
	if err != nil {
		return "", err
	}

	return r.render(tpl, path, record)
}

// RenderSections returns the HTML of some sections of the page with the provided path (see
// [theme.Theme.RenderSection]). The ones that are missing or that fail to render are nil.
//
// It returns [sql.ErrNoRows] if there is no such page.
func (w *Website) RenderSections(ctx context.Context, path string, visit WebsiteVisit, ids []string) (map[string]*string, error) {
	r, cancel, err := w.visit(ctx, visit)
	if err != nil {
		return nil, err
	}
	defer cancel()

	tpl, record, err := r.match(path)
	if err != nil {
		return nil, err
	}
	page, err := r.page(path, record)
	if err != nil {
		return nil, err
	}

	result := make(map[string]*string, len(ids))
	for _, id := range ids {
		result[id] = nil
		content, err := r.theme.RenderSection(r.ctx, tpl, page, id)
		if err == nil {
			result[id] = &content
		} else if !errors.Is(err, theme.ErrMissingSection) {
			r.warn(err.Error())
		}
	}

	return result, nil
}

// RenderNotFound returns the HTML of the 404 page ([sql.ErrNoRows] if the theme doesn't have it).
func (w *Website) RenderNotFound(ctx context.Context, path string, visit WebsiteVisit) (string, error) {
	r, cancel, err := w.visit(ctx, visit)
	if err != nil {
		return "", err
	}
	defer cancel()

	tpl := r.theme.Template(theme.NotFoundTemplate)
	if tpl == nil {
		return "", sql.ErrNoRows
	}

	return r.render(tpl, path, nil)
}

// HasPage reports whether there is a page with the provided path.
func (w *Website) HasPage(ctx context.Context, path string, visit WebsiteVisit) bool {
	r, cancel, err := w.visit(ctx, visit)
	if err != nil {
		return false
	}
	defer cancel()

	_, _, err = r.match(path)

	return err == nil
}

// TemplatePath returns the path of the page of a published template
// (of its first record if it has a source), or an empty string if there isn't any.
func (w *Website) TemplatePath(ctx context.Context, name string) string {
	r, cancel, err := w.visit(ctx, WebsiteVisit{})
	if err != nil {
		return ""
	}
	defer cancel()

	tpl := r.theme.Template(name)
	if tpl == nil || tpl.FileName == theme.NotFoundTemplate {
		return ""
	}
	if tpl.Source == nil {
		return tpl.Route
	}

	record, err := r.sourceRecord(tpl, "")
	if err != nil || record == nil {
		return ""
	}
	path, _ := tpl.Path(record)

	return path
}
