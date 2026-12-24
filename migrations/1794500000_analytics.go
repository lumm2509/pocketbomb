package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the auxiliary db analytics persons tables
// (the events are stored separately, see [core.Analytics]).
func init() {
	core.SystemMigrations.Add(&core.Migration{
		Up: func(txApp core.App) error {
			_, execErr := txApp.AuxDB().NewQuery(`
				CREATE TABLE IF NOT EXISTS {{_analyticsPersons}} (
					[[id]]         TEXT PRIMARY KEY NOT NULL,
					[[identified]] BOOLEAN DEFAULT FALSE NOT NULL,
					[[properties]] JSON DEFAULT "{}" NOT NULL,
					[[created]]    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL,
					[[updated]]    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL
				);

				CREATE INDEX IF NOT EXISTS idx_analyticsPersons_updated on {{_analyticsPersons}} ([[updated]]);

				CREATE TABLE IF NOT EXISTS {{_analyticsAliases}} (
					[[id]]     TEXT PRIMARY KEY NOT NULL,
					[[person]] TEXT NOT NULL
				);

				CREATE INDEX IF NOT EXISTS idx_analyticsAliases_person on {{_analyticsAliases}} ([[person]]);
			`).Execute()

			return execErr
		},
		Down: func(txApp core.App) error {
			if _, err := txApp.AuxDB().DropTable("_analyticsPersons").Execute(); err != nil {
				return err
			}
			_, err := txApp.AuxDB().DropTable("_analyticsAliases").Execute()
			return err
		},
		ReapplyCondition: func(txApp core.App, runner *core.MigrationsRunner, fileName string) (bool, error) {
			// reapply only if the tables don't exist
			return !txApp.AuxHasTable("_analyticsPersons") || !txApp.AuxHasTable("_analyticsAliases"), nil
		},
	})
}
