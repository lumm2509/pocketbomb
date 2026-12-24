package posthog_test

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/lumm2509/pocketbomb/tools/analytics/posthog"
)

const v1Body = `{"created_at":"2026-01-01T10:00:00Z","batch":[
	{"event":"a","uuid":"0190a7a5-1d3c-7c3e-8b7e-000000000001","distinct_id":"u1","timestamp":"2026-01-01T09:59:00Z","session_id":"s1","options":{"process_person_profile":false},"properties":{"x":1,"$set":{"a":1}}},
	{"event":"b","uuid":"0190a7a5-1d3c-7c3e-8b7e-000000000002","distinct_id":"u1","timestamp":"2026-01-01T09:59:00Z","options":{"disable_skew_correction":true},"properties":{"$set":{"a":1}}},
	{"event":"c","uuid":"0190a7a5-1d3c-7c3e-8b7e-000000000003","distinct_id":"","options":{},"properties":{}},
	{"event":"d","uuid":"invalid","distinct_id":"u1","options":{},"properties":{}}
]}`

func compress(t *testing.T, encoding string, body string) []byte {
	t.Helper()
	var buf bytes.Buffer
	var err error
	switch encoding {
	case "gzip":
		w := gzip.NewWriter(&buf)
		_, err = w.Write([]byte(body))
		err = errors.Join(err, w.Close())
	case "deflate":
		w := zlib.NewWriter(&buf)
		_, err = w.Write([]byte(body))
		err = errors.Join(err, w.Close())
	case "zstd":
		w, _ := zstd.NewWriter(&buf)
		_, err = w.Write([]byte(body))
		err = errors.Join(err, w.Close())
	default:
		buf.WriteString(body)
	}
	if err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestDecodeV1(t *testing.T) {
	// the client clock is 1h behind
	now := time.Date(2026, 1, 1, 11, 0, 0, 0, time.UTC)

	for _, encoding := range []string{"", "gzip", "deflate", "zstd"} {
		t.Run(encoding, func(t *testing.T) {
			batch, err := posthog.DecodeV1(compress(t, encoding, v1Body), encoding, "2026-01-01T10:00:00.000Z", now)
			if err != nil {
				t.Fatal(err)
			}
			if len(batch.Events) != 2 || len(batch.Results) != 4 {
				t.Fatalf("Unexpected events %d and results %d", len(batch.Events), len(batch.Results))
			}

			a, b := batch.Events[0], batch.Events[1]
			if a.SessionID != "s1" || a.ChangesPerson() || !a.Timestamp.Equal(now.Add(-time.Minute)) {
				t.Fatalf("Unexpected first event %+v", a)
			}
			if !b.ChangesPerson() || !b.Timestamp.Equal(now.Add(-61*time.Minute)) {
				t.Fatalf("Unexpected second event %+v", b)
			}

			for id, expected := range map[string]string{a.UUID: "ok", b.UUID: "ok", "0190a7a5-1d3c-7c3e-8b7e-000000000003": "drop", "invalid": "drop"} {
				if r := batch.Results[id]; r == nil || r.Result != expected {
					t.Fatalf("Expected %q result %q, got %v", id, expected, r)
				}
			}
		})
	}
}

func TestDecodeV1Failures(t *testing.T) {
	bomb := strings.Repeat(" ", posthog.MaxDecodedSize+1)

	scenarios := map[string]struct {
		encoding string
		body     []byte
		expected error
	}{
		"unknown encoding": {"br", []byte(v1Body), posthog.ErrInvalidPayload},
		"invalid deflate":  {"deflate", []byte(v1Body), posthog.ErrInvalidPayload},
		"invalid zstd":     {"zstd", []byte(v1Body), posthog.ErrInvalidPayload},
		"not an object":    {"", []byte(`[]`), posthog.ErrInvalidPayload},
		"gzip bomb":        {"gzip", compress(t, "gzip", bomb), posthog.ErrTooLarge},
		"deflate bomb":     {"deflate", compress(t, "deflate", bomb), posthog.ErrTooLarge},
	}
	for name, s := range scenarios {
		t.Run(name, func(t *testing.T) {
			if _, err := posthog.DecodeV1(s.body, s.encoding, "", time.Now()); !errors.Is(err, s.expected) {
				t.Fatalf("Expected %v, got %v", s.expected, err)
			}
		})
	}
}
