package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the vectors table (see [core.App.SearchVectors]).
//
// It is in the main db so that a search could be restricted by the
// collection rules and the vectors deleted together with their records.
func init() {
	core.SystemMigrations.Add(&core.Migration{
		Up: func(txApp core.App) error {
			_, execErr := txApp.DB().NewQuery(`
				CREATE TABLE IF NOT EXISTS {{_vectors}} (
					[[id]]         TEXT PRIMARY KEY DEFAULT ('r'||lower(hex(randomblob(7)))) NOT NULL,
					[[collection]] TEXT NOT NULL,
					[[record]]     TEXT NOT NULL,
					[[space]]      TEXT NOT NULL,
					[[kind]]       TEXT NOT NULL,
					[[text]]       TEXT DEFAULT "" NOT NULL,
					[[location]]   JSON DEFAULT "{}" NOT NULL,
					[[vector]]     BLOB NOT NULL,
					[[created]]    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ')) NOT NULL
				);

				CREATE INDEX IF NOT EXISTS idx_vectors_collection_record on {{_vectors}} ([[collection]], [[record]], [[space]]);
			`).Execute()

			return execErr
		},
		Down: func(txApp core.App) error {
			_, err := txApp.DB().DropTable(core.VectorsTableName).Execute()
			return err
		},
		ReapplyCondition: func(txApp core.App, runner *core.MigrationsRunner, fileName string) (bool, error) {
			// reapply only if the table doesn't exist
			return !txApp.HasTable(core.VectorsTableName), nil
		},
	})
}
