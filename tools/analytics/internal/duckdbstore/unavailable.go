//go:build !cgo || !duckdb

// Package duckdbstore implements a [store.Driver] that persists the events in a DuckDB database.
//
// It requires CGO and the "duckdb" build tag, e.g.:
//
//	CGO_ENABLED=1 go build -tags duckdb ./examples/base
package duckdbstore

import (
	"fmt"

	"github.com/lumm2509/pocketbomb/tools/analytics/store"
)

// Available reports whether the DuckDB provider is compiled in the executable.
const Available = false

// New always returns [store.ErrUnavailable].
func New(path string) (store.Driver, error) {
	return nil, fmt.Errorf("%w: DuckDB requires building with CGO_ENABLED=1 and -tags duckdb", store.ErrUnavailable)
}
