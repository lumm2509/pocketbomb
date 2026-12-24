package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the table with the logged out sessions of the external issuers
// (see [core.ExternalIssuerConfig]).
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE IF NOT EXISTS {{` + core.ExternalIssuerRevocationsTableName + `}} (
				[[collectionRef]] TEXT NOT NULL,
				[[kind]]          TEXT NOT NULL,
				[[value]]         TEXT NOT NULL,
				[[revokedAt]]     INTEGER NOT NULL,
				[[expiresAt]]     INTEGER NOT NULL,
				PRIMARY KEY ([[collectionRef]], [[kind]], [[value]])
			) WITHOUT ROWID;

			CREATE INDEX IF NOT EXISTS idx_externalIssuerRevocations_expiresAt on {{` + core.ExternalIssuerRevocationsTableName + `}} ([[expiresAt]]);
		`).Execute()

		return err
	}, func(txApp core.App) error {
		_, err := txApp.DB().DropTable(core.ExternalIssuerRevocationsTableName).Execute()

		return err
	})
}
