//go:build cgo && duckdb

// Package duckdbstore implements a [store.Driver] that persists the events in a DuckDB database.
//
// It requires CGO and the "duckdb" build tag, e.g.:
//
//	CGO_ENABLED=1 go build -tags duckdb ./examples/base
package duckdbstore

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/duckdb/duckdb-go/v2"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
)

// Available reports whether the DuckDB provider is compiled in the executable.
const Available = true

var _ store.Driver = (*Store)(nil)

const schema = `
CREATE TABLE IF NOT EXISTS events (
	uuid        VARCHAR NOT NULL,
	event       VARCHAR NOT NULL,
	distinct_id VARCHAR NOT NULL,
	session_id  VARCHAR NOT NULL,
	timestamp   TIMESTAMP NOT NULL,
	received_at TIMESTAMP NOT NULL,
	url         VARCHAR NOT NULL,
	host        VARCHAR NOT NULL,
	path        VARCHAR NOT NULL,
	referrer    VARCHAR NOT NULL,
	browser     VARCHAR NOT NULL,
	os          VARCHAR NOT NULL,
	device_type VARCHAR NOT NULL,
	country     VARCHAR NOT NULL,
	utm_source  VARCHAR NOT NULL,
	lib         VARCHAR NOT NULL,
	properties  VARCHAR NOT NULL
);
CREATE TABLE IF NOT EXISTS aliases (distinct_id VARCHAR NOT NULL, person VARCHAR NOT NULL);
`

// Store is a DuckDB events store.
type Store struct {
	db *sql.DB

	// aliasesMu protects the aliases table: the queries that join it hold the read lock.
	aliasesMu      sync.RWMutex
	aliasesVersion int64
	aliasesLoaded  bool
}

// New opens (or creates) the DuckDB database at the specified path.
func New(path string) (store.Driver, error) {
	if err := os.MkdirAll(filepath.Dir(path), os.ModePerm); err != nil {
		return nil, err
	}

	connector, err := duckdb.NewConnector(path, func(execer driver.ExecerContext) error {
		// everything needed is bundled so never reach the network or other files
		for _, q := range []string{
			"SET autoinstall_known_extensions = false",
			"SET autoload_known_extensions = false",
		} {
			if _, err := execer.ExecContext(context.Background(), q, nil); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("failed to open the DuckDB database: %w", err)
	}

	db := sql.OpenDB(connector)

	if _, err := db.Exec(schema); err != nil {
		return nil, errors.Join(fmt.Errorf("failed to initialize the DuckDB database: %w", err), db.Close())
	}

	return &Store{db: db}, nil
}

// Close implements [store.Driver].
func (s *Store) Close() error {
	_, checkpointErr := s.db.Exec("CHECKPOINT")
	return errors.Join(checkpointErr, s.db.Close())
}

// appendRows bulk inserts rows in a single transaction.
func (s *Store) appendRows(ctx context.Context, table string, total int, row func(i int) []driver.Value) error {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	return conn.Raw(func(raw any) error {
		appender, err := duckdb.NewAppenderFromConn(raw.(driver.Conn), "", table)
		if err != nil {
			return err
		}
		for i := range total {
			if err := appender.AppendRow(row(i)...); err != nil {
				return errors.Join(err, appender.Clear(), appender.Close())
			}
		}
		return appender.Close()
	})
}

// Insert implements [store.Driver].
func (s *Store) Insert(ctx context.Context, events []*store.Event) error {
	err := s.appendRows(ctx, "events", len(events), func(i int) []driver.Value {
		e := events[i]
		return []driver.Value{
			e.UUID, e.Event, e.DistinctID, e.SessionID, e.Timestamp.UTC(), e.ReceivedAt.UTC(),
			e.URL, e.Host, e.Path, e.Referrer, e.Browser, e.OS, e.DeviceType, e.Country, e.UTMSource, e.Lib,
			string(e.Properties),
		}
	})
	if err != nil {
		return fmt.Errorf("failed to insert the analytics events: %w", err)
	}
	return nil
}

// Optimize implements [store.Driver].
func (s *Store) Optimize(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, "CHECKPOINT")
	return err
}

// DeleteBefore implements [store.Driver].
func (s *Store) DeleteBefore(ctx context.Context, t time.Time) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM events WHERE timestamp < make_timestamp(CAST(? AS BIGINT))", t.UnixMicro())
	return err
}

// Truncate implements [store.Driver].
func (s *Store) Truncate(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM events")
	return err
}

// -------------------------------------------------------------------

// builder is a tiny helper to construct a query with its positional arguments.
type builder struct {
	strings.Builder
	args []any
}

func (b *builder) add(sql string, args ...any) *builder {
	b.WriteString(sql)
	b.args = append(b.args, args...)
	return b
}

// value writes the string expression of the specified event property.
func (b *builder) value(property string) *builder {
	if column, ok := store.Columns[property]; ok {
		return b.add("e." + column) // from a fixed list
	}

	// JSON pointer
	escaped := strings.NewReplacer("~", "~0", "/", "~1").Replace(property)

	return b.add("coalesce(json_extract_string(e.properties, CAST(? AS VARCHAR)), '')", "/"+escaped)
}

func (b *builder) filter(f store.Filter) {
	switch f.Operator {
	case store.OpEq:
		b.value(f.Property).add(" = ?", f.Value)
	case store.OpNeq:
		b.value(f.Property).add(" <> ?", f.Value)
	case store.OpContains:
		b.add("contains(lower(").value(f.Property).add("), CAST(? AS VARCHAR))", strings.ToLower(f.Value))
	case store.OpNotContains:
		b.add("NOT contains(lower(").value(f.Property).add("), CAST(? AS VARCHAR))", strings.ToLower(f.Value))
	case store.OpGt, store.OpLt:
		op := " > "
		if f.Operator == store.OpLt {
			op = " < "
		}
		number, _ := strconv.ParseFloat(f.Value, 64) // already validated
		b.add("coalesce(try_cast(").value(f.Property).add(" AS DOUBLE)"+op+"?, false)", number)
	case store.OpSet:
		b.value(f.Property).add(" <> ''")
	case store.OpNotSet:
		b.value(f.Property).add(" = ''")
	default:
		b.add("false")
	}
}

func (b *builder) in(expr string, values []string) *builder {
	b.add(expr + " IN (")
	for i, v := range values {
		if i > 0 {
			b.add(", ")
		}
		b.add("?", v)
	}
	return b.add(")")
}

// where writes the conditions of the shared query (without the end of the range).
func (b *builder) where(q store.Query) *builder {
	b.add(" WHERE e.timestamp >= make_timestamp(CAST(? AS BIGINT))", q.From.UnixMicro())
	if len(q.Events) > 0 {
		b.add(" AND ").in("e.event", q.Events)
	}
	for _, f := range q.Filters {
		b.add(" AND ").filter(f)
	}
	return b
}

func (b *builder) before(q store.Query) *builder {
	return b.add(" AND e.timestamp < make_timestamp(CAST(? AS BIGINT))", q.To.UnixMicro())
}

const (
	personExpr = "coalesce(a.person, e.distinct_id)"
	personJoin = " LEFT JOIN aliases a ON a.distinct_id = e.distinct_id"
)

// withAliases calls fn while the aliases table is in sync with the provided snapshot.
func (s *Store) withAliases(ctx context.Context, aliases *store.Aliases, fn func() error) error {
	if aliases == nil {
		aliases = &store.Aliases{}
	}

	s.aliasesMu.RLock()
	if s.aliasesLoaded && s.aliasesVersion == aliases.Version {
		defer s.aliasesMu.RUnlock()
		return fn()
	}
	s.aliasesMu.RUnlock()

	s.aliasesMu.Lock()
	defer s.aliasesMu.Unlock()

	if !s.aliasesLoaded || s.aliasesVersion != aliases.Version {
		s.aliasesLoaded = false

		if _, err := s.db.ExecContext(ctx, "DELETE FROM aliases"); err != nil {
			return err
		}

		rows := make([][]driver.Value, 0, len(aliases.Map))
		for id, person := range aliases.Map {
			rows = append(rows, []driver.Value{id, person})
		}
		if err := s.appendRows(ctx, "aliases", len(rows), func(i int) []driver.Value { return rows[i] }); err != nil {
			return err
		}

		s.aliasesVersion = aliases.Version
		s.aliasesLoaded = true
	}

	return fn()
}

func (s *Store) query(ctx context.Context, b *builder, scan func(rows *sql.Rows) error) error {
	rows, err := s.db.QueryContext(ctx, b.String(), b.args...)
	if err != nil {
		return fmt.Errorf("failed to query the analytics events: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		if err := scan(rows); err != nil {
			return err
		}
	}

	return rows.Err()
}

// Events implements [store.Driver].
func (s *Store) Events(ctx context.Context, q store.EventsQuery) ([]*store.Event, error) {
	b := new(builder)
	b.add(`SELECT e.uuid, e.event, e.distinct_id, e.session_id, e.timestamp, e.received_at,
		e.url, e.host, e.path, e.referrer, e.browser, e.os, e.device_type, e.country, e.utm_source, e.lib, e.properties
		FROM events e`).where(q.Query)

	if q.BeforeUUID == "" {
		b.before(q.Query)
	} else {
		to := q.To.UnixMicro()
		b.add(` AND (e.timestamp < make_timestamp(CAST(? AS BIGINT))
			OR (e.timestamp = make_timestamp(CAST(? AS BIGINT)) AND e.uuid < ?))`, to, to, q.BeforeUUID)
	}

	if len(q.DistinctIDs) > 0 {
		b.add(" AND ").in("e.distinct_id", q.DistinctIDs)
	}

	b.add(" ORDER BY e.timestamp DESC, e.uuid DESC LIMIT " + strconv.Itoa(q.Limit))

	result := []*store.Event{}
	err := s.query(ctx, b, func(rows *sql.Rows) error {
		e := new(store.Event)
		var props string
		err := rows.Scan(
			&e.UUID, &e.Event, &e.DistinctID, &e.SessionID, &e.Timestamp, &e.ReceivedAt,
			&e.URL, &e.Host, &e.Path, &e.Referrer, &e.Browser, &e.OS, &e.DeviceType, &e.Country, &e.UTMSource, &e.Lib,
			&props,
		)
		e.Properties = []byte(props)
		result = append(result, e)
		return err
	})

	return result, err
}

// Trends implements [store.Driver].
func (s *Store) Trends(ctx context.Context, q store.TrendsQuery) (*store.Trends, error) {
	var aggregate string
	switch q.Metric {
	case store.MetricUsers:
		aggregate = "count(DISTINCT person)"
	case store.MetricSessions:
		aggregate = "count(DISTINCT session_id)"
	case store.MetricSum:
		aggregate = "sum(n)"
	case store.MetricAvg:
		aggregate = "avg(n)"
	default:
		aggregate = "count(*)"
	}

	b := new(builder)
	b.add("WITH buckets(idx, start) AS (VALUES ")
	for i, t := range q.Buckets {
		if i > 0 {
			b.add(", ")
		}
		fmt.Fprintf(b, "(%d, make_timestamp(CAST(%d AS BIGINT)))", i, t.UnixMicro())
	}

	b.add("), matched AS (SELECT e.timestamp, e.session_id, " + personExpr + " AS person, ")
	if q.Breakdown != "" {
		b.value(q.Breakdown)
	} else {
		b.add("''")
	}
	b.add(" AS label, ")
	if q.MetricProperty != "" {
		b.add("try_cast(").value(q.MetricProperty).add(" AS DOUBLE)")
	} else {
		b.add("1.0")
	}
	b.add(" AS n FROM events e" + personJoin).where(q.Query).before(q.Query)
	if q.Metric == store.MetricSessions {
		b.add(" AND e.session_id <> ''")
	}

	b.add("), bucketed AS (SELECT m.*, b.idx FROM matched m ASOF JOIN buckets b ON m.timestamp >= b.start")
	if q.Metric == store.MetricSum || q.Metric == store.MetricAvg {
		b.add(" WHERE m.n IS NOT NULL AND isfinite(m.n)")
	}

	// the rows with a NULL idx are the totals of the entire range
	b.add(`), totals AS (SELECT label, CAST(NULL AS INTEGER) AS idx, CAST(` + aggregate + ` AS DOUBLE) AS v FROM bucketed
			GROUP BY label ORDER BY v DESC, label LIMIT ` + strconv.Itoa(q.Limit) + `)
		SELECT * FROM totals
		UNION ALL
		SELECT label, idx, CAST(` + aggregate + ` AS DOUBLE) FROM bucketed WHERE label IN (SELECT label FROM totals) GROUP BY label, idx`)

	byLabel := map[string]*store.TrendsSeries{}

	err := s.withAliases(ctx, q.Aliases, func() error {
		return s.query(ctx, b, func(rows *sql.Rows) error {
			var label string
			var idx sql.NullInt64
			var v float64
			if err := rows.Scan(&label, &idx, &v); err != nil {
				return err
			}

			item := byLabel[label]
			if item == nil {
				item = &store.TrendsSeries{Label: label, Data: make([]float64, len(q.Buckets))}
				byLabel[label] = item
			}
			if idx.Valid {
				item.Data[idx.Int64] = v
			} else {
				item.Total = v
			}
			return nil
		})
	})
	if err != nil {
		return nil, err
	}

	series := make([]*store.TrendsSeries, 0, len(byLabel))
	for _, item := range byLabel {
		series = append(series, item)
	}

	return store.NewTrends(q, series), nil
}

// Top implements [store.Driver].
func (s *Store) Top(ctx context.Context, q store.TopQuery) ([]*store.TopItem, error) {
	b := new(builder)
	b.add("WITH matched AS (SELECT ").value(q.Property)
	b.add(" AS v, " + personExpr + " AS person, e.timestamp FROM events e" + personJoin).where(q.Query).before(q.Query)
	b.add(`) SELECT v, count(*) AS total, count(DISTINCT person), max(timestamp) FROM matched WHERE v <> ''
		GROUP BY v ORDER BY total DESC, v LIMIT ` + strconv.Itoa(q.Limit))

	result := []*store.TopItem{}
	err := s.withAliases(ctx, q.Aliases, func() error {
		return s.query(ctx, b, func(rows *sql.Rows) error {
			item := new(store.TopItem)
			result = append(result, item)
			return rows.Scan(&item.Value, &item.Events, &item.Users, &item.Last)
		})
	})

	return result, err
}

// Overview implements [store.Driver].
func (s *Store) Overview(ctx context.Context, q store.Query) (*store.Overview, error) {
	b := new(builder)
	b.add("WITH matched AS (SELECT e.event, e.session_id, e.timestamp, " + personExpr + " AS person FROM events e" + personJoin)
	b.where(q).before(q)
	b.add(`), sessions AS (
			SELECT epoch_us(max(timestamp)) - epoch_us(min(timestamp)) AS duration, count(*) FILTER (event = ?) AS pageviews
			FROM matched WHERE session_id <> '' GROUP BY session_id
		)
		SELECT
			(SELECT count(*) FROM matched),
			(SELECT count(*) FROM matched WHERE event = ?),
			(SELECT count(DISTINCT person) FROM matched),
			(SELECT count(*) FROM sessions),
			coalesce((SELECT avg(duration) FROM sessions), 0) / 1000000,
			coalesce((SELECT avg(CASE WHEN pageviews = 1 AND duration < ? THEN 1.0 ELSE 0.0 END) FROM sessions WHERE pageviews > 0), 0)`,
		store.EventPageview, store.EventPageview, store.BounceDuration.Microseconds(),
	)

	result := new(store.Overview)
	err := s.withAliases(ctx, q.Aliases, func() error {
		return s.query(ctx, b, func(rows *sql.Rows) error {
			return rows.Scan(
				&result.Events, &result.Pageviews, &result.Users, &result.Sessions,
				&result.AvgSessionDuration, &result.BounceRate,
			)
		})
	})

	return result, err
}

// Funnel implements [store.Driver].
func (s *Store) Funnel(ctx context.Context, q store.FunnelQuery) ([]*store.FunnelStep, error) {
	b := new(builder)
	b.add("SELECT * FROM (SELECT " + personExpr + " AS person, e.timestamp, CAST(")
	for i, step := range q.Steps {
		if i > 0 {
			b.add(" + ")
		}
		b.add("CASE WHEN e.event = ?", step.Event)
		for _, f := range step.Filters {
			b.add(" AND ").filter(f)
		}
		b.add(" THEN " + strconv.Itoa(1<<i) + " ELSE 0 END")
	}
	b.add(" AS BIGINT) AS steps FROM events e" + personJoin).where(q.Query).before(q.Query)
	b.add(") WHERE steps > 0")

	persons := map[string][]store.FunnelHit{}
	err := s.withAliases(ctx, q.Aliases, func() error {
		return s.query(ctx, b, func(rows *sql.Rows) error {
			var person string
			var ts time.Time
			var steps int64
			if err := rows.Scan(&person, &ts, &steps); err != nil {
				return err
			}
			persons[person] = append(persons[person], store.FunnelHit{Time: ts, Steps: uint32(steps)})
			return nil
		})
	})
	if err != nil {
		return nil, err
	}

	return store.ComputeFunnel(q, persons), nil
}
