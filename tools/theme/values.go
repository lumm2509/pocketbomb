package theme

import (
	"encoding/json"
	"fmt"
	"html"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"

	liquid "github.com/lumm2509/go-liquid"
)

// Normalize converts a value to plain maps, slices and scalars that are usable from Liquid.
//
// The result is the same as decoding its JSON.
func Normalize(value map[string]any) (map[string]any, error) {
	result := make(map[string]any, len(value))
	for k, v := range value {
		normalized, err := normalize(v)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", k, err)
		}
		result[k] = normalized
	}
	return result, nil
}

// exporter is implemented by the app records.
type exporter interface {
	PublicExport() map[string]any
}

// normalize avoids the JSON encoding of the most common types.
func normalize(value any) (any, error) {
	switch v := value.(type) {
	case nil, bool, int:
		return v, nil
	case string:
		if utf8.ValidString(v) {
			return v, nil
		}
	case float64:
		if !math.IsNaN(v) && !math.IsInf(v, 0) {
			return integers(v), nil
		}
	case []string:
		if v == nil {
			return nil, nil
		}
		result := make([]any, len(v))
		for i, item := range v {
			result[i] = strings.ToValidUTF8(item, "\uFFFD")
		}
		return result, nil
	case map[string]any:
		if v == nil {
			return nil, nil
		}
		return Normalize(v)
	case []any:
		if v == nil {
			return nil, nil
		}
		result := make([]any, len(v))
		for i, item := range v {
			var err error
			if result[i], err = normalize(item); err != nil {
				return nil, err
			}
		}
		return result, nil
	case exporter:
		return Normalize(v.PublicExport())
	}

	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	var result any
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	return integers(result), nil
}

// integers replaces the whole floats, otherwise 10 is printed as 10.0.
func integers(value any) any {
	switch v := value.(type) {
	case map[string]any:
		for k := range v {
			v[k] = integers(v[k])
		}
	case []any:
		for i := range v {
			v[i] = integers(v[i])
		}
	case float64:
		if v == math.Trunc(v) && math.Abs(v) < 1<<53 {
			return int(v)
		}
	}
	return value
}

// Scalar returns the value if it is a scalar (e.g. nil for a missing query parameter), otherwise its text.
func Scalar(value any) any {
	switch v := value.(type) {
	case nil, bool, int, float64, string:
		return v
	case int64:
		return int(v)
	case liquid.SafeHTML:
		return string(v)
	}
	return scalarString(value)
}

// Text returns the value as text, with the lists and records as JSON.
func Text(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case liquid.SafeHTML:
		return html.UnescapeString(string(v))
	case map[string]any, []any:
		raw, err := json.Marshal(v)
		if err != nil {
			return ""
		}
		return string(raw)
	}
	return liquid.UtilsToString(value)
}

// scalarString returns the text of a scalar, or of the first one of a list.
func scalarString(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case liquid.SafeHTML:
		return string(v)
	case bool:
		return strconv.FormatBool(v)
	case int:
		return strconv.Itoa(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case []any:
		if len(v) > 0 {
			return scalarString(v[0])
		}
	}
	return ""
}

// boundedInt returns a number between 1 and limit (the fallback if the value isn't a positive number).
func boundedInt(value any, fallback int, limit int) int {
	number := 0
	switch v := value.(type) {
	case int:
		number = v
	case int64:
		number = int(v)
	case float64:
		number = int(v)
	case string:
		number, _ = strconv.Atoi(strings.TrimSpace(v))
	}
	if number < 1 {
		number = fallback
	}
	return min(number, limit)
}

// lookup returns a nested record value, also of its expanded relations (e.g. "author.name").
func lookup(record map[string]any, path string) (any, bool) {
	if !strings.Contains(path, ".") {
		value, ok := record[path]
		return value, ok
	}

	var current any = record
	for key := range strings.SplitSeq(path, ".") {
		m, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		if expand, ok := m["expand"].(map[string]any); ok && expand[key] != nil {
			current = expand[key]
			continue
		}
		if current, ok = m[key]; !ok {
			return nil, false
		}
	}

	return current, true
}
