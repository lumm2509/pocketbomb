package core

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"
)

const (
	// WebsitePreviewPath is the url prefix of the previews.
	WebsitePreviewPath = "/api/website/preview/"

	websitePreviewsLimit = 50
	websitePreviewTTL    = 2 * time.Minute
)

// Preview renders a single page with the provided unsaved changes and
// returns the id of its short-lived preview (see [Website.FindPreview]).
//
// If template is empty, the home page is used, or the 404 one if there is no home page.
// If recordId is empty, the first record of the template source is used.
func (w *Website) Preview(ctx context.Context, themeId string, changes map[string]*string, template string, recordId string, user *Record) (string, error) {
	parsed, err := w.Theme(themeId, changes)
	if err != nil {
		return "", err
	}

	if template == "" {
		template = "index"
		if parsed.Template(template) == nil {
			template = "404"
		}
	}
	tpl := parsed.Template(template)
	if tpl == nil {
		return "", fmt.Errorf("%w: missing template %q", ErrWebsiteTheme, template)
	}

	visit := WebsiteVisit{IsCheck: true}
	if user != nil {
		visit.Info = newWebsiteGuestInfo()
		visit.Info.Auth = user
	}
	r, cancel := w.newRender(ctx, parsed, visit)
	defer cancel()
	r.preview = true

	path := tpl.Route
	var record map[string]any
	if tpl.Source != nil {
		record, err = r.sourceRecord(tpl, recordId)
		if err != nil {
			return "", fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
		}
		if record != nil {
			path, _ = tpl.Path(record)
		}
	}

	content, err := r.render(tpl, path, record)
	if err != nil {
		return "", fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
	}

	id := GenerateDefaultRandomId() + GenerateDefaultRandomId()

	// the public /assets/* files are the ones of the published theme
	assetsURL := WebsitePreviewPath + id + "/assets/"
	content = strings.NewReplacer(`"/assets/`, `"`+assetsURL, `'/assets/`, `'`+assetsURL, `(/assets/`, `(`+assetsURL).Replace(content)

	w.previews.add(id, websitePreview{content: content, assets: parsed.Assets})

	return id, nil
}

// FindPreview returns the content of a not expired preview or, if the path isn't empty, of one of its "/assets/*" files.
func (w *Website) FindPreview(id string, path string) (string, bool) {
	preview, ok := w.previews.find(id)
	if ok && path != "" {
		content, ok := preview.assets[path]
		return content, ok
	}
	return preview.content, ok
}

// -------------------------------------------------------------------

type websitePreview struct {
	content string
	assets  map[string]string
	expires time.Time
}

// websitePreviews keeps the last previews in memory.
type websitePreviews struct {
	mu    sync.Mutex
	items map[string]websitePreview
}

func (c *websitePreviews) find(id string) (websitePreview, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	preview, ok := c.items[id]
	if !ok || preview.expires.Before(time.Now()) {
		return websitePreview{}, false
	}
	return preview, true
}

func (c *websitePreviews) add(id string, preview websitePreview) {
	c.mu.Lock()
	defer c.mu.Unlock()

	now := time.Now()
	oldestId := ""
	for k, p := range c.items {
		if p.expires.Before(now) {
			delete(c.items, k)
		} else if oldestId == "" || p.expires.Before(c.items[oldestId].expires) {
			oldestId = k
		}
	}
	if len(c.items) >= websitePreviewsLimit {
		delete(c.items, oldestId)
	}

	// share the memory of the same assets
	for _, p := range c.items {
		for path, asset := range p.assets {
			if preview.assets[path] == asset {
				preview.assets[path] = asset
			}
		}
	}

	if c.items == nil {
		c.items = map[string]websitePreview{}
	}
	preview.expires = now.Add(websitePreviewTTL)
	c.items[id] = preview
}
