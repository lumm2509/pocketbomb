package migrations_test

import (
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/pocketbase/dbx"
)

func TestApplicationProxyPathMigration(t *testing.T) {
	app := newFreshApp(t)

	const file = "1794700000_application_proxy_path.go"

	var migration *core.Migration
	for _, m := range core.SystemMigrations.Items() {
		if m.File == file {
			migration = m
		}
	}
	if migration == nil {
		t.Fatal("Missing migration")
	}

	if err := app.RunInTransaction(func(txApp core.App) error { return migration.Down(txApp) }); err != nil {
		t.Fatal(err)
	}

	for i, row := range [][2]string{{"apps", "reviews"}, {"tools", "reviews"}, {"a", "reviews"}, {"a", "reviews-2"}, {"", ""}} {
		_, err := app.DB().Insert(core.CollectionNameApplicationInstallations, dbx.Params{
			"id":             string(rune('a'+i)) + "00000000000000",
			"applicationRef": string(rune('a' + i)),
			"tokenKey":       string(rune('a'+i)) + "_test_token_key",
			"proxyPrefix":    row[0],
			"proxySubpath":   row[1],
		}).Execute()
		if err != nil {
			t.Fatal(err)
		}
	}

	app.Settings().RateLimits.Rules = []core.RateLimitRule{
		{Label: "/api/", MaxRequests: 10, Duration: 1},
		{Label: "/a/", MaxRequests: 77, Duration: 10},
		{Label: "/tools/", MaxRequests: 77, Duration: 10},
	}
	if err := app.Save(app.Settings()); err != nil {
		t.Fatal(err)
	}

	if err := app.RunInTransaction(func(txApp core.App) error { return migration.Up(txApp) }); err != nil {
		t.Fatal(err)
	}

	paths := []string{}
	err := app.DB().Select("proxySubpath").From(core.CollectionNameApplicationInstallations).OrderBy("rowid").Column(&paths)
	if err != nil {
		t.Fatal(err)
	}
	expected := []string{"reviews", "reviews-3", "reviews-4", "reviews-2", ""}
	for i, v := range expected {
		if paths[i] != v {
			t.Fatalf("Expected %v, got %v", expected, paths)
		}
	}

	col, err := app.FindCollectionByNameOrId(core.CollectionNameApplicationInstallations)
	if err != nil {
		t.Fatal(err)
	}
	if col.Fields.GetByName("proxyPrefix") != nil {
		t.Fatal("Expected the proxyPrefix field to be removed")
	}

	if err := app.ReloadSettings(); err != nil {
		t.Fatal(err)
	}
	rules := app.Settings().RateLimits.Rules
	if len(rules) != 2 || rules[0].Label != "/api/" || rules[1].Label != "/application/" || rules[1].MaxRequests != 77 {
		t.Fatalf("Unexpected rate limit rules %v", rules)
	}
}
