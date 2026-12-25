package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the tables with the website media library and the previous versions of the theme files.
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE IF NOT EXISTS {{` + core.WebsiteMediaTableName + `}} (
				[[id]]      TEXT PRIMARY KEY NOT NULL,
				[[name]]    TEXT NOT NULL,
				[[title]]   TEXT NOT NULL,
				[[type]]    TEXT NOT NULL,
				[[size]]    INTEGER NOT NULL,
				[[created]] TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE INDEX IF NOT EXISTS idx_websiteMedia_created on {{` + core.WebsiteMediaTableName + `}} ([[created]]);

			CREATE TABLE IF NOT EXISTS {{` + core.WebsiteVersionsTableName + `}} (
				[[id]]      TEXT PRIMARY KEY NOT NULL,
				[[files]]   TEXT NOT NULL,
				[[changed]] TEXT NOT NULL,
				[[created]] TEXT NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_websiteVersions_created on {{` + core.WebsiteVersionsTableName + `}} ([[created]]);
		`).Execute()

		return err
	}, func(txApp core.App) error {
		for _, name := range []string{core.WebsiteMediaTableName, core.WebsiteVersionsTableName} {
			if _, err := txApp.DB().DropTable(name).Execute(); err != nil {
				return err
			}
		}

		return nil
	})
}
