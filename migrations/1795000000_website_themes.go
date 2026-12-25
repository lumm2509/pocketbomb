package migrations

import (
	"encoding/json"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

type websiteVersionRow struct {
	Id    string `db:"id"`
	Theme string `db:"theme"`
	Files string `db:"files"`
}

// adds the themes library: the current files become the ones of the published theme
// and the contents are stored by their hash (shared by the themes and the versions).
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE {{` + core.WebsiteThemesTableName + `}} (
				[[id]]        TEXT PRIMARY KEY NOT NULL,
				[[name]]      TEXT NOT NULL,
				[[base]]      TEXT NOT NULL,
				[[published]] BOOLEAN NOT NULL DEFAULT FALSE,
				[[created]]   TEXT NOT NULL,
				[[updated]]   TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE UNIQUE INDEX idx_websiteThemes_published on {{` + core.WebsiteThemesTableName + `}} ([[published]]) WHERE [[published]] = TRUE;

			CREATE TABLE {{` + core.WebsiteBlobsTableName + `}} (
				[[hash]]    TEXT PRIMARY KEY NOT NULL,
				[[content]] BLOB NOT NULL
			);

			ALTER TABLE {{` + core.WebsiteFilesTableName + `}} RENAME TO {{_websiteFilesOld}};

			CREATE TABLE {{` + core.WebsiteFilesTableName + `}} (
				[[theme]] TEXT NOT NULL,
				[[path]]  TEXT NOT NULL,
				[[hash]]  TEXT NOT NULL,
				PRIMARY KEY ([[theme]], [[path]])
			) WITHOUT ROWID;

			ALTER TABLE {{` + core.WebsiteVersionsTableName + `}} ADD COLUMN [[theme]] TEXT NOT NULL DEFAULT '';
			CREATE INDEX idx_websiteVersions_theme on {{` + core.WebsiteVersionsTableName + `}} ([[theme]]);
		`).Execute()
		if err != nil {
			return err
		}

		id, now := core.GenerateDefaultRandomId(), types.NowDateTime().String()

		_, err = txApp.DB().Insert(core.WebsiteThemesTableName, dbx.Params{
			"id": id, "name": "Default", "base": core.WebsiteDefaultBase, "published": true, "created": now, "updated": now,
		}).Execute()
		if err != nil {
			return err
		}

		addBlob := func(content string) (string, error) {
			hash := theme.Hash(content)
			_, err := txApp.DB().NewQuery("INSERT OR IGNORE INTO {{" + core.WebsiteBlobsTableName + "}} VALUES ({:hash}, {:content})").
				Bind(dbx.Params{"hash": hash, "content": []byte(content)}).Execute()
			return hash, err
		}

		files := []struct {
			Path    string `db:"path"`
			Content string `db:"content"`
		}{}
		if err := txApp.DB().Select("path", "content").From("_websiteFilesOld").All(&files); err != nil {
			return err
		}
		for _, file := range files {
			hash, err := addBlob(file.Content)
			if err != nil {
				return err
			}
			if _, err := txApp.DB().Insert(core.WebsiteFilesTableName, dbx.Params{"theme": id, "path": file.Path, "hash": hash}).Execute(); err != nil {
				return err
			}
		}

		err = eachWebsiteVersion(txApp, func(row websiteVersionRow, files map[string]string) (string, error) {
			for path, content := range files {
				hash, err := addBlob(content)
				if err != nil {
					return "", err
				}
				files[path] = hash
			}
			return id, nil
		})
		if err != nil {
			return err
		}

		_, err = txApp.DB().DropTable("_websiteFilesOld").Execute()

		return err
	}, func(txApp core.App) error {
		published := ""
		if err := txApp.DB().Select("id").From(core.WebsiteThemesTableName).Where(dbx.HashExp{"published": true}).Row(&published); err != nil {
			return err
		}

		if _, err := txApp.DB().Delete(core.WebsiteVersionsTableName, dbx.Not(dbx.HashExp{"theme": published})).Execute(); err != nil {
			return err
		}
		err := eachWebsiteVersion(txApp, func(row websiteVersionRow, files map[string]string) (string, error) {
			for path, hash := range files {
				content := ""
				if err := txApp.DB().Select("content").From(core.WebsiteBlobsTableName).Where(dbx.HashExp{"hash": hash}).Row(&content); err != nil {
					return "", err
				}
				files[path] = content
			}
			return "", nil
		})
		if err != nil {
			return err
		}

		_, err = txApp.DB().NewQuery(`
			DROP INDEX idx_websiteVersions_theme;
			ALTER TABLE {{` + core.WebsiteVersionsTableName + `}} DROP COLUMN [[theme]];

			CREATE TABLE {{_websiteFilesOld}} (
				[[path]]    TEXT PRIMARY KEY NOT NULL,
				[[content]] TEXT NOT NULL,
				[[updated]] TEXT NOT NULL
			) WITHOUT ROWID;

			INSERT INTO {{_websiteFilesOld}} SELECT f.path, CAST(b.content AS TEXT), t.updated
			FROM {{` + core.WebsiteFilesTableName + `}} f
			JOIN {{` + core.WebsiteBlobsTableName + `}} b ON b.hash = f.hash
			JOIN {{` + core.WebsiteThemesTableName + `}} t ON t.id = f.theme AND t.published = TRUE;

			DROP TABLE {{` + core.WebsiteFilesTableName + `}};
			ALTER TABLE {{_websiteFilesOld}} RENAME TO {{` + core.WebsiteFilesTableName + `}};
			DROP TABLE {{` + core.WebsiteBlobsTableName + `}};
			DROP TABLE {{` + core.WebsiteThemesTableName + `}};
		`).Execute()

		return err
	})
}

// eachWebsiteVersion replaces the theme and the files (changed by the callback) of all versions.
func eachWebsiteVersion(txApp core.App, change func(row websiteVersionRow, files map[string]string) (string, error)) error {
	rows := []websiteVersionRow{}
	if err := txApp.DB().Select("id", "theme", "files").From(core.WebsiteVersionsTableName).All(&rows); err != nil {
		return err
	}
	for _, row := range rows {
		files := map[string]string{}
		if err := json.Unmarshal([]byte(row.Files), &files); err != nil {
			return err
		}
		themeId, err := change(row, files)
		if err != nil {
			return err
		}
		raw, err := json.Marshal(files)
		if err != nil {
			return err
		}
		_, err = txApp.DB().Update(core.WebsiteVersionsTableName, dbx.Params{"theme": themeId, "files": string(raw)}, dbx.HashExp{"id": row.Id}).Execute()
		if err != nil {
			return err
		}
	}
	return nil
}
