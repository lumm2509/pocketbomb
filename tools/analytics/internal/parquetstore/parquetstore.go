// Package parquetstore implements a [store.Driver] that persists the
// events as Parquet files partitioned by date.
//
// Layout:
//
//	events/date=2026-01-31/{start}-{end}.parquet
//
// where start and end are the first and last sequence numbers of the merged inserts.
// The files are immutable: an insert always creates a new file and [Store.Optimize] merges
// the small ones. If the process is terminated in the middle of a merge, the leftover
// source files are recognized (and removed) on the next start because their range is
// covered by the range of the merged file.
package parquetstore

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/lumm2509/pocketbomb/tools/analytics/store"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/parquet-go/parquet-go"
	"github.com/parquet-go/parquet-go/compress/zstd"
	"golang.org/x/sync/errgroup"
)

const (
	rootPrefix = "events/"
	dateLayout = "2006-01-02"

	// files smaller than this size are candidates for merge
	smallFileSize = 16 << 20

	// min number of consecutive small files of the current day to trigger a merge
	minMergeFiles = 8

	readBatchSize = 1024
)

var _ store.Driver = (*Store)(nil)

var fileKeyRegex = regexp.MustCompile(`^events/date=(\d{4}-\d{2}-\d{2})/(\d{19})-(\d{19})\.parquet$`)

// leanRow contains only the columns needed by most of the queries.
type leanRow struct {
	Event      string `parquet:"event,dict,zstd"`
	DistinctID string `parquet:"distinct_id,dict,zstd"`
	SessionID  string `parquet:"session_id,dict,zstd"`
	Timestamp  int64  `parquet:"timestamp,timestamp(microsecond),delta,zstd"`
	URL        string `parquet:"url,dict,zstd"`
	Host       string `parquet:"host,dict,zstd"`
	Path       string `parquet:"path,dict,zstd"`
	Referrer   string `parquet:"referrer,dict,zstd"`
	Browser    string `parquet:"browser,dict,zstd"`
	OS         string `parquet:"os,dict,zstd"`
	DeviceType string `parquet:"device_type,dict,zstd"`
	Country    string `parquet:"country,dict,zstd"`
	UTMSource  string `parquet:"utm_source,dict,zstd"`
	Lib        string `parquet:"lib,dict,zstd"`
}

type fullRow struct {
	leanRow

	UUID       string `parquet:"uuid,zstd"`
	ReceivedAt int64  `parquet:"received_at,timestamp(microsecond),delta,zstd"`
	Properties string `parquet:"properties,zstd"`
}

func (r *leanRow) fill(e *store.Event) {
	*e = store.Event{
		Event:      r.Event,
		DistinctID: r.DistinctID,
		SessionID:  r.SessionID,
		Timestamp:  time.UnixMicro(r.Timestamp).UTC(),
		URL:        r.URL,
		Host:       r.Host,
		Path:       r.Path,
		Referrer:   r.Referrer,
		Browser:    r.Browser,
		OS:         r.OS,
		DeviceType: r.DeviceType,
		Country:    r.Country,
		UTMSource:  r.UTMSource,
		Lib:        r.Lib,
	}
}

func (r *fullRow) fill(e *store.Event) {
	r.leanRow.fill(e)
	e.UUID = r.UUID
	e.ReceivedAt = time.UnixMicro(r.ReceivedAt).UTC()
	e.Properties = []byte(r.Properties)
}

func newRow(e *store.Event) fullRow {
	return fullRow{
		leanRow: leanRow{
			Event:      e.Event,
			DistinctID: e.DistinctID,
			SessionID:  e.SessionID,
			Timestamp:  e.Timestamp.UnixMicro(),
			URL:        e.URL,
			Host:       e.Host,
			Path:       e.Path,
			Referrer:   e.Referrer,
			Browser:    e.Browser,
			OS:         e.OS,
			DeviceType: e.DeviceType,
			Country:    e.Country,
			UTMSource:  e.UTMSource,
			Lib:        e.Lib,
		},
		UUID:       e.UUID,
		ReceivedAt: e.ReceivedAt.UnixMicro(),
		Properties: string(e.Properties),
	}
}

type file struct {
	key        string
	date       string
	start, end int64
	size       int64
}

func (f *file) covers(other *file) bool {
	return f != other && f.date == other.date && f.start <= other.start && f.end >= other.end
}

// Store is a Parquet files events store.
type Store struct {
	fsys *filesystem.System

	// mu protects the files index.
	//
	// The queries hold the read lock until all of their files are read,
	// so that a file is never deleted while it is being used.
	mu    sync.RWMutex
	files []*file // sorted by date and start

	// writeMu serializes the operations that change the files.
	writeMu sync.Mutex
	lastSeq int64
}

// New creates a new store and loads the index of the existing files.
func New(fsys *filesystem.System) (*Store, error) {
	s := &Store{fsys: fsys}

	objects, err := fsys.List(rootPrefix)
	if err != nil {
		return nil, fmt.Errorf("failed to list the analytics files: %w", err)
	}

	for _, obj := range objects {
		m := fileKeyRegex.FindStringSubmatch(obj.Key)
		if m == nil {
			continue
		}
		start, _ := strconv.ParseInt(m[2], 10, 64)
		end, _ := strconv.ParseInt(m[3], 10, 64)
		s.files = append(s.files, &file{key: obj.Key, date: m[1], start: start, end: end, size: obj.Size})
		s.lastSeq = max(s.lastSeq, end)
	}

	// remove the leftovers from an interrupted merge
	var leftovers []*file
	s.files = slices.DeleteFunc(s.files, func(f *file) bool {
		covered := slices.ContainsFunc(s.files, func(other *file) bool { return other.covers(f) })
		if covered {
			leftovers = append(leftovers, f)
		}
		return covered
	})
	for _, f := range leftovers {
		_ = fsys.Delete(f.key) // will be retried on the next start
	}

	s.sortFiles()

	return s, nil
}

func (s *Store) sortFiles() {
	slices.SortFunc(s.files, func(a, b *file) int {
		return cmp.Or(cmp.Compare(a.date, b.date), cmp.Compare(a.start, b.start))
	})
}

// Close implements [store.Driver].
func (s *Store) Close() error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	s.mu.Lock()
	defer s.mu.Unlock()

	return s.fsys.Close()
}

// Insert implements [store.Driver].
func (s *Store) Insert(ctx context.Context, events []*store.Event) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	partitions := map[string][]fullRow{}
	for _, e := range events {
		date := e.Timestamp.UTC().Format(dateLayout)
		partitions[date] = append(partitions[date], newRow(e))
	}

	s.lastSeq = max(s.lastSeq+1, time.Now().UnixNano())

	created := make([]*file, 0, len(partitions))
	for date, rows := range partitions {
		f, err := s.write(date, s.lastSeq, s.lastSeq, rows)
		if err != nil {
			// the insert is all or nothing
			for _, c := range created {
				_ = s.fsys.Delete(c.key)
			}
			return err
		}
		created = append(created, f)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.files = append(s.files, created...)
	s.sortFiles()

	return nil
}

func (s *Store) write(date string, start, end int64, rows []fullRow) (*file, error) {
	slices.SortStableFunc(rows, func(a, b fullRow) int { return cmp.Compare(a.Timestamp, b.Timestamp) })

	buf := new(bytes.Buffer)
	w := parquet.NewGenericWriter[fullRow](buf, parquet.Compression(&zstd.Codec{}))
	if _, err := w.Write(rows); err != nil {
		return nil, fmt.Errorf("failed to encode the analytics events: %w", err)
	}
	if err := w.Close(); err != nil {
		return nil, fmt.Errorf("failed to encode the analytics events: %w", err)
	}

	f := &file{
		key:   fmt.Sprintf("%sdate=%s/%019d-%019d.parquet", rootPrefix, date, start, end),
		date:  date,
		start: start,
		end:   end,
		size:  int64(buf.Len()),
	}

	if err := s.fsys.Upload(buf.Bytes(), f.key); err != nil {
		return nil, fmt.Errorf("failed to write the analytics file %q: %w", f.key, err)
	}

	return f, nil
}

func (s *Store) download(f *file) ([]byte, error) {
	r, err := s.fsys.GetReader(f.key)
	if err != nil {
		return nil, fmt.Errorf("failed to open the analytics file %q: %w", f.key, err)
	}
	defer r.Close()

	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("failed to read the analytics file %q: %w", f.key, err)
	}

	return raw, nil
}

// Optimize implements [store.Driver] by merging the consecutive small files of each date.
func (s *Store) Optimize(ctx context.Context) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	s.mu.RLock()
	groups := mergeCandidates(s.files, time.Now().UTC().Format(dateLayout))
	s.mu.RUnlock()

	for _, group := range groups {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := s.merge(group); err != nil {
			return err
		}
	}

	return nil
}

func mergeCandidates(files []*file, today string) [][]*file {
	var result [][]*file
	var group []*file
	var size int64

	flush := func() {
		minFiles := minMergeFiles
		if len(group) > 0 && group[0].date < today {
			minFiles = 2 // most likely there will be no more events
		}
		if len(group) >= minFiles {
			result = append(result, group)
		}
		group, size = nil, 0
	}

	for _, f := range files {
		if len(group) > 0 && (group[0].date != f.date || f.size >= smallFileSize || size+f.size > 2*smallFileSize) {
			flush()
		}
		if f.size < smallFileSize {
			group = append(group, f)
			size += f.size
		}
	}
	flush()

	return result
}

func (s *Store) merge(group []*file) error {
	var rows []fullRow
	for _, f := range group {
		raw, err := s.download(f)
		if err != nil {
			return err
		}
		fileRows, err := parquet.Read[fullRow](bytes.NewReader(raw), int64(len(raw)))
		if err != nil {
			return fmt.Errorf("failed to decode the analytics file %q: %w", f.key, err)
		}
		rows = append(rows, fileRows...)
	}

	merged, err := s.write(group[0].date, group[0].start, group[len(group)-1].end, rows)
	if err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.files = slices.DeleteFunc(s.files, func(f *file) bool { return slices.Contains(group, f) })
	s.files = append(s.files, merged)
	s.sortFiles()

	var errs []error
	for _, f := range group {
		errs = append(errs, s.fsys.Delete(f.key))
	}

	return errors.Join(errs...)
}

// DeleteBefore implements [store.Driver] by deleting the files of the dates before the specified one.
func (s *Store) DeleteBefore(ctx context.Context, t time.Time) error {
	date := t.UTC().Format(dateLayout)
	return s.deleteFiles(func(f *file) bool { return f.date < date })
}

// Truncate implements [store.Driver].
func (s *Store) Truncate(ctx context.Context) error {
	return s.deleteFiles(func(f *file) bool { return true })
}

func (s *Store) deleteFiles(match func(f *file) bool) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	s.mu.Lock()
	defer s.mu.Unlock()

	var errs []error
	s.files = slices.DeleteFunc(s.files, func(f *file) bool {
		if !match(f) {
			return false
		}
		if err := s.fsys.Delete(f.key); err != nil && !errors.Is(err, filesystem.ErrNotFound) {
			errs = append(errs, err)
			return false
		}
		return true
	})

	return errors.Join(errs...)
}

// -------------------------------------------------------------------

// scan calls fn for every event that satisfies the query range, events and filters.
//
// fn is never called concurrently but the events order is not guaranteed.
// The event and its matcher are valid only until fn returns.
func (s *Store) scan(ctx context.Context, q store.Query, full bool, fn func(e *store.Event, m *store.Matcher)) error {
	s.mu.RLock()
	defer s.mu.RUnlock()

	return s.scanFiles(ctx, s.rangeFiles(q), q, full, fn)
}

// rangeFiles returns the files that could have events in the query range.
func (s *Store) rangeFiles(q store.Query) []*file {
	from := q.From.UTC().Format(dateLayout)
	to := q.To.UTC().Format(dateLayout)

	var result []*file
	for _, f := range s.files {
		if f.date >= from && f.date <= to {
			result = append(result, f)
		}
	}
	return result
}

func (s *Store) scanFiles(ctx context.Context, files []*file, q store.Query, full bool, fn func(e *store.Event, m *store.Matcher)) error {
	if usesProperties(q.Filters) {
		full = true
	}

	var fnMu sync.Mutex

	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(min(runtime.GOMAXPROCS(0), 8))

	for _, f := range files {
		group.Go(func() error {
			if err := ctx.Err(); err != nil {
				return err
			}

			raw, err := s.download(f)
			if err != nil {
				return err
			}

			if full {
				err = readRows(ctx, raw, q, &fnMu, (*fullRow).fill, fn)
			} else {
				err = readRows(ctx, raw, q, &fnMu, (*leanRow).fill, fn)
			}
			if err != nil {
				return fmt.Errorf("failed to scan the analytics file %q: %w", f.key, err)
			}

			return nil
		})
	}

	return group.Wait()
}

func readRows[T any](
	ctx context.Context,
	raw []byte,
	q store.Query,
	fnMu *sync.Mutex,
	fill func(row *T, e *store.Event),
	fn func(e *store.Event, m *store.Matcher),
) error {
	reader := parquet.NewGenericReader[T](bytes.NewReader(raw))
	defer reader.Close()

	var names map[string]struct{}
	if len(q.Events) > 0 {
		names = make(map[string]struct{}, len(q.Events))
		for _, name := range q.Events {
			names[name] = struct{}{}
		}
	}

	rows := make([]T, readBatchSize)
	events := make([]store.Event, readBatchSize)
	matchers := make([]store.Matcher, readBatchSize)

	for {
		if err := ctx.Err(); err != nil {
			return err
		}

		n, err := reader.Read(rows)
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}

		total := 0
		for i := range n {
			e, m := &events[total], &matchers[total]
			fill(&rows[i], e)

			// note: To is inclusive here only for the events pagination (see [store.EventsQuery.Before])
			if e.Timestamp.Before(q.From) || e.Timestamp.After(q.To) {
				continue
			}
			if names != nil {
				if _, ok := names[e.Event]; !ok {
					continue
				}
			}
			m.Reset(e)
			if !m.Match(q.Filters) {
				continue
			}
			total++
		}

		if total > 0 {
			fnMu.Lock()
			for i := range total {
				fn(&events[i], &matchers[i])
			}
			fnMu.Unlock()
		}

		if err != nil || n == 0 {
			return nil
		}
	}
}

func usesProperties(filters []store.Filter) bool {
	return slices.ContainsFunc(filters, func(f store.Filter) bool { return isProperty(f.Property) })
}

// isProperty reports whether the property is available only in the properties JSON.
func isProperty(name string) bool {
	_, ok := store.Columns[name]
	return name != "" && !ok
}

// -------------------------------------------------------------------

func compareEvents(a, b *store.Event) int {
	return cmp.Or(b.Timestamp.Compare(a.Timestamp), cmp.Compare(b.UUID, a.UUID))
}

// Events implements [store.Driver].
func (s *Store) Events(ctx context.Context, q store.EventsQuery) ([]*store.Event, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var persons map[string]struct{}
	if len(q.DistinctIDs) > 0 {
		persons = make(map[string]struct{}, len(q.DistinctIDs))
		for _, id := range q.DistinctIDs {
			persons[id] = struct{}{}
		}
	}

	files := s.rangeFiles(q.Query)
	result := []*store.Event{}

	// from the newest to the oldest date until there are enough events
	for len(files) > 0 && len(result) < q.Limit {
		date := files[len(files)-1].date
		i := slices.IndexFunc(files, func(f *file) bool { return f.date == date })

		var found []*store.Event
		err := s.scanFiles(ctx, files[i:], q.Query, true, func(e *store.Event, _ *store.Matcher) {
			if !q.Before(e) {
				return
			}
			if persons != nil {
				if _, ok := persons[e.DistinctID]; !ok {
					return
				}
			}

			clone := *e
			found = append(found, &clone)

			// keep only the needed ones to limit the memory usage
			if len(found) >= 4*q.Limit {
				slices.SortFunc(found, compareEvents)
				clear(found[q.Limit:])
				found = found[:q.Limit]
			}
		})
		if err != nil {
			return nil, err
		}

		slices.SortFunc(found, compareEvents)
		result = append(result, found...)
		files = files[:i]
	}

	return result[:min(len(result), q.Limit)], nil
}

type set map[string]struct{}

func (s set) add(v string) { s[v] = struct{}{} }

type trendsValue struct {
	total  float64
	count  int64
	unique set
}

func (v *trendsValue) result(metric string) float64 {
	switch metric {
	case store.MetricUsers, store.MetricSessions:
		return float64(len(v.unique))
	case store.MetricAvg:
		if v.count == 0 {
			return 0
		}
		return v.total / float64(v.count)
	}
	return v.total
}

// Trends implements [store.Driver].
func (s *Store) Trends(ctx context.Context, q store.TrendsQuery) (*store.Trends, error) {
	type group struct {
		total trendsValue
		data  []trendsValue
	}

	groups := map[string]*group{}
	full := isProperty(q.Breakdown) || isProperty(q.MetricProperty)

	err := s.scan(ctx, q.Query, full, func(e *store.Event, m *store.Matcher) {
		if !e.Timestamp.Before(q.To) {
			return
		}
		bucket := q.Bucket(e.Timestamp)
		if bucket < 0 {
			return
		}

		var unique string
		value := 1.0

		switch q.Metric {
		case store.MetricUsers:
			unique = q.Aliases.Person(e.DistinctID)
		case store.MetricSessions:
			if unique = e.SessionID; unique == "" {
				return
			}
		case store.MetricSum, store.MetricAvg:
			v, err := strconv.ParseFloat(m.Value(q.MetricProperty), 64)
			if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
				return
			}
			value = v
		}

		label := ""
		if q.Breakdown != "" {
			label = m.Value(q.Breakdown)
		}

		g := groups[label]
		if g == nil {
			g = &group{data: make([]trendsValue, len(q.Buckets))}
			groups[label] = g
		}

		for _, v := range []*trendsValue{&g.total, &g.data[bucket]} {
			v.total += value
			v.count++
			if unique != "" {
				if v.unique == nil {
					v.unique = set{}
				}
				v.unique.add(unique)
			}
		}
	})
	if err != nil {
		return nil, err
	}

	series := make([]*store.TrendsSeries, 0, len(groups))
	for label, g := range groups {
		item := &store.TrendsSeries{Label: label, Total: g.total.result(q.Metric), Data: make([]float64, len(g.data))}
		for i := range g.data {
			item.Data[i] = g.data[i].result(q.Metric)
		}
		series = append(series, item)
	}

	return store.NewTrends(q, series), nil
}

// Top implements [store.Driver].
func (s *Store) Top(ctx context.Context, q store.TopQuery) ([]*store.TopItem, error) {
	type group struct {
		item  *store.TopItem
		users set
	}

	groups := map[string]*group{}

	err := s.scan(ctx, q.Query, isProperty(q.Property), func(e *store.Event, m *store.Matcher) {
		if !e.Timestamp.Before(q.To) {
			return
		}
		value := m.Value(q.Property)
		if value == "" {
			return
		}

		g := groups[value]
		if g == nil {
			g = &group{item: &store.TopItem{Value: value}, users: set{}}
			groups[value] = g
		}

		g.item.Events++
		g.users.add(q.Aliases.Person(e.DistinctID))
		if e.Timestamp.After(g.item.Last) {
			g.item.Last = e.Timestamp
		}
	})
	if err != nil {
		return nil, err
	}

	result := make([]*store.TopItem, 0, len(groups))
	for _, g := range groups {
		g.item.Users = int64(len(g.users))
		result = append(result, g.item)
	}

	slices.SortFunc(result, func(a, b *store.TopItem) int {
		return cmp.Or(cmp.Compare(b.Events, a.Events), cmp.Compare(a.Value, b.Value))
	})

	return result[:min(len(result), q.Limit)], nil
}

// Overview implements [store.Driver].
func (s *Store) Overview(ctx context.Context, q store.Query) (*store.Overview, error) {
	type session struct {
		first, last time.Time
		pageviews   int
	}

	result := &store.Overview{}
	users := set{}
	sessions := map[string]*session{}

	err := s.scan(ctx, q, false, func(e *store.Event, _ *store.Matcher) {
		if !e.Timestamp.Before(q.To) {
			return
		}

		result.Events++
		users.add(q.Aliases.Person(e.DistinctID))
		if e.Event == store.EventPageview {
			result.Pageviews++
		}

		if e.SessionID == "" {
			return
		}
		ss := sessions[e.SessionID]
		if ss == nil {
			ss = &session{first: e.Timestamp, last: e.Timestamp}
			sessions[e.SessionID] = ss
		}
		if e.Timestamp.Before(ss.first) {
			ss.first = e.Timestamp
		}
		if e.Timestamp.After(ss.last) {
			ss.last = e.Timestamp
		}
		if e.Event == store.EventPageview {
			ss.pageviews++
		}
	})
	if err != nil {
		return nil, err
	}

	var duration time.Duration
	var bounced, viewed int
	for _, ss := range sessions {
		d := ss.last.Sub(ss.first)
		duration += d
		if ss.pageviews > 0 {
			viewed++
			if ss.pageviews == 1 && d < store.BounceDuration {
				bounced++
			}
		}
	}

	result.Users = int64(len(users))
	result.Sessions = int64(len(sessions))
	if len(sessions) > 0 {
		result.AvgSessionDuration = duration.Seconds() / float64(len(sessions))
	}
	if viewed > 0 {
		result.BounceRate = float64(bounced) / float64(viewed)
	}

	return result, nil
}

// Funnel implements [store.Driver].
func (s *Store) Funnel(ctx context.Context, q store.FunnelQuery) ([]*store.FunnelStep, error) {
	full := slices.ContainsFunc(q.Steps, func(s store.FunnelQueryStep) bool { return usesProperties(s.Filters) })

	persons := map[string][]store.FunnelHit{}

	err := s.scan(ctx, q.Query, full, func(e *store.Event, m *store.Matcher) {
		if !e.Timestamp.Before(q.To) {
			return
		}

		var steps uint32
		for i, step := range q.Steps {
			if step.Event == e.Event && m.Match(step.Filters) {
				steps |= 1 << i
			}
		}
		if steps == 0 {
			return
		}

		person := q.Aliases.Person(e.DistinctID)
		persons[person] = append(persons[person], store.FunnelHit{Time: e.Timestamp, Steps: steps})
	})
	if err != nil {
		return nil, err
	}

	return store.ComputeFunnel(q, persons), nil
}
