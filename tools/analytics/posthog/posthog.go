// Package posthog decodes the capture requests of the PostHog SDKs
// (posthog-js, posthog-node, posthog-python, etc.) into analytics events.
package posthog

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
)

const (
	// MaxDecodedSize is the max allowed size of a decompressed request body.
	MaxDecodedSize = 40 << 20

	// MaxEventSize is the max allowed size of the event properties.
	MaxEventSize = 1 << 20

	// MaxBatchSize is the max allowed number of events of a single request.
	MaxBatchSize = 10000

	maxNameLength = 200

	// events with a date in the future are most likely caused by a wrong client clock
	maxFuture = 23 * time.Hour
)

// Special events.
const (
	EventIdentify = "$identify"
	EventAlias    = "$create_alias"
	EventMerge    = "$merge_dangerously"
	EventSet      = "$set"
)

var (
	// ErrInvalidPayload is returned when the request body cannot be decoded.
	ErrInvalidPayload = errors.New("invalid capture payload")

	// ErrTooLarge is returned when the request has too many events or its decompressed body is too large.
	ErrTooLarge = errors.New("the capture payload is too large")
)

// Batch is a decoded capture request.
type Batch struct {
	// Token is the project token (aka. the "api_key") of the request.
	Token string

	// SentAt is the client time at which the request was sent (if available).
	SentAt time.Time

	Events []*Event
}

// Event is a decoded capture event.
type Event struct {
	store.Event

	// Set and SetOnce are the person properties to update.
	Set     map[string]jsontext.Value
	SetOnce map[string]jsontext.Value

	// MergeID is an optional other distinct id of the same person.
	MergeID string

	// Personless indicates that the event must not create or change a person.
	Personless bool
}

// ChangesPerson reports whether the event has person related changes.
func (e *Event) ChangesPerson() bool {
	if e.Personless {
		return false
	}

	return e.MergeID != "" || e.Event.Event == EventIdentify || len(e.Set) > 0 || len(e.SetOnce) > 0
}

type rawBatch struct {
	APIKey string         `json:"api_key"`
	Token  string         `json:"token"`
	SentAt jsontext.Value `json:"sent_at"`
	Batch  jsontext.Value `json:"batch"`
	Data   jsontext.Value `json:"data"`
}

type rawEvent struct {
	UUID       string                    `json:"uuid"`
	Event      string                    `json:"event"`
	APIKey     string                    `json:"api_key"`
	Token      string                    `json:"token"`
	DistinctID jsontext.Value            `json:"distinct_id"`
	DollarID   jsontext.Value            `json:"$distinct_id"`
	Timestamp  jsontext.Value            `json:"timestamp"`
	SentAt     jsontext.Value            `json:"sent_at"`
	Offset     jsontext.Value            `json:"offset"`
	Properties map[string]jsontext.Value `json:"properties"`
	Set        jsontext.Value            `json:"$set"`
	SetOnce    jsontext.Value            `json:"$set_once"`

	// Capture V1 only fields
	SessionID jsontext.Value `json:"session_id"`
	WindowID  jsontext.Value `json:"window_id"`
	Options   jsontext.Value `json:"options"`
}

// Decode decodes the body of a capture request.
//
// The following formats are supported:
//   - a single event, an array of events or a {"api_key":"", "batch":[]} object
//   - gzip compressed, base64 encoded or plain JSON
//   - "data" url encoded form field with any of the above
//
// The invalid events (e.g. without name or distinct_id) are skipped.
func Decode(body []byte, query url.Values, now time.Time) (*Batch, error) {
	raw, err := DecodeBody(body)
	if err != nil {
		return nil, err
	}

	var envelope rawBatch
	items := jsontext.Value(raw)

	if items.Kind() == '{' {
		if err := unmarshal(raw, &envelope); err != nil {
			return nil, err
		}
		switch {
		case envelope.Batch.Kind() == '[':
			items = envelope.Batch
		case envelope.Data.Kind() == '[' || envelope.Data.Kind() == '{':
			items = envelope.Data
		}
	}

	var values []jsontext.Value
	switch items.Kind() {
	case '[':
		if err := unmarshal(items, &values); err != nil {
			return nil, err
		}
	case '{':
		values = []jsontext.Value{items}
	default:
		return nil, fmt.Errorf("%w: expected an object or an array", ErrInvalidPayload)
	}

	if len(values) > MaxBatchSize {
		return nil, fmt.Errorf("%w: more than %d events", ErrTooLarge, MaxBatchSize)
	}

	result := &Batch{
		Token:  firstNonEmpty(envelope.APIKey, envelope.Token, query.Get("api_key"), query.Get("token")),
		SentAt: parseTime(envelope.SentAt),
	}
	if result.SentAt.IsZero() {
		// used by the browser SDK as unix milliseconds
		if ms, err := strconv.ParseInt(firstNonEmpty(query.Get("sent_at"), query.Get("_")), 10, 64); err == nil && ms > 0 {
			result.SentAt = time.UnixMilli(ms)
		}
	}

	for _, v := range values {
		var re rawEvent
		if v.Kind() != '{' || json.Unmarshal(v, &re, decodeOptions) != nil {
			continue
		}

		token := firstNonEmpty(re.APIKey, re.Token, store.ValueString(re.Properties["token"]))
		if result.Token == "" {
			result.Token = token
		} else if token != "" && token != result.Token {
			continue // a request can't mix multiple projects
		}

		if e := newEvent(&re, result.SentAt, now); e != nil {
			result.Events = append(result.Events, e)
		}
	}

	return result, nil
}

func newEvent(re *rawEvent, sentAt time.Time, now time.Time) *Event {
	props := re.Properties
	if props == nil {
		props = map[string]jsontext.Value{}
	}

	liftV1Fields(re, props)

	distinctID := firstNonEmpty(
		store.ValueString(re.DistinctID),
		store.ValueString(re.DollarID),
		store.ValueString(props["distinct_id"]),
	)
	if re.Event == "" || distinctID == "" {
		return nil
	}

	e := &Event{}
	e.UUID = re.UUID
	if _, err := uuid.Parse(e.UUID); err != nil {
		e.UUID = newUUID()
	}
	e.Event.Event = truncate(re.Event, maxNameLength)
	e.DistinctID = truncate(distinctID, maxNameLength)
	e.ReceivedAt = now

	if t := parseTime(re.SentAt); !t.IsZero() {
		sentAt = t
	}
	if string(props["$ignore_sent_at"]) == "true" {
		sentAt = time.Time{}
	}
	e.Timestamp = eventTime(re, sentAt, now)

	e.Set = mergeObjects(re.Set, props["$set"])
	e.SetOnce = mergeObjects(re.SetOnce, props["$set_once"])

	switch re.Event {
	case EventIdentify:
		e.MergeID = store.ValueString(props["$anon_distinct_id"])
	case EventAlias, EventMerge:
		e.MergeID = store.ValueString(props["alias"])
	}
	if e.MergeID == e.DistinctID || len(e.MergeID) > maxNameLength {
		e.MergeID = ""
	}

	e.Personless = string(props["$process_person_profile"]) == "false"

	// already available as event fields or not meaningful after the capture
	for _, k := range []string{"token", "distinct_id", "$set", "$set_once", "$ignore_sent_at"} {
		delete(props, k)
	}

	encoded, err := json.Marshal(props, json.Deterministic(true), jsontext.AllowInvalidUTF8(true))
	if err != nil || len(encoded) > MaxEventSize {
		return nil
	}
	e.Properties = encoded
	e.FillColumns()

	return e
}

// eventTime returns the event time adjusted with the difference between the client and the server clocks.
func eventTime(re *rawEvent, sentAt time.Time, now time.Time) time.Time {
	result := now

	if t := parseTime(re.Timestamp); !t.IsZero() {
		result = t
		if !sentAt.IsZero() {
			result = now.Add(t.Sub(sentAt))
		}
	} else if ms, err := strconv.ParseFloat(store.ValueString(re.Offset), 64); err == nil && ms > 0 && ms < 1e12 {
		result = now.Add(-time.Duration(ms) * time.Millisecond)
	}

	if result.After(now.Add(maxFuture)) {
		result = now
	}

	return result.UTC().Truncate(time.Microsecond)
}

// DecodeBody decompresses and decodes the body of a SDK request to a plain JSON.
func DecodeBody(body []byte) ([]byte, error) {
	// max 3 layers, e.g. form -> base64 -> json
	for range 4 {
		body = bytes.TrimSpace(body)

		switch {
		case len(body) == 0:
			return nil, fmt.Errorf("%w: empty body", ErrInvalidPayload)
		case body[0] == '{' || body[0] == '[':
			return body, nil
		case len(body) > 2 && body[0] == 0x1f && body[1] == 0x8b:
			r, err := gzip.NewReader(bytes.NewReader(body))
			if err != nil {
				return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
			}
			decoded, err := io.ReadAll(io.LimitReader(r, MaxDecodedSize+1))
			if err != nil {
				return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
			}
			if len(decoded) > MaxDecodedSize {
				return nil, ErrTooLarge
			}
			body = decoded
		case bytes.HasPrefix(body, []byte("data=")):
			values, err := url.ParseQuery(string(body))
			if err != nil {
				return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
			}
			body = []byte(values.Get("data"))
		default:
			// a "+" is decoded as space if the client didn't escape the base64 value
			normalized := strings.TrimRight(strings.ReplaceAll(string(body), " ", "+"), "=")
			decoded, err := base64.RawStdEncoding.DecodeString(normalized)
			if err != nil {
				return nil, fmt.Errorf("%w: unknown encoding", ErrInvalidPayload)
			}
			body = decoded
		}
	}

	return nil, fmt.Errorf("%w: unknown encoding", ErrInvalidPayload)
}

// the SDKs data is not always strictly valid
var decodeOptions = json.JoinOptions(jsontext.AllowInvalidUTF8(true), jsontext.AllowDuplicateNames(true))

func unmarshal(raw []byte, v any) error {
	if err := json.Unmarshal(raw, v, decodeOptions); err != nil {
		return fmt.Errorf("%w: %w", ErrInvalidPayload, err)
	}
	return nil
}

func parseTime(v jsontext.Value) time.Time {
	s := store.ValueString(v)
	if s == "" {
		return time.Time{}
	}

	if v.Kind() == '0' {
		// unix seconds or milliseconds
		n, err := strconv.ParseFloat(s, 64)
		if err != nil || n <= 0 || n > 1e14 {
			return time.Time{}
		}
		if n < 1e11 {
			n *= 1000
		}
		return time.UnixMilli(int64(n))
	}

	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999", "2006-01-02 15:04:05.999999999", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil && t.Year() >= 1970 && t.Year() < 10000 {
			return t
		}
	}

	return time.Time{}
}

func mergeObjects(values ...jsontext.Value) map[string]jsontext.Value {
	var result map[string]jsontext.Value
	for _, v := range values {
		if v.Kind() != '{' {
			continue
		}
		for k, p := range store.ParseProperties(v) {
			if result == nil {
				result = map[string]jsontext.Value{}
			}
			result[k] = p
		}
	}
	return result
}

func newUUID() string {
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.NewString()
	}
	return id.String()
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return strings.ToValidUTF8(s[:max], "")
}

// SetIP sets or removes the "$ip" property of the event.
func (e *Event) SetIP(ip string, capture bool) {
	props := store.ParseProperties(e.Properties)

	_, exists := props["$ip"]
	if !exists && !capture {
		return
	}

	if capture {
		if exists {
			return // explicitly set by the client, e.g. by a server-side SDK
		}
		props["$ip"], _ = json.Marshal(ip)
	} else {
		delete(props, "$ip")
	}

	if encoded, err := json.Marshal(props, json.Deterministic(true), jsontext.AllowInvalidUTF8(true)); err == nil {
		e.Properties = encoded
	}
}
