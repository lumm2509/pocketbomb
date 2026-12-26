package theme

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"

	liquid "github.com/lumm2509/go-liquid"
)

// settingTypes are the supported types of settings. A "header" is only a title of the editor form.
//
// To add a new one see also [checkSetting] and [renderer.settingValue].
var settingTypes = []string{
	"header", "text", "textarea", "richtext", "url", "image", "video", "color", "alignment",
	"collection", "public_key", "select", "number", "range", "checkbox", "records",
}

var (
	settingIdRegex  = regexp.MustCompile(`^[a-zA-Z_]\w{0,63}$`)
	colorRegex      = regexp.MustCompile(`^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,30}|(?:rgb|rgba|hsl|hsla)\([0-9.,%/ ]{1,60}\))$`)
	collectionRegex = regexp.MustCompile(`^[\w-]{1,64}$`)
	publicKeyRegex  = regexp.MustCompile(`^pb_pk_\w+$`) // the private keys must never be published
)

var errRecordsUnavailable = errors.New("the records aren't available")

// checkSettings validates the definition of the settings.
func checkSettings(settings []Setting) error {
	ids := map[string]bool{}

	for _, s := range settings {
		if !slices.Contains(settingTypes, s.Type) {
			return fmt.Errorf("unknown setting type %q", s.Type)
		}
		if s.Type == "header" {
			continue
		}
		if !settingIdRegex.MatchString(s.Id) || ids[s.Id] {
			return fmt.Errorf("invalid or duplicated setting id %q", s.Id)
		}
		ids[s.Id] = true

		if s.Default != nil {
			if err := checkSetting(s, s.Default); err != nil {
				return err
			}
		}
	}

	return nil
}

// checkSetting validates a value of the theme files.
func checkSetting(s Setting, value any) error {
	text, isValid := value.(string)

	switch s.Type {
	case "color":
		isValid = isValid && (text == "" || colorRegex.MatchString(text))
	case "alignment":
		isValid = isValid && slices.Contains([]string{"", "left", "center", "right"}, text)
	case "collection":
		isValid = isValid && (text == "" || collectionRegex.MatchString(text))
	case "public_key":
		isValid = isValid && (text == "" || publicKeyRegex.MatchString(text))
	case "select":
		isValid = isValid && (text == "" || slices.ContainsFunc(s.Options, func(o Option) bool { return o.Value == text }))
	case "number", "range":
		var number float64
		number, isValid = value.(float64)
		isValid = isValid && (s.Min == nil || number >= *s.Min) && (s.Max == nil || number <= *s.Max)
	case "checkbox":
		_, isValid = value.(bool)
	case "records":
		q, err := parseQuery(value)
		if err != nil {
			return fmt.Errorf("%s: %w", s.Id, err)
		}
		isValid = q.Limit >= 0 && q.Limit <= 1000
	}

	if !isValid {
		return fmt.Errorf("%s: invalid %s value", s.Id, s.Type)
	}
	return nil
}

func parseQuery(value any) (Query, error) {
	q := Query{}
	raw, err := json.Marshal(value)
	if err != nil {
		return q, err
	}
	if err := unmarshal(string(raw), &q); err != nil {
		return q, err
	}
	if q.Limit == 0 {
		q.Limit = defaultLimit
	}
	return q, nil
}

// -------------------------------------------------------------------

// settingValues are the values of all settings of a section, block or theme.
type settingValues struct {
	// fixed are the ones that are the same in all pages. They are shared and must not be modified.
	fixed map[string]any

	// perPage are the ones with records or with "{field}" placeholders of the current record.
	perPage []pageSetting
}

type pageSetting struct {
	Setting
	value any
}

// newSettingValues checks the values and adds the default ones. The values of removed settings are ignored.
func newSettingValues(schema []Setting, values map[string]any) (*settingValues, error) {
	result := &settingValues{fixed: make(map[string]any, len(schema))}

	for _, s := range schema {
		if s.Type == "header" {
			continue
		}

		value := values[s.Id]
		if value == nil {
			value = s.Default
		} else if err := checkSetting(s, value); err != nil {
			return nil, err
		}

		if s.Type == "records" {
			q, err := parseQuery(value)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", s.Id, err)
			}
			if q.Collection == "" {
				result.fixed[s.Id] = []any{}
			} else {
				result.perPage = append(result.perPage, pageSetting{s, q})
			}
			continue
		}

		if text, _ := value.(string); paramRegex.MatchString(text) {
			result.perPage = append(result.perPage, pageSetting{s, value})
			continue
		}
		fixed, err := (&renderer{}).settingValue(s, value)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", s.Id, err)
		}
		result.fixed[s.Id] = fixed
	}

	return result, nil
}

// settings returns the values for the current page.
func (r *renderer) settings(values *settingValues) (map[string]any, error) {
	if len(values.perPage) == 0 {
		return values.fixed, nil
	}

	result := maps.Clone(values.fixed)
	for _, s := range values.perPage {
		value, err := r.settingValue(s.Setting, s.value)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", s.Id, err)
		}
		result[s.Id] = value
	}
	return result, nil
}

// settingValue returns the Liquid value of a setting. It is safe even if it comes from a non-developer.
func (r *renderer) settingValue(s Setting, value any) (any, error) {
	text, _ := value.(string)

	switch s.Type {
	case "text", "textarea":
		return r.fill(text), nil
	case "richtext":
		return liquid.SafeHTML(SanitizeHTML(r.fillHTML(text))), nil
	case "url":
		return safeURL(r.fill(text)), nil
	case "image", "video":
		return safeURL(r.fillFileURL(text)), nil
	case "records":
		return r.records(value.(Query))
	}

	return integers(value), nil
}
