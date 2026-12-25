package migrations_test

import (
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/pocketbase/dbx"
)

func TestWebsiteThemesMigration(t *testing.T) {
	app := newFreshApp(t)

	var migration *core.Migration
	for _, m := range core.SystemMigrations.Items() {
		if m.File == "1795000000_website_themes.go" {
			migration = m
		}
	}
	if migration == nil {
		t.Fatal("Missing migration")
	}
	run := func(f func(txApp core.App) error) {
		t.Helper()
		if err := app.RunInTransaction(f); err != nil {
			t.Fatal(err)
		}
	}
	insert := func(table string, params dbx.Params) {
		t.Helper()
		if _, err := app.DB().Insert(table, params).Execute(); err != nil {
			t.Fatal(err)
		}
	}

	run(migration.Down)
	insert(core.WebsiteFilesTableName, dbx.Params{"path": "templates/about.json", "content": "new ñ", "updated": "2026-01-01"})
	insert(core.WebsiteVersionsTableName, dbx.Params{"id": "v1", "files": `{}`, "changed": `[]`, "created": "2026-01-01"})
	insert(core.WebsiteVersionsTableName, dbx.Params{"id": "v2", "files": `{"templates/about.json":"old"}`, "changed": `["templates/about.json"]`, "created": "2026-01-02"})
	insert(core.WebsiteVersionsTableName, dbx.Params{"id": "v3", "files": `{"templates/about.json":"new ñ"}`, "changed": `["templates/about.json"]`, "created": "2026-01-03"})

	check := func() {
		t.Helper()
		current, err := app.Website().FindTheme("")
		if err != nil {
			t.Fatal(err)
		}
		files, err := app.Website().Files("")
		if err != nil {
			t.Fatal(err)
		}
		found := false
		for _, file := range files {
			found = found || (file.Path == "templates/about.json" && file.Content == "new ñ" && !file.IsDefault)
		}
		if !found {
			t.Fatal("Expected the saved file to be in the published theme")
		}
		versions, err := app.Website().Versions(current.Id)
		if err != nil || len(versions) != 3 || versions[0].Id != "v3" {
			t.Fatalf("Unexpected versions %v %v", versions, err)
		}
		changes, err := app.Website().VersionChanges(current.Id, "v2")
		if err != nil || len(changes) != 1 || *changes["templates/about.json"] != "old" {
			t.Fatalf("Unexpected changes %v %v", changes, err)
		}
	}

	run(migration.Up)
	check()

	// without losing anything
	run(migration.Down)
	run(migration.Up)
	check()
}
