package posthog

import (
	"bytes"
	"compress/zlib"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/klauspost/compress/zstd"
	"github.com/lumm2509/pocketbomb/tools/analytics/store"
)

// Results of the individual Capture V1 events.
const (
	V1ResultOK   = "ok"
	V1ResultDrop = "drop"
)

// V1Result is the result of a single Capture V1 event.
type V1Result struct {
	Result  string `json:"result"`
	Details string `json:"details,omitempty"`
}

// V1Batch is a decoded Capture V1 request.
type V1Batch struct {
	Events []*Event

	// Results is the per event result keyed by the event uuid.
	Results map[string]*V1Result
}

// v1Options maps the Capture V1 event options to the
// event properties of the older protocols.
var v1Options = map[string]string{
	"process_person_profile":  "$process_person_profile",
	"cookieless_mode":         "$cookieless_mode",
	"disable_skew_correction": "$ignore_sent_at",
	"product_tour_id":         "$product_tour_id",
}

// DecodeV1 decodes the body of a "Capture V1" request, used by the newer
// server-side SDKs (aka. POST /i/v1/analytics/events).
//
// Compared to [Decode], the project token and the sent time are part of
// the request headers and the client expects a result for each event.
func DecodeV1(body []byte, contentEncoding string, sentAt string, now time.Time) (*V1Batch, error) {
	raw, err := decompress(body, contentEncoding)
	if err != nil {
		return nil, err
	}

	var envelope struct {
		Batch []jsontext.Value `json:"batch"`
	}
	if err := unmarshal(raw, &envelope); err != nil {
		return nil, err
	}
	if len(envelope.Batch) > MaxBatchSize {
		return nil, fmt.Errorf("%w: more than %d events", ErrTooLarge, MaxBatchSize)
	}

	sentAtTime, _ := time.Parse(time.RFC3339Nano, sentAt)

	result := &V1Batch{Results: make(map[string]*V1Result, len(envelope.Batch))}

	for _, v := range envelope.Batch {
		var re rawEvent
		if err := json.Unmarshal(v, &re, decodeOptions); err != nil {
			// still try to report the invalid event
			var id struct {
				UUID string `json:"uuid"`
			}
			_ = json.Unmarshal(v, &id, decodeOptions)
			result.Results[id.UUID] = &V1Result{Result: V1ResultDrop, Details: "invalid_event"}
			continue
		}

		if _, err := uuid.Parse(re.UUID); err != nil {
			result.Results[re.UUID] = &V1Result{Result: V1ResultDrop, Details: "invalid_uuid"}
			continue
		}

		event := newEvent(&re, sentAtTime, now)
		if event == nil {
			result.Results[re.UUID] = &V1Result{Result: V1ResultDrop, Details: "invalid_event"}
			continue
		}

		result.Events = append(result.Events, event)
		result.Results[re.UUID] = &V1Result{Result: V1ResultOK}
	}

	return result, nil
}

// liftV1Fields moves the Capture V1 top-level fields to
// the event properties where they were in the older protocols.
func liftV1Fields(re *rawEvent, props map[string]jsontext.Value) {
	setMissing := func(name string, v jsontext.Value) {
		if _, ok := props[name]; !ok && len(v) > 0 && v.Kind() != 'n' {
			props[name] = v
		}
	}

	setMissing("$session_id", re.SessionID)
	setMissing("$window_id", re.WindowID)

	if re.Options.Kind() == '{' {
		options := store.ParseProperties(re.Options)
		for option, name := range v1Options {
			setMissing(name, options[option])
		}
	}
}

func decompress(body []byte, contentEncoding string) ([]byte, error) {
	var r io.Reader

	switch strings.ToLower(strings.TrimSpace(contentEncoding)) {
	case "", "identity", "gzip":
		// (gzip is detected from the body)
		return DecodeBody(body)
	case "deflate":
		zr, err := zlib.NewReader(bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
		}
		defer zr.Close()
		r = zr
	case "zstd":
		zr, err := zstd.NewReader(
			bytes.NewReader(body),
			zstd.WithDecoderConcurrency(1),
			zstd.WithDecoderMaxMemory(MaxDecodedSize),
		)
		if err != nil {
			return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
		}
		defer zr.Close()
		r = zr
	default:
		return nil, fmt.Errorf("%w: unsupported content encoding", ErrInvalidPayload)
	}

	decoded, err := io.ReadAll(io.LimitReader(r, MaxDecodedSize+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidPayload, err)
	}
	if len(decoded) > MaxDecodedSize {
		return nil, ErrTooLarge
	}

	return DecodeBody(decoded)
}
