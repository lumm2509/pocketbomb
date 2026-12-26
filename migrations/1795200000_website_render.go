package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// deletes the index of the compiled website pages because they are rendered on every visit (see [core.Website]).
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			DROP TABLE IF EXISTS {{_websitePages}};
			DROP TABLE IF EXISTS {{_websiteDeps}};
		`).Execute()

		return err
	}, func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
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
	})
}
