package analytics_test

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/tools/analytics"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
)

// providers are the constructors of the tested providers
// (reopening with the same dir must preserve the events).
var providers = map[string]func(dir string) (*analytics.System, error){
	analytics.ProviderParquet: func(dir string) (*analytics.System, error) {
		fsys, err := filesystem.NewLocal(dir)
		if err != nil {
			return nil, err
		}
		return analytics.NewParquet(fsys)
	},
}

var base = time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)

func event(id int, name, distinctID, session string, at time.Time, props string) *analytics.Event {
	e := &analytics.Event{
		UUID:       fmt.Sprintf("00000000-0000-0000-0000-%012d", id),
		Event:      name,
		DistinctID: distinctID,
		SessionID:  session,
		Timestamp:  at,
		ReceivedAt: at,
		Properties: []byte(props),
	}
	e.FillColumns()
	if session != "" {
		e.SessionID = session
	}
	return e
}

func fixtures() []*analytics.Event {
	return []*analytics.Event{
		event(1, "$pageview", "anon1", "s1", base, `{"$pathname":"/","$browser":"Chrome"}`),
		event(2, "$pageview", "user1", "s1", base.Add(time.Minute), `{"$pathname":"/pricing","$browser":"Chrome"}`),
		event(3, "purchase", "user1", "s1", base.Add(2*time.Minute), `{"amount":10.5,"plan":"pro","a/b~\"c":"x"}`),
		event(4, "$pageview", "user2", "s2", base.AddDate(0, 0, 1), `{"$pathname":"/","$browser":"Safari"}`),
		event(5, "purchase", "user2", "s2", base.AddDate(0, 0, 1).Add(time.Second), `{"amount":"20","plan":"Basic"}`),
		event(6, "purchase", "user3", "", base.AddDate(0, 0, 2), `{"amount":null,"nested":{"a":1}}`),
	}
}

var aliases = &analytics.Aliases{Version: 1, Map: map[string]string{"anon1": "user1"}}

func query() analytics.Query {
	return analytics.Query{From: base.Add(-12 * time.Hour), To: base.AddDate(0, 0, 3).Add(-12 * time.Hour), Aliases: aliases}
}

// forEachProvider runs the test with a store that contains the fixtures,
// both before and after its files are optimized and reopened.
func forEachProvider(t *testing.T, fn func(t *testing.T, s *analytics.System)) {
	t.Helper()

	for name, open := range providers {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			dir := t.TempDir()

			s, err := open(dir)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = s.Close() }()

			// insert one by one to ensure that there is something to optimize
			for _, e := range fixtures() {
				if err := s.Insert(ctx, []*analytics.Event{e}); err != nil {
					t.Fatal(err)
				}
			}

			t.Run("inserted", func(t *testing.T) { fn(t, s) })

			if err := s.Optimize(ctx); err != nil {
				t.Fatal(err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			if s, err = open(dir); err != nil {
				t.Fatal(err)
			}

			t.Run("reopened", func(t *testing.T) { fn(t, s) })
		})
	}
}

func assertJSON(t *testing.T, value any, expected string) {
	t.Helper()
	raw, err := json.Marshal(value, json.Deterministic(true))
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != expected {
		t.Fatalf("Expected\n%s\ngot\n%s", expected, raw)
	}
}

func TestEvents(t *testing.T) {
	forEachProvider(t, func(t *testing.T, s *analytics.System) {
		scenarios := map[string]struct {
			query    analytics.EventsQuery
			expected string
		}{
			"all":          {analytics.EventsQuery{}, "6,5,4,3,2,1"},
			"limit":        {analytics.EventsQuery{Limit: 2}, "6,5"},
			"person":       {analytics.EventsQuery{DistinctIDs: []string{"anon1", "user1"}}, "3,2,1"},
			"event":        {analytics.EventsQuery{Query: analytics.Query{Events: []string{"purchase"}}}, "6,5,3"},
			"column eq":    {withFilter("$browser", "eq", "Chrome"), "2,1"},
			"column neq":   {withFilter("$pathname", "neq", "/"), "6,5,3,2"},
			"property eq":  {withFilter("plan", "eq", "pro"), "3"},
			"contains":     {withFilter("plan", "contains", "BAS"), "5"},
			"not contains": {withFilter("plan", "not_contains", "bas"), "6,4,3,2,1"},
			"gt":           {withFilter("amount", "gt", "10.4"), "5,3"},
			"lt":           {withFilter("amount", "lt", "20"), "3"},
			"set":          {withFilter("amount", "set", ""), "5,3"},
			"not set":      {withFilter("amount", "not_set", ""), "6,4,2,1"},
			"special name": {withFilter(`a/b~"c`, "eq", "x"), "3"},
			"nested":       {withFilter("nested", "eq", `{"a":1}`), "6"},
			"injection":    {withFilter("plan' OR 1=1 --", "eq", "' OR 1=1 --"), ""},
		}

		for name, sc := range scenarios {
			t.Run(name, func(t *testing.T) {
				q := sc.query
				q.From, q.To = query().From, query().To

				events, err := s.Events(context.Background(), q)
				if err != nil {
					t.Fatal(err)
				}
				if got := ids(events); got != sc.expected {
					t.Fatalf("Expected events %q, got %q", sc.expected, got)
				}
			})
		}

		t.Run("pagination", func(t *testing.T) {
			q := analytics.EventsQuery{Query: query(), Limit: 4}
			var pages []string
			for range 3 {
				events, err := s.Events(context.Background(), q)
				if err != nil {
					t.Fatal(err)
				}
				pages = append(pages, ids(events))
				if len(events) == 0 {
					break
				}
				last := events[len(events)-1]
				q.To, q.BeforeUUID = last.Timestamp, last.UUID
			}
			if got := strings.Join(pages, "|"); got != "6,5,4,3|2,1|" {
				t.Fatalf("Unexpected pages %q", got)
			}
		})

		t.Run("content", func(t *testing.T) {
			q := withFilter("plan", "eq", "pro")
			q.From, q.To = query().From, query().To
			events, err := s.Events(context.Background(), q)
			if err != nil {
				t.Fatal(err)
			}
			assertJSON(t, events, `[{"uuid":"00000000-0000-0000-0000-000000000003","event":"purchase","distinctId":"user1","sessionId":"s1","timestamp":"2026-03-10T12:02:00Z","receivedAt":"2026-03-10T12:02:00Z","properties":{"amount":10.5,"plan":"pro","a/b~\"c":"x"}}]`)
		})
	})
}

func withFilter(property, operator, value string) analytics.EventsQuery {
	return analytics.EventsQuery{Query: analytics.Query{
		Filters: []analytics.Filter{{Property: property, Operator: operator, Value: value}},
	}}
}

func ids(events []*analytics.Event) string {
	result := make([]string, len(events))
	for i, e := range events {
		result[i] = strings.TrimLeft(e.UUID[24:], "0")
	}
	return strings.Join(result, ",")
}

func TestTrends(t *testing.T) {
	forEachProvider(t, func(t *testing.T, s *analytics.System) {
		scenarios := map[string]struct {
			query    analytics.TrendsQuery
			expected string
		}{
			"total":     {analytics.TrendsQuery{}, `[{"label":"","total":6,"data":[3,2,1]}]`},
			"users":     {analytics.TrendsQuery{Metric: "users"}, `[{"label":"","total":3,"data":[1,1,1]}]`},
			"sessions":  {analytics.TrendsQuery{Metric: "sessions"}, `[{"label":"","total":2,"data":[1,1,0]}]`},
			"sum":       {analytics.TrendsQuery{Metric: "sum", MetricProperty: "amount"}, `[{"label":"","total":30.5,"data":[10.5,20,0]}]`},
			"avg":       {analytics.TrendsQuery{Metric: "avg", MetricProperty: "amount"}, `[{"label":"","total":15.25,"data":[10.5,20,0]}]`},
			"breakdown": {analytics.TrendsQuery{Breakdown: "event"}, `[{"label":"$pageview","total":3,"data":[2,1,0]},{"label":"purchase","total":3,"data":[1,1,1]}]`},
			"breakdown limit": {
				analytics.TrendsQuery{Breakdown: "plan", Limit: 2},
				`[{"label":"","total":4,"data":[2,1,1]},{"label":"Basic","total":1,"data":[0,1,0]}]`,
			},
			"empty": {
				analytics.TrendsQuery{Query: analytics.Query{Events: []string{"missing"}}},
				`[{"label":"","total":0,"data":[0,0,0]}]`,
			},
		}

		for name, sc := range scenarios {
			t.Run(name, func(t *testing.T) {
				q := sc.query
				events := q.Events
				q.Query = query()
				q.Events = events

				result, err := s.Trends(context.Background(), q)
				if err != nil {
					t.Fatal(err)
				}
				assertJSON(t, result.Series, sc.expected)
			})
		}

		t.Run("timezone", func(t *testing.T) {
			loc, _ := time.LoadLocation("Asia/Tokyo") // +09:00
			result, err := s.Trends(context.Background(), analytics.TrendsQuery{
				Query: analytics.Query{
					From: time.Date(2026, 3, 10, 21, 0, 0, 0, loc),
					To:   time.Date(2026, 3, 13, 0, 0, 0, 0, loc),
				},
				Timezone: "Asia/Tokyo",
			})
			if err != nil {
				t.Fatal(err)
			}
			assertJSON(t, result.Buckets, `["2026-03-10T00:00:00+09:00","2026-03-11T00:00:00+09:00","2026-03-12T00:00:00+09:00"]`)
			assertJSON(t, result.Series, `[{"label":"","total":6,"data":[3,2,1]}]`)
		})
	})
}

func TestTop(t *testing.T) {
	forEachProvider(t, func(t *testing.T, s *analytics.System) {
		scenarios := map[string]string{
			"$pathname": `[{"value":"/","events":2,"users":2,"last":"2026-03-11T12:00:00Z"},{"value":"/pricing","events":1,"users":1,"last":"2026-03-10T12:01:00Z"}]`,
			"plan":      `[{"value":"Basic","events":1,"users":1,"last":"2026-03-11T12:00:01Z"},{"value":"pro","events":1,"users":1,"last":"2026-03-10T12:02:00Z"}]`,
			"missing":   `[]`,
		}
		for property, expected := range scenarios {
			t.Run(property, func(t *testing.T) {
				result, err := s.Top(context.Background(), analytics.TopQuery{Query: query(), Property: property})
				if err != nil {
					t.Fatal(err)
				}
				assertJSON(t, result, expected)
			})
		}
	})
}

func TestOverview(t *testing.T) {
	forEachProvider(t, func(t *testing.T, s *analytics.System) {
		result, err := s.Overview(context.Background(), query())
		if err != nil {
			t.Fatal(err)
		}
		assertJSON(t, result, `{"events":6,"pageviews":3,"users":3,"sessions":2,"bounceRate":0.5,"avgSessionDuration":60.5}`)

		// the aliases changes are applied to the already stored events
		q := query()
		q.Aliases = &analytics.Aliases{Version: 2, Map: map[string]string{"anon1": "user1", "user2": "user1"}}
		result, err = s.Overview(context.Background(), q)
		if err != nil {
			t.Fatal(err)
		}
		if result.Users != 2 {
			t.Fatalf("Expected 2 users after the merge, got %d", result.Users)
		}

		q.Events = []string{"missing"}
		result, err = s.Overview(context.Background(), q)
		if err != nil {
			t.Fatal(err)
		}
		assertJSON(t, result, `{"events":0,"pageviews":0,"users":0,"sessions":0,"bounceRate":0,"avgSessionDuration":0}`)
	})
}

func TestFunnel(t *testing.T) {
	forEachProvider(t, func(t *testing.T, s *analytics.System) {
		steps := func(filters ...analytics.Filter) []analytics.FunnelQueryStep {
			return []analytics.FunnelQueryStep{{Event: "$pageview"}, {Event: "$pageview"}, {Event: "purchase", Filters: filters}}
		}
		scenarios := map[string]struct {
			query    analytics.FunnelQuery
			expected []int64
		}{
			"repeated step": {analytics.FunnelQuery{Steps: steps()}, []int64{2, 1, 1}},
			"window":        {analytics.FunnelQuery{Steps: steps(), Window: 60}, []int64{2, 1, 0}},
			"filter":        {analytics.FunnelQuery{Steps: steps(analytics.Filter{Property: "plan", Operator: "eq", Value: "Basic"})}, []int64{2, 1, 0}},
			"two steps":     {analytics.FunnelQuery{Steps: []analytics.FunnelQueryStep{{Event: "$pageview"}, {Event: "purchase"}}}, []int64{2, 2}},
			"wrong order":   {analytics.FunnelQuery{Steps: []analytics.FunnelQueryStep{{Event: "purchase"}, {Event: "$pageview"}}}, []int64{3, 0}},
		}
		for name, sc := range scenarios {
			t.Run(name, func(t *testing.T) {
				q := sc.query
				q.Query = query()
				result, err := s.Funnel(context.Background(), q)
				if err != nil {
					t.Fatal(err)
				}
				for i, step := range result {
					if step.Users != sc.expected[i] {
						t.Fatalf("Expected step %d to have %d users, got %d", i, sc.expected[i], step.Users)
					}
				}
			})
		}
	})
}

func TestDelete(t *testing.T) {
	for name, open := range providers {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()

			s, err := open(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()

			if err := s.Insert(ctx, fixtures()); err != nil {
				t.Fatal(err)
			}

			assertIds := func(expected string) {
				t.Helper()
				events, err := s.Events(ctx, analytics.EventsQuery{Query: query()})
				if err != nil {
					t.Fatal(err)
				}
				if got := ids(events); got != expected {
					t.Fatalf("Expected events %q, got %q", expected, got)
				}
			}

			if err := s.DeleteBefore(ctx, base.AddDate(0, 0, 1).Truncate(24*time.Hour)); err != nil {
				t.Fatal(err)
			}
			assertIds("6,5,4")

			if err := s.Truncate(ctx); err != nil {
				t.Fatal(err)
			}
			assertIds("")

			// still usable
			if err := s.Insert(ctx, fixtures()[:1]); err != nil {
				t.Fatal(err)
			}
			assertIds("1")
		})
	}
}

func TestInvalidQueries(t *testing.T) {
	s := analytics.New(nil) // must fail before reaching the driver
	ctx := context.Background()

	queries := map[string]func() error{
		"range": func() error {
			_, err := s.Overview(ctx, analytics.Query{From: base, To: base})
			return err
		},
		"operator": func() error {
			_, err := s.Events(ctx, withFilter("a", "invalid", ""))
			return err
		},
		"number": func() error {
			_, err := s.Events(ctx, withFilter("a", store.OpGt, "abc"))
			return err
		},
		"interval": func() error {
			_, err := s.Trends(ctx, analytics.TrendsQuery{Interval: "invalid"})
			return err
		},
		"metric": func() error {
			_, err := s.Trends(ctx, analytics.TrendsQuery{Metric: "invalid"})
			return err
		},
		"metric property": func() error {
			_, err := s.Trends(ctx, analytics.TrendsQuery{Metric: "sum"})
			return err
		},
		"timezone": func() error {
			_, err := s.Trends(ctx, analytics.TrendsQuery{Timezone: "invalid"})
			return err
		},
		"buckets": func() error {
			_, err := s.Trends(ctx, analytics.TrendsQuery{Query: analytics.Query{From: base, To: base.AddDate(1, 0, 0)}, Interval: "minute"})
			return err
		},
		"top": func() error {
			_, err := s.Top(ctx, analytics.TopQuery{})
			return err
		},
		"funnel": func() error {
			_, err := s.Funnel(ctx, analytics.FunnelQuery{Steps: []analytics.FunnelQueryStep{{Event: "a"}}})
			return err
		},
	}

	for name, fn := range queries {
		t.Run(name, func(t *testing.T) {
			if err := fn(); !errors.Is(err, analytics.ErrInvalidQuery) {
				t.Fatalf("Expected ErrInvalidQuery, got %v", err)
			}
		})
	}
}
