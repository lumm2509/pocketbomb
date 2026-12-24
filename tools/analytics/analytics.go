// Package analytics implements a small product analytics events store
// with 2 interchangeable providers:
//
//   - Parquet - partitioned Parquet files in a local or S3 filesystem (pure Go)
//   - DuckDB  - a single local DuckDB database file (requires CGO and the "duckdb" build tag)
package analytics

import (
	"context"
	"time"

	"github.com/lumm2509/pocketbomb/tools/analytics/internal/duckdbstore"
	"github.com/lumm2509/pocketbomb/tools/analytics/internal/parquetstore"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
)

// Providers names.
const (
	ProviderParquet = "parquet"
	ProviderDuckDB  = "duckdb"
)

// Aliases of the store types for convenience.
type (
	Event           = store.Event
	Aliases         = store.Aliases
	Filter          = store.Filter
	Query           = store.Query
	EventsQuery     = store.EventsQuery
	TrendsQuery     = store.TrendsQuery
	Trends          = store.Trends
	TrendsSeries    = store.TrendsSeries
	TopQuery        = store.TopQuery
	TopItem         = store.TopItem
	Overview        = store.Overview
	FunnelQuery     = store.FunnelQuery
	FunnelQueryStep = store.FunnelQueryStep
	FunnelStep      = store.FunnelStep
)

var (
	ErrUnavailable  = store.ErrUnavailable
	ErrInvalidQuery = store.ErrInvalidQuery
)

// DuckDBAvailable reports whether the DuckDB provider is compiled in the executable.
const DuckDBAvailable = duckdbstore.Available

// System is an analytics events store.
type System struct {
	drv store.Driver
}

// New initializes a new analytics store from a custom driver.
func New(drv store.Driver) *System {
	return &System{drv: drv}
}

// NewParquet initializes a new analytics store that persists the events
// as Parquet files in the provided filesystem (local or S3).
//
// The files are partitioned by the UTC date of the events, e.g. events/date=2026-01-31/*.parquet
// and could be directly queried by any tool that supports Parquet.
//
// NB! The filesystem must be used by a single System instance and it is closed with it.
func NewParquet(fsys *filesystem.System) (*System, error) {
	drv, err := parquetstore.New(fsys)
	if err != nil {
		return nil, err
	}
	return New(drv), nil
}

// NewDuckDB initializes a new analytics store that persists the events in a local DuckDB database file.
//
// Returns [ErrUnavailable] if the executable was not built with CGO and the "duckdb" build tag.
func NewDuckDB(path string) (*System, error) {
	drv, err := duckdbstore.New(path)
	if err != nil {
		return nil, err
	}
	return New(drv), nil
}

// Insert persists the provided events.
func (s *System) Insert(ctx context.Context, events []*Event) error {
	if len(events) == 0 {
		return nil
	}
	return s.drv.Insert(ctx, events)
}

// Events returns the latest events in descending order.
func (s *System) Events(ctx context.Context, q EventsQuery) ([]*Event, error) {
	if err := q.Normalize(); err != nil {
		return nil, err
	}
	return s.drv.Events(ctx, q)
}

// Trends returns the metric values over the time.
func (s *System) Trends(ctx context.Context, q TrendsQuery) (*Trends, error) {
	if err := q.Normalize(); err != nil {
		return nil, err
	}
	return s.drv.Trends(ctx, q)
}

// Top returns the most common values of a property.
func (s *System) Top(ctx context.Context, q TopQuery) ([]*TopItem, error) {
	if err := q.Normalize(); err != nil {
		return nil, err
	}
	return s.drv.Top(ctx, q)
}

// Overview returns the web analytics totals.
func (s *System) Overview(ctx context.Context, q Query) (*Overview, error) {
	if err := q.Normalize(); err != nil {
		return nil, err
	}
	return s.drv.Overview(ctx, q)
}

// Funnel returns the number of persons that completed each of the steps in order.
func (s *System) Funnel(ctx context.Context, q FunnelQuery) ([]*FunnelStep, error) {
	if err := q.Normalize(); err != nil {
		return nil, err
	}
	return s.drv.Funnel(ctx, q)
}

// Optimize performs periodic maintenance (e.g. merging small files).
func (s *System) Optimize(ctx context.Context) error {
	return s.drv.Optimize(ctx)
}

// DeleteBefore deletes the events older than the specified date.
func (s *System) DeleteBefore(ctx context.Context, t time.Time) error {
	return s.drv.DeleteBefore(ctx, t)
}

// Truncate deletes all events.
func (s *System) Truncate(ctx context.Context) error {
	return s.drv.Truncate(ctx)
}

// Close releases the store resources.
func (s *System) Close() error {
	return s.drv.Close()
}
