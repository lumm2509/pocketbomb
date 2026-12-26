package theme

import (
	"encoding/json"
	"math"
	"reflect"
	"testing"
	"time"
)

type testRecord struct{ data map[string]any }

func (r testRecord) PublicExport() map[string]any { return r.data }
func (r testRecord) MarshalJSON() ([]byte, error) { return json.Marshal(r.data) }

func TestNormalize(t *testing.T) {
	value := map[string]any{
		"nil": nil, "bool": true, "int": 3, "whole": 10.0, "float": 1.5, "big": 1e300, "text": "a<b>&", "invalid": "a\xffb",
		"strings": []string{"a", "b"}, "no strings": []string(nil), "empty": []string{}, "date": time.Unix(1, 0).UTC(),
		"raw": json.RawMessage(`{"a":[1.0,2.5,null]}`), "struct": struct{ Lat float64 }{2}, "int64": int64(7),
		"list": []any{1.0, []string{"x"}, map[string]any{"a": 2.0}}, "nil list": []any(nil), "nil map": map[string]any(nil),
		"record":  testRecord{map[string]any{"n": 4.0, "expand": map[string]any{"r": testRecord{map[string]any{"m": 5.0}}}}},
		"records": []testRecord{{map[string]any{"n": 6.0}}},
	}

	// it must be the same as decoding the JSON
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	expected := map[string]any{}
	if err := json.Unmarshal(raw, &expected); err != nil {
		t.Fatal(err)
	}
	integers(expected)

	result, err := Normalize(value)
	if err != nil {
		t.Fatal(err)
	}
	for k := range value {
		if !reflect.DeepEqual(result[k], expected[k]) {
			t.Errorf("[%s] Expected %#v, got %#v", k, expected[k], result[k])
		}
	}

	if _, err := Normalize(map[string]any{"a": math.NaN()}); err == nil {
		t.Error("Expected an error for NaN")
	}
}
