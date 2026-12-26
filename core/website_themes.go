package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

// WebsiteDefaultBase is the base of the themes that only store their
// differences with the default theme embedded in the executable.
const WebsiteDefaultBase = "default"

const (
	WebsiteThemesTableName = "_websiteThemes"

	websiteMaxThemes = 100
)

// ErrWebsitePublishedTheme is returned when trying to delete the published theme.
var ErrWebsitePublishedTheme = errors.New("the published theme can't be deleted")

// WebsiteTheme is a single theme of the website library.
type WebsiteTheme struct {
	Id   string `db:"id" json:"id"`
	Name string `db:"name" json:"name"`

	// Base is [WebsiteDefaultBase] or empty if the theme has all its files (e.g. the imported ones).
	Base string `db:"base" json:"base"`

	Published bool           `db:"published" json:"published"`
	Created   types.DateTime `db:"created" json:"created"`
	Updated   types.DateTime `db:"updated" json:"updated"`
}

func (t *WebsiteTheme) baseFiles() theme.Files {
	if t.Base == WebsiteDefaultBase {
		return theme.DefaultFiles()
	}
	return nil
}

// Themes returns all themes, the published one first.
func (w *Website) Themes() ([]*WebsiteTheme, error) {
	result := []*WebsiteTheme{}
	err := w.app.DB().Select("*").From(WebsiteThemesTableName).OrderBy("published DESC", "updated DESC", "id").All(&result)

	return result, err
}

// FindTheme returns a single theme (an empty id for the published one).
func (w *Website) FindTheme(id string) (*WebsiteTheme, error) {
	where := dbx.HashExp{"id": id}
	if id == "" {
		where = dbx.HashExp{"published": true}
	}

	result := &WebsiteTheme{}
	if err := w.app.DB().Select("*").From(WebsiteThemesTableName).Where(where).Limit(1).One(result); err != nil {
		return nil, err
	}

	return result, nil
}

// CreateTheme adds a draft theme with the unchanged files of the default one.
func (w *Website) CreateTheme(name string) (*WebsiteTheme, error) {
	return w.addTheme(name, WebsiteDefaultBase, func(App, string) error { return nil })
}

// DuplicateTheme adds a draft theme with the files of another one.
func (w *Website) DuplicateTheme(id string, name string) (*WebsiteTheme, error) {
	source, err := w.FindTheme(id)
	if err != nil {
		return nil, err
	}

	return w.addTheme(name, source.Base, func(txApp App, newId string) error {
		_, err := txApp.DB().NewQuery("INSERT INTO {{" + WebsiteFilesTableName + "}} ([[theme]], [[path]], [[hash]]) SELECT {:new}, [[path]], [[hash]] FROM {{" + WebsiteFilesTableName + "}} WHERE [[theme]] = {:old}").
			Bind(dbx.Params{"new": newId, "old": source.Id}).Execute()
		return err
	})
}

// ImportTheme validates the files and adds them as a new draft theme.
func (w *Website) ImportTheme(name string, files theme.Files) (*WebsiteTheme, error) {
	if _, err := w.parse(files); err != nil {
		return nil, err
	}

	return w.addTheme(name, "", func(txApp App, newId string) error {
		for path, content := range files {
			if err := putWebsiteFile(txApp, newId, path, content); err != nil {
				return err
			}
		}
		return nil
	})
}

func (w *Website) addTheme(name string, base string, fill func(txApp App, id string) error) (*WebsiteTheme, error) {
	name, err := websiteThemeName(name)
	if err != nil {
		return nil, err
	}

	now := types.NowDateTime()
	result := &WebsiteTheme{Id: GenerateDefaultRandomId(), Name: name, Base: base, Created: now, Updated: now}

	err = w.app.RunInTransaction(func(txApp App) error {
		total := 0
		if err := txApp.DB().Select("count(*)").From(WebsiteThemesTableName).Row(&total); err != nil {
			return err
		}
		if total >= websiteMaxThemes {
			return fmt.Errorf("%w: there are already %d themes", ErrWebsiteTheme, websiteMaxThemes)
		}

		_, err := txApp.DB().Insert(WebsiteThemesTableName, dbx.Params{
			"id": result.Id, "name": result.Name, "base": result.Base, "published": false, "created": now.String(), "updated": now.String(),
		}).Execute()
		if err != nil {
			return err
		}
		return fill(txApp, result.Id)
	})
	if err != nil {
		return nil, err
	}

	return result, nil
}

func websiteThemeName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 100 {
		return "", fmt.Errorf("%w: the name must have between 1 and 100 characters", ErrWebsiteTheme)
	}
	return name, nil
}

// RenameTheme changes the name of a theme.
func (w *Website) RenameTheme(id string, name string) error {
	name, err := websiteThemeName(name)
	if err != nil {
		return err
	}

	result, err := w.app.DB().Update(WebsiteThemesTableName, dbx.Params{"name": name}, dbx.HashExp{"id": id}).Execute()
	if err != nil {
		return err
	}
	if total, err := result.RowsAffected(); err == nil && total == 0 {
		return sql.ErrNoRows
	}

	return nil
}

// DeleteTheme deletes a draft theme with its versions.
func (w *Website) DeleteTheme(id string) error {
	// it could be the one that is being published
	w.saveMu.Lock()
	defer w.saveMu.Unlock()

	current, err := w.FindTheme(id)
	if err != nil {
		return err
	}
	if current.Published {
		return ErrWebsitePublishedTheme
	}

	return w.app.RunInTransaction(func(txApp App) error {
		for _, table := range []string{WebsiteFilesTableName, WebsiteVersionsTableName} {
			if _, err := txApp.DB().Delete(table, dbx.HashExp{"theme": current.Id}).Execute(); err != nil {
				return err
			}
		}
		if _, err := txApp.DB().Delete(WebsiteThemesTableName, dbx.HashExp{"id": current.Id}).Execute(); err != nil {
			return err
		}
		return deleteWebsiteBlobs(txApp)
	})
}

// PublishTheme replaces the published theme with a draft one, but only if all its pages can be rendered. The previously published theme becomes a draft.
func (w *Website) PublishTheme(ctx context.Context, id string) (*WebsiteBuild, error) {
	w.saveMu.Lock()
	defer w.saveMu.Unlock()

	current, err := w.FindTheme(id)
	if err != nil {
		return nil, err
	}
	parsed, err := w.Theme(current.Id, nil)
	if err != nil {
		return nil, err
	}

	build, err := w.check(ctx, parsed, nil)
	if err != nil {
		return nil, err
	}

	err = w.app.RunInTransaction(func(txApp App) error {
		// two steps because there can't be two published themes at any time
		if _, err := txApp.DB().Update(WebsiteThemesTableName, dbx.Params{"published": false}, dbx.HashExp{"published": true}).Execute(); err != nil {
			return err
		}
		_, err := txApp.DB().Update(WebsiteThemesTableName, dbx.Params{"published": true}, dbx.HashExp{"id": current.Id}).Execute()
		return err
	})
	if err != nil {
		return nil, err
	}
	w.resetLive()

	return build, nil
}
