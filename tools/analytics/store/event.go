// Package store defines the types and the low level driver interface
// that the analytics providers (Parquet, DuckDB) must implement.
package store

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"strings"
	"time"
)

// Event is a single analytics event.
type Event struct {
	UUID       string    `json:"uuid"`
	Event      string    `json:"event"`
	DistinctID string    `json:"distinctId"`
	SessionID  string    `json:"sessionId"`
	Timestamp  time.Time `json:"timestamp"`
	ReceivedAt time.Time `json:"receivedAt"`

	// The most frequently queried properties are also stored as separate columns
	// so that they could be aggregated without parsing the properties JSON
	// (see [Columns] and [Event.FillColumns]).
	URL        string `json:"-"`
	Host       string `json:"-"`
	Path       string `json:"-"`
	Referrer   string `json:"-"`
	Browser    string `json:"-"`
	OS         string `json:"-"`
	DeviceType string `json:"-"`
	Country    string `json:"-"`
	UTMSource  string `json:"-"`
	Lib        string `json:"-"`

	// Properties is the raw JSON object with all event properties.
	Properties jsontext.Value `json:"properties"`
}

// Columns maps the event properties that have a dedicated column to the column name.
var Columns = map[string]string{
	"event":               "event",
	"distinct_id":         "distinct_id",
	"$session_id":         "session_id",
	"$current_url":        "url",
	"$host":               "host",
	"$pathname":           "path",
	"$referring_domain":   "referrer",
	"$browser":            "browser",
	"$os":                 "os",
	"$device_type":        "device_type",
	"$geoip_country_code": "country",
	"utm_source":          "utm_source",
	"$lib":                "lib",
}

// column returns a pointer to the event field of the specified column.
func (e *Event) column(name string) *string {
	switch name {
	case "event":
		return &e.Event
	case "distinct_id":
		return &e.DistinctID
	case "session_id":
		return &e.SessionID
	case "url":
		return &e.URL
	case "host":
		return &e.Host
	case "path":
		return &e.Path
	case "referrer":
		return &e.Referrer
	case "browser":
		return &e.Browser
	case "os":
		return &e.OS
	case "device_type":
		return &e.DeviceType
	case "country":
		return &e.Country
	case "utm_source":
		return &e.UTMSource
	case "lib":
		return &e.Lib
	}

	return nil
}

// FillColumns populates the dedicated columns from the event properties
// (the event and distinct_id are never overwritten).
func (e *Event) FillColumns() {
	props := ParseProperties(e.Properties)

	for property, column := range Columns {
		if column == "event" || column == "distinct_id" {
			continue
		}
		if v, ok := props[property]; ok {
			*e.column(column) = ValueString(v)
		}
	}
}

// ParseProperties decodes only the first level of the raw properties.
func ParseProperties(raw jsontext.Value) map[string]jsontext.Value {
	props := map[string]jsontext.Value{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &props)
	}
	return props
}

// ValueString returns the comparable string representation of a raw JSON value
// (empty for null, unquoted for strings and the JSON itself for everything else).
func ValueString(v jsontext.Value) string {
	switch v.Kind() {
	case 'n', 0:
		return ""
	case '"':
		var s string
		_ = json.Unmarshal(v, &s)
		return s
	}

	return strings.TrimSpace(string(v))
}
