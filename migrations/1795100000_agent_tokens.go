package migrations

import (
	"github.com/lumm2509/pocketbomb/core"
)

// creates the table with the tokens of the MCP server.
func init() {
	core.SystemMigrations.Register(func(txApp core.App) error {
		_, err := txApp.DB().NewQuery(`
			CREATE TABLE IF NOT EXISTS {{` + core.AgentTokensTableName + `}} (
				[[id]]          TEXT PRIMARY KEY NOT NULL,
				[[name]]        TEXT NOT NULL,
				[[staffId]]     TEXT NOT NULL,
				[[tokenHash]]   TEXT UNIQUE NOT NULL,
				[[tokenPrefix]] TEXT NOT NULL,
				[[scopes]]      TEXT NOT NULL,
				[[expiresAt]]   TEXT NOT NULL,
				[[lastUsedAt]]  TEXT NOT NULL,
				[[created]]     TEXT NOT NULL
			) WITHOUT ROWID;

			CREATE INDEX IF NOT EXISTS idx_agentTokens_staffId on {{` + core.AgentTokensTableName + `}} ([[staffId]]);
		`).Execute()

		return err
	}, func(txApp core.App) error {
		_, err := txApp.DB().DropTable(core.AgentTokensTableName).Execute()
		return err
	})
}
