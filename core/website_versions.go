package core

import (
	"encoding/json"
	"maps"
	"slices"

	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

const (
	WebsiteVersionsTableName = "_websiteVersions"

	websiteMaxVersions = 50
)

// WebsiteVersion is a saved version of the files of a theme.
type WebsiteVersion struct {
	Id string `db:"id" json:"id"`

	// Changed are the paths of the files changed by the version.
	Changed types.JSONArray[string] `db:"changed" json:"changed"`

	Created types.DateTime `db:"created" json:"created"`
}

// Versions returns the saved versions of a theme, the latest (aka. the current one) first.
func (w *Website) Versions(themeId string) ([]*WebsiteVersion, error) {
	result := []*WebsiteVersion{}
	err := w.app.DB().Select("id", "changed", "created").From(WebsiteVersionsTableName).Where(dbx.HashExp{"theme": themeId}).OrderBy("rowid DESC").Limit(websiteMaxVersions).All(&result)

	return result, err
}

// VersionChanges returns the changes that restore the files of a saved version (see [Website.Save]).
func (w *Website) VersionChanges(themeId string, id string) (map[string]*string, error) {
	raw := ""
	if err := w.app.DB().Select("files").From(WebsiteVersionsTableName).Where(dbx.HashExp{"theme": themeId, "id": id}).Row(&raw); err != nil {
		return nil, err
	}
	files := map[string]string{} // path -> hash
	if err := json.Unmarshal([]byte(raw), &files); err != nil {
		return nil, err
	}
	current, err := websiteFileHashes(w.app, themeId)
	if err != nil {
		return nil, err
	}

	changes := map[string]*string{}
	for path := range current {
		if _, ok := files[path]; !ok {
			changes[path] = nil
		}
	}
	for path, hash := range files {
		if current[path] == hash {
			continue
		}
		content := ""
		if err := w.app.DB().Select("content").From(WebsiteBlobsTableName).Where(dbx.HashExp{"hash": hash}).Row(&content); err != nil {
			return nil, err
		}
		changes[path] = &content
	}

	return changes, nil
}

// websiteFileHashes returns the content hashes of the saved files of a theme.
func websiteFileHashes(app App, themeId string) (map[string]string, error) {
	rows := []*WebsiteFile{}
	if err := app.DB().Select("path", "hash").From(WebsiteFilesTableName).Where(dbx.HashExp{"theme": themeId}).All(&rows); err != nil {
		return nil, err
	}
	files := make(map[string]string, len(rows))
	for _, row := range rows {
		files[row.Path] = row.Hash
	}
	return files, nil
}

// addWebsiteVersion stores the current files of the theme as a new version.
func addWebsiteVersion(txApp App, themeId string, changed []string) error {
	files, err := websiteFileHashes(txApp, themeId)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(files)
	if err != nil {
		return err
	}

	_, err = txApp.DB().Insert(WebsiteVersionsTableName, dbx.Params{
		"id":      GenerateDefaultRandomId(),
		"theme":   themeId,
		"files":   string(raw),
		"changed": types.JSONArray[string](changed),
		"created": types.NowDateTime().String(),
	}).Execute()
	if err != nil {
		return err
	}

	_, err = txApp.DB().NewQuery("DELETE FROM {{" + WebsiteVersionsTableName + "}} WHERE [[theme]] = {:theme} AND [[rowid]] NOT IN (SELECT [[rowid]] FROM {{" + WebsiteVersionsTableName + "}} WHERE [[theme]] = {:theme} ORDER BY [[rowid]] DESC LIMIT {:max})").
		Bind(dbx.Params{"theme": themeId, "max": websiteMaxVersions}).Execute()

	return err
}

// putWebsiteFile stores the content once, no matter how many themes and versions have it.
func putWebsiteFile(txApp App, themeId string, path string, content string) error {
	hash := theme.Hash(content)

	_, err := txApp.DB().NewQuery("INSERT OR IGNORE INTO {{" + WebsiteBlobsTableName + "}} ([[hash]], [[content]]) VALUES ({:hash}, {:content})").
		Bind(dbx.Params{"hash": hash, "content": []byte(content)}).Execute()
	if err != nil {
		return err
	}

	_, err = txApp.DB().NewQuery("INSERT OR REPLACE INTO {{" + WebsiteFilesTableName + "}} ([[theme]], [[path]], [[hash]]) VALUES ({:theme}, {:path}, {:hash})").
		Bind(dbx.Params{"theme": themeId, "path": path, "hash": hash}).Execute()

	return err
}

// deleteWebsiteBlobs deletes the contents that aren't used by any theme or version.
func deleteWebsiteBlobs(txApp App) error {
	_, err := txApp.DB().NewQuery("DELETE FROM {{" + WebsiteBlobsTableName + "}} WHERE [[hash]] NOT IN (SELECT [[hash]] FROM {{" + WebsiteFilesTableName + "}}" +
		" UNION SELECT je.value FROM {{" + WebsiteVersionsTableName + "}} v, json_each(v.files) je)").Execute()

	return err
}

// saveWebsiteFiles changes the files of a theme and adds the related version.
func saveWebsiteFiles(txApp App, themeId string, changes map[string]*string) error {
	total := 0
	if err := txApp.DB().Select("count(*)").From(WebsiteVersionsTableName).Where(dbx.HashExp{"theme": themeId}).Row(&total); err != nil {
		return err
	}
	if total == 0 {
		// the initial state, otherwise the first change couldn't be reverted
		if err := addWebsiteVersion(txApp, themeId, []string{}); err != nil {
			return err
		}
	}

	for path, content := range changes {
		var err error
		if content != nil {
			err = putWebsiteFile(txApp, themeId, path, *content)
		} else {
			_, err = txApp.DB().Delete(WebsiteFilesTableName, dbx.HashExp{"theme": themeId, "path": path}).Execute()
		}
		if err != nil {
			return err
		}
	}

	if err := addWebsiteVersion(txApp, themeId, slices.Sorted(maps.Keys(changes))); err != nil {
		return err
	}

	_, err := txApp.DB().Update(WebsiteThemesTableName, dbx.Params{"updated": types.NowDateTime().String()}, dbx.HashExp{"id": themeId}).Execute()
	if err != nil {
		return err
	}

	return deleteWebsiteBlobs(txApp)
}
