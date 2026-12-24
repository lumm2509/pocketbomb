//go:build cgo && duckdb

package analytics_test

import (
	"path/filepath"

	"github.com/lumm2509/pocketbomb/tools/analytics"
)

func init() {
	providers[analytics.ProviderDuckDB] = func(dir string) (*analytics.System, error) {
		return analytics.NewDuckDB(filepath.Join(dir, "test.duckdb"))
	}
}
