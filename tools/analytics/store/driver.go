package store

import (
	"context"
	"errors"
	"time"
)

var (
	// ErrUnavailable is returned when the provider is not compiled in the executable.
	ErrUnavailable = errors.New("the analytics provider is not available in this build")

	// ErrInvalidQuery is returned when the query options are not valid.
	ErrInvalidQuery = errors.New("invalid analytics query")
)

// Driver is the interface that the analytics providers must implement.
//
// All methods must be safe for concurrent use.
//
// The queries are always normalized (see [Query.Normalize] and the other Normalize methods)
// by the caller before reaching the driver.
type Driver interface {
	// Insert persists the provided events.
	Insert(ctx context.Context, events []*Event) error

	// Events returns the latest events in descending order.
	Events(ctx context.Context, q EventsQuery) ([]*Event, error)

	// Trends returns the metric values over the time.
	Trends(ctx context.Context, q TrendsQuery) (*Trends, error)

	// Top returns the most common values of a property.
	Top(ctx context.Context, q TopQuery) ([]*TopItem, error)

	// Overview returns the web analytics totals.
	Overview(ctx context.Context, q Query) (*Overview, error)

	// Funnel returns the number of persons that completed each of the steps in order.
	Funnel(ctx context.Context, q FunnelQuery) ([]*FunnelStep, error)

	// Optimize performs periodic maintenance (e.g. merging small files).
	Optimize(ctx context.Context) error

	// DeleteBefore deletes the events older than the specified date.
	//
	// The granularity depends on the provider but newer events are never deleted.
	DeleteBefore(ctx context.Context, t time.Time) error

	// Truncate deletes all events.
	Truncate(ctx context.Context) error

	// Close releases the driver resources.
	Close() error
}
