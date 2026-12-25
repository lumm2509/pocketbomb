package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the tables with the website theme files and the index of its compiled pages
// (the compiled content is in the app filesystem; see [core.Website]).
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE IF NOT EXISTS {{` + core.WebsiteFilesTableName + `}} (
				[[path]]    TEXT PRIMARY KEY NOT NULL,
				[[content]] TEXT NOT NULL,
				[[updated]] TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE TABLE IF NOT EXISTS {{` + core.WebsitePagesTableName + `}} (
				[[path]]     TEXT PRIMARY KEY NOT NULL,
				[[hash]]     TEXT NOT NULL,
				[[template]] TEXT NOT NULL,
				[[recordId]] TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE INDEX IF NOT EXISTS idx_websitePages_template on {{` + core.WebsitePagesTableName + `}} ([[template]], [[recordId]]);

			CREATE TABLE IF NOT EXISTS {{` + core.WebsiteDepsTableName + `}} (
				[[template]]   TEXT NOT NULL,
				[[collection]] TEXT NOT NULL,
				PRIMARY KEY ([[template]], [[collection]])
			) WITHOUT ROWID;
		`).Execute()

		return err
	}, func(txApp core.App) error {
		for _, name := range []string{core.WebsiteFilesTableName, core.WebsitePagesTableName, core.WebsiteDepsTableName} {
			if _, err := txApp.DB().DropTable(name).Execute(); err != nil {
				return err
			}
		}

		return nil
	})
}
