package core

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/pocketbase/dbx"
)

const (
	WebsiteFilesTableName = "_websiteFiles"
	WebsiteBlobsTableName = "_websiteBlobs"
)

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

	return w.parse(files)
}

// WebsiteBuild is the result of a change of a theme.
type WebsiteBuild struct {
	Warnings []string `json:"warnings"`
}

// Save validates and stores the changed files of a theme (an empty id for the published one).
//
// The changes of the published theme are live immediately, but only if its pages can be rendered.
//
// The optional expected argument maps the changed paths to the hash of the content on which the change is based
// (empty for the new files). [ErrWebsiteConflict] is returned if any of them isn't the current one.
func (w *Website) Save(ctx context.Context, themeId string, changes map[string]*string, expected map[string]string) (*WebsiteBuild, error) {
	w.saveMu.Lock()
	defer w.saveMu.Unlock()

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

	// the errors of the other pages don't have to block the change of a single one
	var names map[string]struct{}
	for path := range changes {
		name, isTemplate := strings.CutPrefix(path, "templates/")
		if !isTemplate {
			names = nil
			break
		}
		if names == nil {
			names = map[string]struct{}{}
		}
		names[strings.TrimSuffix(name, ".json")] = struct{}{}
	}

	build, err := w.check(ctx, parsed, names)
	if err != nil {
		return nil, err
	}
	if err := w.app.RunInTransaction(save); err != nil {
		return nil, err
	}
	w.resetLive()

	return build, nil
}
