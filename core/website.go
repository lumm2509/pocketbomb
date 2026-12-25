package core

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/routine"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
	"golang.org/x/sync/errgroup"
)

// Website
// -------------------------------------------------------------------
//
// The theme files (see [theme.Files]) are compiled on save to plain HTML, CSS and JS. The visits only
// receive the compiled files and never execute Liquid. The templates with a records source generate a page
// for each record and they are compiled again, in the background, when a record that they use changes.
//
// There could be many themes but only one of them is published. The others are drafts: their files
// are validated on save and compiled only when they are published.
//
// The compiled files are stored by their content hash in the app filesystem and the pages table has the
// current hash of each path, therefore a build is published (or not) at once with a single transaction.
//
// The pages are public, hence they are always compiled as a guest: only the records and
// fields that are accessible with the collections API rules without authentication are used.

const (
	WebsiteThemesTableName = "_websiteThemes"
	WebsiteFilesTableName  = "_websiteFiles"
	WebsiteBlobsTableName  = "_websiteBlobs"
	WebsitePagesTableName  = "_websitePages"
	WebsiteDepsTableName   = "_websiteDeps"

	// WebsiteNotFoundPath is the pages table path of the 404 page.
	WebsiteNotFoundPath = "404"

	// WebsitePreviewPath is the url prefix of the previews.
	WebsitePreviewPath = "/api/website/preview/"

	websiteStoragePrefix = "_website/"
	websiteAssetTemplate = "@asset"
	websiteRenderTimeout = 5 * time.Second
	websiteRebuildDelay  = 300 * time.Millisecond
	websiteMaxCacheSize  = 64 << 20
	websitePreviewsLimit = 50
	websitePreviewTTL    = 2 * time.Minute
)

// ErrWebsiteTheme wraps the errors caused by the content of the theme files.
var ErrWebsiteTheme = errors.New("invalid website theme")

// ErrWebsiteConflict is returned when a file was changed since it was read (see [Website.Save]).
var ErrWebsiteConflict = errors.New("the file was changed by someone else")

// WebsiteFile is a single file of a theme.
type WebsiteFile struct {
	Path    string `db:"path" json:"path"`
	Hash    string `db:"hash" json:"hash"`
	Content string `db:"content" json:"content"`
	Size    int    `db:"-" json:"size"`

	// IsBinary indicates that it is an image or a font.
	IsBinary bool `db:"-" json:"isBinary"`

	// IsDefault indicates that it is the unchanged file of the embedded default theme.
	IsDefault bool `db:"-" json:"isDefault"`

	// HasDefault indicates that deleting the file restores the one of the embedded default theme.
	HasDefault bool `db:"-" json:"hasDefault"`

	// IsContent indicates that the file can't add code to the pages.
	IsContent bool `db:"-" json:"isContent"`
}

// WebsitePage is the index entry of a single compiled page or asset.
type WebsitePage struct {
	Path     string `db:"path" json:"path"`
	Hash     string `db:"hash" json:"hash"`
	Template string `db:"template" json:"template"`
	RecordId string `db:"recordId" json:"recordId"`
}

// IsAsset reports whether the entry is an "/assets/*" file.
func (p *WebsitePage) IsAsset() bool {
	return p.Template == websiteAssetTemplate
}

// WebsiteBuild is the result of a website compilation.
type WebsiteBuild struct {
	Pages    int      `json:"pages"`
	Warnings []string `json:"warnings"`
}

func (b *WebsiteBuild) warn(format string, args ...any) {
	if len(b.Warnings) < 100 {
		b.Warnings = append(b.Warnings, fmt.Sprintf(format, args...))
	}
}

// Website is the app website service.
type Website struct {
	app App

	buildMu sync.Mutex // serializes the builds

	pendingMu    sync.Mutex
	started      bool
	timer        *time.Timer
	pending      map[string]map[string]struct{} // collection id -> record ids
	pendingAll   bool
	pendingForce bool

	cacheMu   sync.RWMutex
	cache     map[string][]byte // by content hash, aka. the items never become stale
	cacheSize int

	previewsMu sync.Mutex
	previews   map[string]websitePreview
}

type websitePreview struct {
	content string
	assets  map[string]string
	expires time.Time
}

func newWebsite(app App) *Website {
	return &Website{
		app:      app,
		pending:  map[string]map[string]struct{}{},
		cache:    map[string][]byte{},
		previews: map[string]websitePreview{},
	}
}

// Website returns the app website service (theme files and the compiled pages).
func (app *BaseApp) Website() *Website {
	return app.website
}

// Files returns all files of a theme (an empty id for the published one).
//
// The themes based on the embedded default one have also its files that weren't changed.
func (w *Website) Files(themeId string) ([]*WebsiteFile, error) {
	current, err := w.FindTheme(themeId)
	if err != nil {
		return nil, err
	}

	saved := []*WebsiteFile{}
	err = w.app.DB().Select("f.path", "f.hash", "b.content").
		From(WebsiteFilesTableName+" f").
		InnerJoin(WebsiteBlobsTableName+" b", dbx.NewExp("[[b.hash]] = [[f.hash]]")).
		Where(dbx.HashExp{"f.theme": current.Id}).All(&saved)
	if err != nil {
		return nil, err
	}

	files := map[string]*WebsiteFile{}
	for path, content := range current.baseFiles() {
		files[path] = &WebsiteFile{Path: path, Hash: theme.Hash(content), Content: content, IsDefault: true, HasDefault: true}
	}
	for _, file := range saved {
		file.HasDefault = files[file.Path] != nil
		files[file.Path] = file
	}

	result := slices.SortedFunc(maps.Values(files), func(a, b *WebsiteFile) int { return strings.Compare(a.Path, b.Path) })
	for _, file := range result {
		file.Size = len(file.Content)
		file.IsBinary = theme.IsBinaryPath(file.Path)
		file.IsContent = theme.IsContentPath(file.Path)
	}

	return result, nil
}

// Theme parses a theme (an empty id for the published one) with the provided unsaved
// changes (a nil content deletes the file, aka. restores the default one if any).
func (w *Website) Theme(themeId string, changes map[string]*string) (*theme.Theme, error) {
	current, err := w.FindTheme(themeId)
	if err != nil {
		return nil, err
	}
	saved, err := w.Files(current.Id)
	if err != nil {
		return nil, err
	}

	files := theme.Files{}
	for _, file := range saved {
		files[file.Path] = file.Content
	}

	var defaults theme.Files
	for path, content := range changes {
		if content != nil {
			files[path] = *content
			continue
		}
		if defaults == nil {
			defaults = current.baseFiles()
		}
		if original, ok := defaults[path]; ok {
			files[path] = original
		} else {
			delete(files, path)
		}
	}

	return parseWebsiteTheme(files)
}

func parseWebsiteTheme(files theme.Files) (*theme.Theme, error) {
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

	result, err := theme.Parse(files)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
	}

	return result, nil
}

// Save validates and stores the changed files of a theme (an empty id for the published one).
//
// The published theme is also compiled and, only if everything is valid, its new pages are published.
//
// The optional expected argument maps the changed paths to the hash of the content on which the change is based
// (empty for the new files). [ErrWebsiteConflict] is returned if any of them isn't the current one.
func (w *Website) Save(ctx context.Context, themeId string, changes map[string]*string, expected map[string]string) (*WebsiteBuild, error) {
	w.buildMu.Lock()
	defer w.buildMu.Unlock()

	current, err := w.FindTheme(themeId)
	if err != nil {
		return nil, err
	}

	if len(expected) > 0 {
		files, err := w.Files(current.Id)
		if err != nil {
			return nil, err
		}
		hashes := map[string]string{}
		for _, file := range files {
			hashes[file.Path] = file.Hash
		}
		for _, path := range slices.Sorted(maps.Keys(changes)) {
			if hash, ok := expected[path]; ok && hash != hashes[path] {
				return nil, fmt.Errorf("%w: %s", ErrWebsiteConflict, path)
			}
		}
	}

	parsed, err := w.Theme(current.Id, changes)
	if err != nil {
		return nil, err
	}

	save := func(txApp App) error { return saveWebsiteFiles(txApp, current.Id, changes) }

	if !current.Published {
		return &WebsiteBuild{Warnings: []string{}}, w.app.RunInTransaction(save)
	}

	b := w.newBuild(ctx, parsed)
	b.strict = true

	previous, err := w.Theme(current.Id, nil)
	if err != nil {
		previous = nil // e.g. to be able to fix it
	}

	// a page change can't affect the others, except for the links to the record pages
	for path := range changes {
		name, isTemplate := strings.CutPrefix(path, "templates/")
		if !isTemplate || previous == nil || hasRecordLinks(previous, parsed, strings.TrimSuffix(name, ".json")) {
			b.scope = nil
			break
		}
		if b.scope == nil {
			b.scope = map[string]map[string]struct{}{}
		}
		b.scope[strings.TrimSuffix(name, ".json")] = nil
	}

	return b.run(save)
}

// hasRecordLinks reports whether a template change could move the pages of the records.
func hasRecordLinks(previous *theme.Theme, current *theme.Theme, name string) bool {
	old, tpl := previous.Template(name), current.Template(name)
	isOld, isNew := old != nil && old.Source != nil, tpl != nil && tpl.Source != nil
	if !isOld || !isNew {
		return isOld || isNew
	}
	return old.Route != tpl.Route || *old.Source != *tpl.Source
}

// Rebuild compiles again all pages of the published theme.
func (w *Website) Rebuild(ctx context.Context) (*WebsiteBuild, error) {
	return w.rebuild(ctx, nil, false)
}

func (w *Website) rebuild(ctx context.Context, scope map[string]map[string]struct{}, force bool) (*WebsiteBuild, error) {
	w.buildMu.Lock()
	defer w.buildMu.Unlock()

	parsed, err := w.Theme("", nil)
	if err != nil {
		return nil, err
	}

	b := w.newBuild(ctx, parsed)
	b.scope = scope
	b.force = force

	return b.run(nil)
}

// Preview compiles a single page with the provided unsaved changes and
// returns the id of its short-lived preview (see [Website.FindPreview]).
//
// If template is empty, the home page is used, or the 404 one if there is no home page.
// If recordId is empty, the first record of the template source is used.
func (w *Website) Preview(ctx context.Context, themeId string, changes map[string]*string, template string, recordId string) (string, error) {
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

	b := w.newBuild(ctx, parsed)
	b.strict = true
	b.preview = true

	var record map[string]any
	if tpl.Source != nil {
		var ids []string
		if recordId != "" {
			ids = []string{recordId}
		}
		records, err := b.sourceRecords(tpl, ids, 1, 1)
		if err != nil {
			return "", fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
		}
		if len(records) > 0 {
			record = records[0]
		}
	}

	path := tpl.Route
	if record != nil {
		path, _ = tpl.Path(record)
	}

	content, err := b.render(tpl, path, record)
	if err != nil {
		return "", fmt.Errorf("%w: %w", ErrWebsiteTheme, err)
	}

	id := GenerateDefaultRandomId() + GenerateDefaultRandomId()

	// the public /assets/* files are the ones of the published theme
	assetsURL := WebsitePreviewPath + id + "/assets/"
	content = strings.NewReplacer(`"/assets/`, `"`+assetsURL, `'/assets/`, `'`+assetsURL, `(/assets/`, `(`+assetsURL).Replace(content)

	now := time.Now()

	w.previewsMu.Lock()
	defer w.previewsMu.Unlock()

	oldestId := ""
	for k, p := range w.previews {
		if p.expires.Before(now) {
			delete(w.previews, k)
		} else if oldestId == "" || p.expires.Before(w.previews[oldestId].expires) {
			oldestId = k
		}
	}
	if len(w.previews) >= websitePreviewsLimit {
		delete(w.previews, oldestId)
	}
	for _, p := range w.previews {
		for path, asset := range p.assets {
			if parsed.Assets[path] == asset {
				parsed.Assets[path] = asset // share the memory
			}
		}
	}
	w.previews[id] = websitePreview{content: content, assets: parsed.Assets, expires: now.Add(websitePreviewTTL)}

	return id, nil
}

// FindPreview returns the content of a not expired preview or, if the path isn't empty, of one of its "/assets/*" files.
func (w *Website) FindPreview(id string, path string) (string, bool) {
	w.previewsMu.Lock()
	defer w.previewsMu.Unlock()

	p, ok := w.previews[id]
	if !ok || p.expires.Before(time.Now()) {
		return "", false
	}
	if path != "" {
		content, ok := p.assets[path]
		return content, ok
	}

	return p.content, true
}

// Pages returns the index entries of the compiled pages of a template.
func (w *Website) Pages(template string, limit int) ([]*WebsitePage, error) {
	result := []*WebsitePage{}
	err := w.app.DB().Select("*").From(WebsitePagesTableName).
		Where(dbx.HashExp{"template": template}).
		OrderBy("path").Limit(int64(limit)).All(&result)

	return result, err
}

// Find returns the compiled page or asset of the provided path with its content.
func (w *Website) Find(path string) (*WebsitePage, []byte, error) {
	// a second attempt because the previous content could be
	// deleted between the reads if a new build was just published
	for attempt := 0; ; attempt++ {
		page := &WebsitePage{}
		err := w.app.DB().Select("*").From(WebsitePagesTableName).Where(dbx.HashExp{"path": path}).Limit(1).One(page)
		if err != nil {
			return nil, nil, err
		}

		content, err := w.content(page.Hash)
		if err == nil {
			return page, content, nil
		}

		if attempt > 0 {
			// e.g. the storage was changed or it wasn't part of the restored backup
			w.schedule(func() { w.pendingAll, w.pendingForce = true, true })
			return nil, nil, fmt.Errorf("failed to read the compiled page %q: %w", path, err)
		}
	}
}

func (w *Website) content(hash string) ([]byte, error) {
	w.cacheMu.RLock()
	content, ok := w.cache[hash]
	w.cacheMu.RUnlock()
	if ok {
		return content, nil
	}

	fsys, err := w.app.NewFilesystem()
	if err != nil {
		return nil, err
	}
	defer fsys.Close()

	r, err := fsys.GetReader(websiteFileKey(hash))
	if err != nil {
		return nil, err
	}
	defer r.Close()

	content, err = io.ReadAll(r)
	if err != nil {
		return nil, err
	}

	w.cacheMu.Lock()
	defer w.cacheMu.Unlock()

	if w.cacheSize+len(content) > websiteMaxCacheSize {
		w.cache = map[string][]byte{}
		w.cacheSize = 0
	}
	if _, ok := w.cache[hash]; !ok {
		w.cache[hash] = content
		w.cacheSize += len(content)
	}

	return content, nil
}

func websiteFileKey(hash string) string {
	return websiteStoragePrefix + hash[:2] + "/" + hash
}

// Start compiles the website and keeps it in sync with the records changes.
//
// It is called when the web server starts, aka. the console commands don't compile anything.
func (w *Website) Start() {
	w.pendingMu.Lock()
	w.started = true
	w.pendingMu.Unlock()

	// always because the records could be changed while the server was stopped
	// (the unchanged pages aren't written again)
	w.schedule(func() { w.pendingAll = true })
}

func (w *Website) schedule(change func()) {
	w.pendingMu.Lock()
	defer w.pendingMu.Unlock()

	if !w.started {
		return
	}

	change()

	if w.timer == nil {
		w.timer = time.AfterFunc(websiteRebuildDelay, func() {
			_ = routine.SafeWrap(func() error { w.flush(); return nil })()
		})
	}
}

func (w *Website) stop() {
	w.pendingMu.Lock()
	w.started = false
	if w.timer != nil {
		w.timer.Stop()
		w.timer = nil
	}
	w.pendingMu.Unlock()

	// wait for the current build
	w.buildMu.Lock()
	defer w.buildMu.Unlock()
}

// flush compiles the pages affected by the pending changes.
func (w *Website) flush() {
	w.pendingMu.Lock()
	pending, all, force := w.pending, w.pendingAll, w.pendingForce
	w.pending, w.pendingAll, w.pendingForce, w.timer = map[string]map[string]struct{}{}, false, false, nil
	w.pendingMu.Unlock()

	var scope map[string]map[string]struct{}
	if !all {
		var err error
		scope, err = w.affected(pending)
		if err != nil {
			w.app.Logger().Error("Failed to find the changed website pages", slog.String("error", err.Error()))
			return
		}
		if len(scope) == 0 {
			return
		}
	}

	build, err := w.rebuild(context.Background(), scope, force)
	if err != nil {
		w.app.Logger().Error("Failed to compile the website", slog.String("error", err.Error()))
		return
	}
	if len(build.Warnings) > 0 {
		w.app.Logger().Warn("The website was compiled with warnings", slog.Any("warnings", build.Warnings))
	}
}

// affected returns the templates (with the record ids if only some of their
// pages have to be compiled) that use the provided collections records.
func (w *Website) affected(changes map[string]map[string]struct{}) (map[string]map[string]struct{}, error) {
	parsed, err := w.Theme("", nil)
	if err != nil {
		return nil, err
	}

	deps := []struct {
		Template   string `db:"template"`
		Collection string `db:"collection"`
	}{}
	if err := w.app.DB().Select("*").From(WebsiteDepsTableName).All(&deps); err != nil {
		return nil, err
	}

	scope := map[string]map[string]struct{}{}

	for _, tpl := range parsed.Templates() {
		if tpl.Source == nil {
			continue
		}
		collection, err := w.app.FindCachedCollectionByNameOrId(tpl.Source.Collection)
		if err != nil {
			continue
		}
		if ids := changes[collection.Id]; ids != nil {
			scope[tpl.FileName] = maps.Clone(ids)
		} else if collection.IsView() {
			scope[tpl.FileName] = nil // the tables of the view query are unknown
		}
	}

	for _, dep := range deps {
		collection, err := w.app.FindCachedCollectionByNameOrId(dep.Collection)
		if err != nil || changes[collection.Id] != nil || collection.IsView() {
			scope[dep.Template] = nil
		}
	}

	return scope, nil
}

func (app *BaseApp) registerWebsiteHooks() {
	recordChanged := func(e *RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}

		if collection := e.Record.Collection(); !collection.System {
			app.website.schedule(func() {
				ids := app.website.pending[collection.Id]
				if ids == nil {
					ids = map[string]struct{}{}
					app.website.pending[collection.Id] = ids
				}
				ids[e.Record.Id] = struct{}{}
			})
		}

		return nil
	}
	app.OnRecordAfterCreateSuccess().BindFunc(recordChanged)
	app.OnRecordAfterUpdateSuccess().BindFunc(recordChanged)
	app.OnRecordAfterDeleteSuccess().BindFunc(recordChanged)

	// e.g. a changed API rule could hide or show some of the records
	rebuildAll := func() { app.website.schedule(func() { app.website.pendingAll = true }) }
	collectionChanged := func(e *CollectionEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		rebuildAll()
		return nil
	}
	app.OnCollectionAfterUpdateSuccess().BindFunc(collectionChanged)
	app.OnCollectionAfterDeleteSuccess().BindFunc(collectionChanged)

	// the app name and url are available in the templates and the storage could be a new one
	app.OnSettingsReload().BindFunc(func(e *SettingsReloadEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		rebuildAll()
		return nil
	})

	// the API rules could depend on the current date
	app.Cron().Add("__pbWebsiteRebuild__", "15 * * * *", rebuildAll)

	app.OnTerminate().BindFunc(func(e *TerminateEvent) error {
		app.website.stop()
		return e.Next()
	})
}

// -------------------------------------------------------------------

// websiteBuild is a single run of the compiler.
type websiteBuild struct {
	*WebsiteBuild

	website *Website
	ctx     context.Context
	theme   *theme.Theme
	site    map[string]any
	guest   *RequestInfo

	strict  bool // fail on the first error (aka. there is someone to report it to)
	force   bool // write also the unchanged files
	preview bool

	// scope is the list of templates to compile, optionally limited to some record ids (nil for everything)
	scope map[string]map[string]struct{}

	queries  map[theme.Query]websiteQueryResult
	deps     map[string]struct{} // collections used by the current template (other than its source)
	known    map[string]struct{} // already stored content hashes
	uploaded map[string]struct{}
	uploads  *errgroup.Group
	fsys     *filesystem.System
}

type websiteQueryResult struct {
	records []map[string]any
	deps    map[string]struct{}
}

func (w *Website) newBuild(ctx context.Context, parsed *theme.Theme) *websiteBuild {
	settings := w.app.Settings()

	return &websiteBuild{
		WebsiteBuild: &WebsiteBuild{Warnings: []string{}},
		website:      w,
		ctx:          ctx,
		theme:        parsed,
		site: map[string]any{
			"name": settings.Meta.AppName,
			"url":  strings.TrimRight(settings.Meta.AppURL, "/"),
		},
		guest: &RequestInfo{
			Context: RequestInfoContextDefault,
			Method:  "GET",
			Query:   map[string]string{},
			Headers: map[string]string{},
			Body:    map[string]any{},
		},
		queries: map[theme.Query]websiteQueryResult{},
		deps:    map[string]struct{}{},
	}
}

// run compiles the pages in the scope and publishes them together with the save callback changes.
func (b *websiteBuild) run(save func(txApp App) error) (*WebsiteBuild, error) {
	app := b.website.app

	old := []*WebsitePage{}
	if err := app.DB().Select("*").From(WebsitePagesTableName).All(&old); err != nil {
		return nil, err
	}

	// a partial build is possible only on top of a full one
	if len(old) == 0 {
		b.scope = nil
	}

	b.known = map[string]struct{}{}
	b.uploaded = map[string]struct{}{}
	for _, page := range old {
		b.known[page.Hash] = struct{}{}
	}

	var err error
	b.fsys, err = app.NewFilesystem()
	if err != nil {
		return nil, err
	}
	defer b.fsys.Close()

	b.uploads = &errgroup.Group{}
	b.uploads.SetLimit(16)

	pages := map[string]*WebsitePage{} // the final index

	// pages that remain as they are
	exists := map[string]bool{}
	for _, tpl := range b.theme.Templates() {
		exists[tpl.FileName] = true
	}
	for _, page := range old {
		if b.scope == nil {
			continue
		}
		ids, inScope := b.scope[page.Template]
		if inScope && ids != nil {
			_, inScope = ids[page.RecordId]
		}
		if !inScope && (page.IsAsset() || exists[page.Template]) {
			pages[page.Path] = page
		}
	}

	deps := map[string]map[string]struct{}{}

	compileErr := func() error {
		if b.scope == nil {
			for path, content := range b.theme.Assets {
				pages[path] = &WebsitePage{Path: path, Hash: b.store(content), Template: websiteAssetTemplate}
			}
		}

		for _, tpl := range b.theme.Templates() {
			var ids map[string]struct{}
			if b.scope != nil {
				var ok bool
				if ids, ok = b.scope[tpl.FileName]; !ok {
					continue
				}
			}

			b.deps = map[string]struct{}{}
			err := b.template(tpl, ids, pages)
			if err != nil {
				err = fmt.Errorf("templates/%s.json: %w", tpl.FileName, err)
				if b.strict || b.ctx.Err() != nil {
					return err
				}
				// keep the previous pages and don't block the others
				b.warn("%s", err.Error())
				for _, page := range old {
					_, isChanged := ids[page.RecordId]
					if page.Template == tpl.FileName && !isChanged && pages[page.Path] == nil {
						pages[page.Path] = page
					}
				}
				continue
			}
			deps[tpl.FileName] = b.deps
		}

		return nil
	}()

	if err := errors.Join(compileErr, b.uploads.Wait()); err != nil {
		b.deleteFiles(b.uploaded)
		if compileErr != nil {
			err = fmt.Errorf("%w: %w", ErrWebsiteTheme, compileErr)
		}
		return nil, err
	}

	err = app.RunInTransaction(func(txApp App) error {
		if save != nil {
			if err := save(txApp); err != nil {
				return err
			}
		}
		return b.publish(txApp, old, pages, deps)
	})
	if err != nil {
		b.deleteFiles(b.uploaded)
		return nil, err
	}

	// delete the files that aren't used anymore
	for _, page := range pages {
		delete(b.known, page.Hash)
		delete(b.uploaded, page.Hash)
		if !page.IsAsset() {
			b.Pages++
		}
	}
	maps.Copy(b.known, b.uploaded)
	b.deleteFiles(b.known)

	return b.WebsiteBuild, nil
}

// publish replaces the pages index (only the changed rows are written).
func (b *websiteBuild) publish(txApp App, old []*WebsitePage, pages map[string]*WebsitePage, deps map[string]map[string]struct{}) error {
	unchanged := map[string]bool{}

	for _, page := range old {
		current := pages[page.Path]
		if current != nil && *current == *page {
			unchanged[page.Path] = true
			continue
		}
		if _, err := txApp.DB().Delete(WebsitePagesTableName, dbx.HashExp{"path": page.Path}).Execute(); err != nil {
			return err
		}
	}

	for path, page := range pages {
		if unchanged[path] {
			continue
		}
		_, err := txApp.DB().Insert(WebsitePagesTableName, dbx.Params{
			"path":     page.Path,
			"hash":     page.Hash,
			"template": page.Template,
			"recordId": page.RecordId,
		}).Execute()
		if err != nil {
			return err
		}
	}

	if b.scope == nil {
		// also of the deleted templates
		if _, err := txApp.DB().Delete(WebsiteDepsTableName, nil).Execute(); err != nil {
			return err
		}
	}
	for template, ids := range b.scope {
		if ids == nil {
			if _, err := txApp.DB().Delete(WebsiteDepsTableName, dbx.HashExp{"template": template}).Execute(); err != nil {
				return err
			}
		}
	}
	for template, collections := range deps {
		for collection := range collections {
			_, err := txApp.DB().NewQuery("INSERT OR IGNORE INTO {{" + WebsiteDepsTableName + "}} ([[template]], [[collection]]) VALUES ({:template}, {:collection})").
				Bind(dbx.Params{"template": template, "collection": collection}).Execute()
			if err != nil {
				return err
			}
		}
	}

	return nil
}

// template compiles the pages of a single template.
func (b *websiteBuild) template(tpl *theme.Template, ids map[string]struct{}, pages map[string]*WebsitePage) error {
	if tpl.Source == nil {
		path := tpl.Route
		if tpl.FileName == theme.NotFoundTemplate {
			path = WebsiteNotFoundPath
		}
		content, err := b.render(tpl, path, nil)
		if err != nil {
			return err
		}
		// note: it has precedence over a record page with the same path
		pages[path] = &WebsitePage{Path: path, Hash: b.store(content), Template: tpl.FileName}
		return nil
	}

	const batch = 500

	chunks := [][]string{nil}
	if ids != nil {
		chunks = slices.Collect(slices.Chunk(slices.Sorted(maps.Keys(ids)), 100))
	}

	for _, chunk := range chunks {
		for page := 1; ; page++ {
			records, err := b.sourceRecords(tpl, chunk, page, batch)
			if err != nil {
				return err
			}

			for _, record := range records {
				id, _ := record["id"].(string)

				path, err := tpl.Path(record)
				if err != nil {
					b.warn("templates/%s.json: record %s was skipped: %s", tpl.FileName, id, err.Error())
					continue
				}
				if other := pages[path]; other != nil && (other.Template != tpl.FileName || other.RecordId != id) {
					b.warn("templates/%s.json: record %s was skipped: the path %q is already used", tpl.FileName, id, path)
					continue
				}

				content, err := b.render(tpl, path, record)
				if err != nil {
					return fmt.Errorf("record %s: %w", id, err)
				}
				pages[path] = &WebsitePage{Path: path, Hash: b.store(content), Template: tpl.FileName, RecordId: id}
			}

			if len(records) < batch {
				break
			}
		}
	}

	return nil
}

func (b *websiteBuild) render(tpl *theme.Template, path string, record map[string]any) (string, error) {
	ctx, cancel := context.WithTimeout(b.ctx, websiteRenderTimeout)
	defer cancel()

	return b.theme.Render(ctx, tpl, &theme.Page{
		Path:    path,
		Site:    b.site,
		Record:  record,
		Records: b.records,
		Preview: b.preview,
	})
}

// store uploads the content if it isn't already stored and returns its hash.
func (b *websiteBuild) store(content string) string {
	hash := theme.Hash(content)

	_, isKnown := b.known[hash]
	_, isUploaded := b.uploaded[hash]
	if isUploaded || (isKnown && !b.force) {
		return hash
	}
	if !isKnown {
		b.uploaded[hash] = struct{}{}
	}

	b.uploads.Go(func() error {
		return b.fsys.Upload([]byte(content), websiteFileKey(hash))
	})

	return hash
}

func (b *websiteBuild) deleteFiles(hashes map[string]struct{}) {
	for hash := range hashes {
		if err := b.fsys.Delete(websiteFileKey(hash)); err != nil && !errors.Is(err, filesystem.ErrNotFound) {
			b.website.app.Logger().Warn("Failed to delete an old website file", slog.String("hash", hash), slog.String("error", err.Error()))
		}
	}
}
