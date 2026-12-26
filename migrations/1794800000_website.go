package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the tables with the website theme files and the index of its compiled pages
// (the pages aren't compiled anymore, see 1795200000_website_render.go).
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE IF NOT EXISTS {{` + core.WebsiteFilesTableName + `}} (
				[[path]]    TEXT PRIMARY KEY NOT NULL,
				[[content]] TEXT NOT NULL,
				[[updated]] TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE TABLE IF NOT EXISTS {{_websitePages}} (
				[[path]]     TEXT PRIMARY KEY NOT NULL,
				[[hash]]     TEXT NOT NULL,
				[[template]] TEXT NOT NULL,
				[[recordId]] TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE INDEX IF NOT EXISTS idx_websitePages_template on {{_websitePages}} ([[template]], [[recordId]]);

			CREATE TABLE IF NOT EXISTS {{_websiteDeps}} (
				[[template]]   TEXT NOT NULL,
				[[collection]] TEXT NOT NULL,
				PRIMARY KEY ([[template]], [[collection]])
			) WITHOUT ROWID;
		`).Execute()

		return err
	}, func(txApp core.App) error {
		for _, name := range []string{core.WebsiteFilesTableName, "_websitePages", "_websiteDeps"} {
			if _, err := txApp.DB().DropTable(name).Execute(); err != nil {
				return err
			}
		}

		return nil
	})
}
