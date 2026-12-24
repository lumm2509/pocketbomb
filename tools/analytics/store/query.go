package store

import (
	"encoding/json/jsontext"
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Filter operators.
const (
	OpEq          = "eq"
	OpNeq         = "neq"
	OpContains    = "contains"
	OpNotContains = "not_contains"
	OpGt          = "gt"
	OpLt          = "lt"
	OpSet         = "set"
	OpNotSet      = "not_set"
)

// Operators is the list of all supported filter operators.
var Operators = []string{OpEq, OpNeq, OpContains, OpNotContains, OpGt, OpLt, OpSet, OpNotSet}

// Trends intervals.
const (
	IntervalMinute = "minute"
	IntervalHour   = "hour"
	IntervalDay    = "day"
	IntervalWeek   = "week"
	IntervalMonth  = "month"
)

// Trends metrics.
const (
	MetricTotal    = "total"    // number of events
	MetricUsers    = "users"    // unique persons
	MetricSessions = "sessions" // unique sessions
	MetricSum      = "sum"      // sum of a numeric property
	MetricAvg      = "avg"      // average of a numeric property
)

const (
	// MaxBuckets is the max number of time buckets of a single trends query.
	MaxBuckets = 1500

	// MaxFunnelSteps is the max number of steps of a funnel query.
	MaxFunnelSteps = 10

	maxFilters = 20
	maxLimit   = 500
)

// Filter defines a single event property condition.
type Filter struct {
	// Property is an event property name
	// ("event" and "distinct_id" could be also used).
	Property string `json:"property"`
	Operator string `json:"operator"`
	Value    string `json:"value"`
}

// Match checks whether a property value satisfies the filter.
func (f Filter) Match(value string) bool {
	switch f.Operator {
	case OpEq:
		return value == f.Value
	case OpNeq:
		return value != f.Value
	case OpContains:
		return strings.Contains(strings.ToLower(value), strings.ToLower(f.Value))
	case OpNotContains:
		return !strings.Contains(strings.ToLower(value), strings.ToLower(f.Value))
	case OpGt, OpLt:
		a, aErr := strconv.ParseFloat(value, 64)
		b, bErr := strconv.ParseFloat(f.Value, 64)
		if aErr != nil || bErr != nil {
			return false
		}
		if f.Operator == OpGt {
			return a > b
		}
		return a < b
	case OpSet:
		return value != ""
	case OpNotSet:
		return value == ""
	}

	return false
}

func validateFilters(filters []Filter) error {
	if len(filters) > maxFilters {
		return fmt.Errorf("%w: too many filters", ErrInvalidQuery)
	}
	for _, f := range filters {
		if f.Property == "" {
			return fmt.Errorf("%w: missing filter property", ErrInvalidQuery)
		}
		if !slices.Contains(Operators, f.Operator) {
			return fmt.Errorf("%w: unknown filter operator %q", ErrInvalidQuery, f.Operator)
		}
		if f.Operator == OpGt || f.Operator == OpLt {
			if _, err := strconv.ParseFloat(f.Value, 64); err != nil {
				return fmt.Errorf("%w: the %q operator requires a number", ErrInvalidQuery, f.Operator)
			}
		}
	}
	return nil
}

// Query defines the events selection shared by all queries.
type Query struct {
	// From (inclusive) and To (exclusive) define the events time range.
	From time.Time `json:"from"`
	To   time.Time `json:"to"`

	// Events is an optional list of event names to select (all if empty).
	Events []string `json:"events"`

	// Filters is an optional list of conditions that must be all satisfied.
	Filters []Filter `json:"filters"`

	// Aliases maps the merged distinct ids to their person distinct id.
	//
	// It is loaded by the caller and it is never part of the user input.
	Aliases *Aliases `json:"-"`
}

// Normalize validates the query and sets its defaults.
func (q *Query) Normalize() error {
	if q.To.IsZero() {
		q.To = time.Now()
	}
	if q.From.IsZero() {
		q.From = q.To.AddDate(0, 0, -7)
	}
	if !q.From.Before(q.To) {
		return fmt.Errorf("%w: the start of the range must be before its end", ErrInvalidQuery)
	}
	return validateFilters(q.Filters)
}

// Aliases is an immutable snapshot of the merged distinct ids.
type Aliases struct {
	// Version changes every time when the snapshot content changes.
	Version int64
	Map     map[string]string
}

// Person returns the person distinct id of the specified distinct id.
func (a *Aliases) Person(distinctID string) string {
	if a != nil {
		if v, ok := a.Map[distinctID]; ok {
			return v
		}
	}
	return distinctID
}

// EventsQuery defines the latest events query.
type EventsQuery struct {
	Query

	// DistinctIDs optionally limits the result to the events of a person.
	DistinctIDs []string `json:"distinctIds"`

	Limit int `json:"limit"`

	// BeforeUUID, in combination with the To date, is used for the pagination,
	// aka. to skip the events at exactly To that were already returned.
	BeforeUUID string `json:"beforeUUID"`
}

// Normalize validates the query and sets its defaults.
func (q *EventsQuery) Normalize() error {
	if q.Limit <= 0 {
		q.Limit = 50
	}
	q.Limit = min(q.Limit, maxLimit)
	return q.Query.Normalize()
}

// Before reports whether the event is in the query range, including the pagination cursor.
func (q *EventsQuery) Before(e *Event) bool {
	if e.Timestamp.Before(q.To) {
		return true
	}
	return q.BeforeUUID != "" && e.Timestamp.Equal(q.To) && e.UUID < q.BeforeUUID
}

// TrendsQuery defines a metric over time query.
type TrendsQuery struct {
	Query

	Interval string `json:"interval"`

	// Timezone is the IANA name of the timezone used for the time buckets.
	Timezone string `json:"timezone"`

	Metric string `json:"metric"`

	// MetricProperty is the numeric property of the sum and avg metrics.
	MetricProperty string `json:"metricProperty"`

	// Breakdown is an optional property to split the series by.
	Breakdown string `json:"breakdown"`

	// Limit is the max number of returned breakdown series.
	Limit int `json:"limit"`

	// Buckets are the generated start times of the time buckets.
	Buckets []time.Time `json:"-"`
}

// Normalize validates the query, sets its defaults and generates the time buckets.
func (q *TrendsQuery) Normalize() error {
	if err := q.Query.Normalize(); err != nil {
		return err
	}

	if q.Interval == "" {
		q.Interval = IntervalDay
	}
	if q.Metric == "" {
		q.Metric = MetricTotal
	}
	if !slices.Contains([]string{MetricTotal, MetricUsers, MetricSessions, MetricSum, MetricAvg}, q.Metric) {
		return fmt.Errorf("%w: unknown metric %q", ErrInvalidQuery, q.Metric)
	}
	if (q.Metric == MetricSum || q.Metric == MetricAvg) && q.MetricProperty == "" {
		return fmt.Errorf("%w: the %q metric requires a property", ErrInvalidQuery, q.Metric)
	}
	if q.Limit <= 0 {
		q.Limit = 5
	}
	q.Limit = min(q.Limit, 25)

	loc, err := time.LoadLocation(q.Timezone)
	if err != nil {
		return fmt.Errorf("%w: unknown timezone %q", ErrInvalidQuery, q.Timezone)
	}

	q.Buckets, err = buckets(q.From.In(loc), q.To.In(loc), q.Interval)

	return err
}

// Bucket returns the index of the time bucket of the specified time.
func (q *TrendsQuery) Bucket(t time.Time) int {
	return sort.Search(len(q.Buckets), func(i int) bool { return q.Buckets[i].After(t) }) - 1
}

func buckets(from, to time.Time, interval string) ([]time.Time, error) {
	y, m, d := from.Date()
	loc := from.Location()

	var start time.Time
	var next func(t time.Time) time.Time

	switch interval {
	case IntervalMinute:
		start = from.Truncate(time.Minute)
		next = func(t time.Time) time.Time { return t.Add(time.Minute) }
	case IntervalHour:
		// note: don't use Truncate because of the timezones with a non-hour offset
		start = from.Add(-time.Duration(from.Minute())*time.Minute - time.Duration(from.Second())*time.Second - time.Duration(from.Nanosecond()))
		next = func(t time.Time) time.Time { return t.Add(time.Hour) }
	case IntervalDay:
		start = time.Date(y, m, d, 0, 0, 0, 0, loc)
		next = func(t time.Time) time.Time { return t.AddDate(0, 0, 1) }
	case IntervalWeek:
		// weeks start on Monday
		start = time.Date(y, m, d-(int(from.Weekday())+6)%7, 0, 0, 0, 0, loc)
		next = func(t time.Time) time.Time { return t.AddDate(0, 0, 7) }
	case IntervalMonth:
		start = time.Date(y, m, 1, 0, 0, 0, 0, loc)
		next = func(t time.Time) time.Time { return t.AddDate(0, 1, 0) }
	default:
		return nil, fmt.Errorf("%w: unknown interval %q", ErrInvalidQuery, interval)
	}

	result := []time.Time{}
	for t := start; t.Before(to); t = next(t) {
		if len(result) >= MaxBuckets {
			return nil, fmt.Errorf("%w: the range is too large for the %q interval", ErrInvalidQuery, interval)
		}
		result = append(result, t)
	}

	return result, nil
}

// Trends is the result of a trends query.
type Trends struct {
	Interval string          `json:"interval"`
	Buckets  []time.Time     `json:"buckets"`
	Series   []*TrendsSeries `json:"series"`
}

// TrendsSeries is a single trends series.
type TrendsSeries struct {
	// Label is the breakdown value (empty if there is no breakdown).
	Label string `json:"label"`

	// Total is the metric value of the entire range
	// (e.g. for the unique users it is not the sum of the data).
	Total float64   `json:"total"`
	Data  []float64 `json:"data"`
}

// NewTrends creates a trends result from the provided series by
// leaving only the top ones.
func NewTrends(q TrendsQuery, series []*TrendsSeries) *Trends {
	sort.Slice(series, func(i, j int) bool {
		if series[i].Total != series[j].Total {
			return series[i].Total > series[j].Total
		}
		return series[i].Label < series[j].Label
	})

	if len(series) > q.Limit {
		series = series[:q.Limit]
	}

	// there is always at least one series when there is no breakdown
	if len(series) == 0 && q.Breakdown == "" {
		series = []*TrendsSeries{{Data: make([]float64, len(q.Buckets))}}
	}
	if series == nil {
		series = []*TrendsSeries{}
	}

	return &Trends{Interval: q.Interval, Buckets: q.Buckets, Series: series}
}

// TopQuery defines the most common property values query.
type TopQuery struct {
	Query

	Property string `json:"property"`
	Limit    int    `json:"limit"`
}

// Normalize validates the query and sets its defaults.
func (q *TopQuery) Normalize() error {
	if q.Property == "" {
		return fmt.Errorf("%w: missing property", ErrInvalidQuery)
	}
	if q.Limit <= 0 {
		q.Limit = 10
	}
	q.Limit = min(q.Limit, maxLimit)
	return q.Query.Normalize()
}

// TopItem is a single most common property value.
type TopItem struct {
	Value  string    `json:"value"`
	Events int64     `json:"events"`
	Users  int64     `json:"users"`
	Last   time.Time `json:"last"`
}

// Overview contains the web analytics totals.
type Overview struct {
	Events    int64 `json:"events"`
	Pageviews int64 `json:"pageviews"`
	Users     int64 `json:"users"`
	Sessions  int64 `json:"sessions"`

	// BounceRate is the share (0-1) of the sessions with a pageview that have
	// no more than 1 pageview and lasted less than 10 seconds.
	BounceRate float64 `json:"bounceRate"`

	// AvgSessionDuration is in seconds.
	AvgSessionDuration float64 `json:"avgSessionDuration"`
}

const (
	// EventPageview is the name of the pageviews event.
	EventPageview = "$pageview"

	// BounceDuration is the max duration of a bounced session.
	BounceDuration = 10 * time.Second
)

// FunnelQuery defines a conversion funnel query.
type FunnelQuery struct {
	Query

	Steps []FunnelQueryStep `json:"steps"`

	// Window is the max number of seconds between the first and the last step.
	Window int64 `json:"window"`
}

// FunnelQueryStep defines a single funnel step.
type FunnelQueryStep struct {
	Event   string   `json:"event"`
	Filters []Filter `json:"filters"`
}

// Normalize validates the query and sets its defaults.
func (q *FunnelQuery) Normalize() error {
	if len(q.Steps) < 2 || len(q.Steps) > MaxFunnelSteps {
		return fmt.Errorf("%w: a funnel must have between 2 and %d steps", ErrInvalidQuery, MaxFunnelSteps)
	}

	q.Events = nil
	for _, s := range q.Steps {
		if s.Event == "" {
			return fmt.Errorf("%w: missing funnel step event", ErrInvalidQuery)
		}
		if err := validateFilters(s.Filters); err != nil {
			return err
		}
		if !slices.Contains(q.Events, s.Event) {
			q.Events = append(q.Events, s.Event)
		}
	}

	if q.Window <= 0 {
		q.Window = 14 * 24 * 60 * 60
	}

	return q.Query.Normalize()
}

// FunnelStep is a single funnel step result.
type FunnelStep struct {
	Event string `json:"event"`
	Users int64  `json:"users"`

	// Conversion is the share (0-1) of the users of the first step.
	Conversion float64 `json:"conversion"`
}

// FunnelHit is an event of a person that satisfies at least one funnel step.
type FunnelHit struct {
	Time time.Time

	// Steps is a bitmask with the satisfied steps.
	Steps uint32
}

// ComputeFunnel calculates the funnel from the hits of each person.
func ComputeFunnel(q FunnelQuery, persons map[string][]FunnelHit) []*FunnelStep {
	result := make([]*FunnelStep, len(q.Steps))
	for i, s := range q.Steps {
		result[i] = &FunnelStep{Event: s.Event}
	}

	window := time.Duration(q.Window) * time.Second

	for _, hits := range persons {
		slices.SortStableFunc(hits, func(a, b FunnelHit) int { return a.Time.Compare(b.Time) })

		// the time of the first step of the latest chain that reached each step
		starts := make([]time.Time, len(q.Steps))
		reached := -1

		for _, h := range hits {
			// from last to first so that a single event can't complete 2 consecutive steps
			for i := len(q.Steps) - 1; i >= 0; i-- {
				if h.Steps&(1<<i) == 0 {
					continue
				}
				if i == 0 {
					starts[0] = h.Time
				} else if starts[i-1].IsZero() || h.Time.Sub(starts[i-1]) > window {
					continue
				} else {
					starts[i] = starts[i-1]
				}
				reached = max(reached, i)
			}
		}

		for i := 0; i <= reached; i++ {
			result[i].Users++
		}
	}

	for _, s := range result {
		if result[0].Users > 0 {
			s.Conversion = float64(s.Users) / float64(result[0].Users)
		}
	}

	return result
}

// Matcher evaluates filters and properties of an event
// (the properties JSON is parsed only when needed).
type Matcher struct {
	event *Event
	props map[string]jsontext.Value
}

// Reset changes the evaluated event.
func (m *Matcher) Reset(e *Event) {
	m.event = e
	m.props = nil
}

// Value returns the string value of the specified event property.
func (m *Matcher) Value(property string) string {
	if c, ok := Columns[property]; ok {
		return *m.event.column(c)
	}
	if m.props == nil {
		m.props = ParseProperties(m.event.Properties)
	}
	return ValueString(m.props[property])
}

// Match checks whether the event satisfies all filters.
func (m *Matcher) Match(filters []Filter) bool {
	for _, f := range filters {
		if !f.Match(m.Value(f.Property)) {
			return false
		}
	}
	return true
}
