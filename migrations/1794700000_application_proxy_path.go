package migrations

import (
	"fmt"
	"slices"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/pocketbase/dbx"
)

// Moves the public app proxy paths from "/{prefix}/{subpath}" to "/application/{subpath}".
//
// The subpaths that were used with more than one prefix are kept for the
// oldest installation and the others get a numeric suffix ("reviews-2").
func init() {
	oldLabels := []string{"/a/", "/apps/", "/community/", "/tools/"}
	const newLabel = "/application/"

	core.SystemMigrations.Register(func(txApp core.App) error {
		col, err := txApp.FindCollectionByNameOrId(core.CollectionNameApplicationInstallations)
		if err != nil {
			return err
		}

		rows := []struct {
			Id      string `db:"id"`
			Subpath string `db:"proxySubpath"`
		}{}
		err = txApp.DB().Select("id", "proxySubpath").
			From(col.Name).
			Where(dbx.NewExp("[[proxySubpath]] != ''")).
			OrderBy("rowid ASC").
			All(&rows)
		if err != nil {
			return err
		}

		// reserve all original subpaths so that a suffixed one can't take the path of another installation
		used := map[string]bool{}
		for _, row := range rows {
			used[row.Subpath] = true
		}

		seen := map[string]bool{}
		for _, row := range rows {
			if !seen[row.Subpath] {
				seen[row.Subpath] = true
				continue
			}

			renamed := ""
			for i := 2; renamed == "" || used[renamed]; i++ {
				suffix := fmt.Sprintf("-%d", i)
				renamed = row.Subpath[:min(len(row.Subpath), 30-len(suffix))] + suffix
			}
			used[renamed] = true

			_, err = txApp.DB().Update(col.Name, dbx.Params{"proxySubpath": renamed}, dbx.HashExp{"id": row.Id}).Execute()
			if err != nil {
				return err
			}
		}

		col.RemoveIndex("idx_applicationInstallations_proxy")
		col.Fields.RemoveByName("proxyPrefix")
		col.AddIndex("idx_applicationInstallations_proxy", true, "proxySubpath", "proxySubpath != ''")

		// the regular validation doesn't allow removing system fields
		if err := txApp.SaveNoValidate(col); err != nil {
			return err
		}

		// keep the app proxy rate limit
		settings := txApp.Settings()
		rules := settings.RateLimits.Rules
		if slices.ContainsFunc(rules, func(r core.RateLimitRule) bool { return r.Label == newLabel }) {
			return nil
		}
		i := slices.IndexFunc(rules, func(r core.RateLimitRule) bool { return slices.Contains(oldLabels, r.Label) })
		if i < 0 {
			return nil
		}
		rule := rules[i]
		rule.Label = newLabel
		settings.RateLimits.Rules = append(slices.DeleteFunc(slices.Clone(rules), func(r core.RateLimitRule) bool {
			return slices.Contains(oldLabels, r.Label)
		}), rule)

		return txApp.SaveNoValidate(settings)
	}, func(txApp core.App) error {
		col, err := txApp.FindCollectionByNameOrId(core.CollectionNameApplicationInstallations)
		if err != nil {
			return err
		}

		col.RemoveIndex("idx_applicationInstallations_proxy")
		col.Fields.Add(&core.TextField{Name: "proxyPrefix", System: true})
		if err := txApp.SaveNoValidate(col); err != nil {
			return err
		}

		_, err = txApp.DB().Update(col.Name, dbx.Params{"proxyPrefix": "apps"}, dbx.NewExp("[[proxySubpath]] != ''")).Execute()
		if err != nil {
			return err
		}

		col.AddIndex("idx_applicationInstallations_proxy", true, "proxyPrefix, proxySubpath", "proxySubpath != ''")

		return txApp.SaveNoValidate(col)
	})
}
