package posthog_test

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/tools/analytics/posthog"
)

var now = time.Date(2026, 5, 10, 12, 0, 0, 0, time.UTC)

func gz(t *testing.T, s string) []byte {
	t.Helper()
	buf := new(bytes.Buffer)
	w := gzip.NewWriter(buf)
	if _, err := w.Write([]byte(s)); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestDecodeFormats(t *testing.T) {
	single := `{"event":"a","properties":{"token":"phc_1","distinct_id":"u1","$browser":"Chrome","n":1.5}}`
	b64 := base64.StdEncoding.EncodeToString([]byte(single))

	scenarios := map[string]struct {
		body  []byte
		query string
		total int
	}{
		"single":                  {[]byte(single), "", 1},
		"array":                   {[]byte("[" + single + "," + single + "]"), "", 2},
		"batch":                   {[]byte(`{"api_key":"phc_1","batch":[{"event":"a","distinct_id":"u1"}]}`), "", 1},
		"data array":              {[]byte(`{"token":"phc_1","data":[{"event":"a","distinct_id":"u1"}]}`), "", 1},
		"gzip":                    {gz(t, "["+single+"]"), "compression=gzip-js", 1},
		"base64":                  {[]byte(b64), "compression=base64", 1},
		"base64 form":             {[]byte("data=" + url.QueryEscape(b64) + "&compression=base64"), "", 1},
		"base64 form not escaped": {[]byte("data=" + b64), "", 1},
		"json form":               {[]byte("data=" + url.QueryEscape(single)), "", 1},
		"query token":             {[]byte(`{"event":"a","distinct_id":"u1"}`), "api_key=phc_1", 1},
		"skips invalid events":    {[]byte(`{"api_key":"phc_1","batch":[1,{},{"event":"a"},{"distinct_id":"u1"},{"event":"a","distinct_id":12}]}`), "", 1},
		"skips other projects":    {[]byte(`{"api_key":"phc_1","batch":[{"event":"a","distinct_id":"u1","api_key":"phc_2"}]}`), "", 0},
	}

	for name, s := range scenarios {
		t.Run(name, func(t *testing.T) {
			query, _ := url.ParseQuery(s.query)
			batch, err := posthog.Decode(s.body, query, now)
			if err != nil {
				t.Fatal(err)
			}
			if batch.Token != "phc_1" {
				t.Fatalf("Expected token phc_1, got %q", batch.Token)
			}
			if len(batch.Events) != s.total {
				t.Fatalf("Expected %d events, got %d", s.total, len(batch.Events))
			}
			for _, e := range batch.Events {
				if e.UUID == "" || !e.Timestamp.Equal(now) {
					t.Fatalf("Expected default uuid and timestamp, got %q and %v", e.UUID, e.Timestamp)
				}
				if strings.Contains(string(e.Properties), "phc_1") {
					t.Fatalf("Expected the token to be removed from the properties, got %s", e.Properties)
				}
			}
		})
	}
}

func TestDecodeErrors(t *testing.T) {
	scenarios := map[string]struct {
		body []byte
		err  error
	}{
		"empty":     {nil, posthog.ErrInvalidPayload},
		"text":      {[]byte("!invalid!"), posthog.ErrInvalidPayload},
		"json":      {[]byte(`{"event":`), posthog.ErrInvalidPayload},
		"gzip bomb": {gz(t, "["+strings.Repeat(" ", posthog.MaxDecodedSize)+"]"), posthog.ErrTooLarge},
		"batch":     {[]byte("[" + strings.Repeat("{},", posthog.MaxBatchSize) + "{}]"), posthog.ErrTooLarge},
	}

	for name, s := range scenarios {
		t.Run(name, func(t *testing.T) {
			if _, err := posthog.Decode(s.body, nil, now); !errors.Is(err, s.err) {
				t.Fatalf("Expected error %v, got %v", s.err, err)
			}
		})
	}
}

func TestDecodeTimestamps(t *testing.T) {
	scenarios := map[string]struct {
		body     string
		expected time.Time
	}{
		"as is without sent_at": {`{"event":"a","distinct_id":"u","timestamp":"2026-05-10T10:00:00Z"}`, now.Add(-2 * time.Hour)},
		// the client clock is 1 day behind
		"clock skew": {`{"sent_at":"2026-05-09T12:00:00Z","batch":[{"event":"a","distinct_id":"u","timestamp":"2026-05-09T11:59:00Z"}]}`, now.Add(-time.Minute)},
		"offset":     {`{"event":"a","distinct_id":"u","offset":5000}`, now.Add(-5 * time.Second)},
		"future":     {`{"event":"a","distinct_id":"u","timestamp":"2030-01-01T00:00:00Z"}`, now},
		"invalid":    {`{"event":"a","distinct_id":"u","timestamp":"invalid"}`, now},
	}

	for name, s := range scenarios {
		t.Run(name, func(t *testing.T) {
			batch, err := posthog.Decode([]byte(s.body), nil, now)
			if err != nil {
				t.Fatal(err)
			}
			if got := batch.Events[0].Timestamp; !got.Equal(s.expected) {
				t.Fatalf("Expected %v, got %v", s.expected, got)
			}
		})
	}
}

func TestDecodePersons(t *testing.T) {
	batch, err := posthog.Decode([]byte(`[
		{"event":"$identify","distinct_id":"user1","properties":{"$anon_distinct_id":"anon1"},"$set":{"email":"a@example.com"},"$set_once":{"plan":"free"}},
		{"event":"$create_alias","distinct_id":"user1","properties":{"alias":"other"}},
		{"event":"purchase","distinct_id":"user1","properties":{"$set":{"vip":true}}},
		{"event":"purchase","distinct_id":"user1","properties":{"alias":"ignored"}}
	]`), nil, now)
	if err != nil {
		t.Fatal(err)
	}

	e := batch.Events[0]
	if e.MergeID != "anon1" || string(e.Set["email"]) != `"a@example.com"` || string(e.SetOnce["plan"]) != `"free"` {
		t.Fatalf("Unexpected identify event %+v", e)
	}
	if batch.Events[1].MergeID != "other" {
		t.Fatalf("Unexpected alias event %+v", batch.Events[1])
	}
	if string(batch.Events[2].Set["vip"]) != "true" || !batch.Events[2].ChangesPerson() {
		t.Fatalf("Unexpected $set event %+v", batch.Events[2])
	}
	if batch.Events[3].ChangesPerson() {
		t.Fatalf("Expected no person changes, got %+v", batch.Events[3])
	}
}
