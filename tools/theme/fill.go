package theme

import (
	"html"
	"regexp"
	"strings"
)

// recordURLParam is the placeholder and the Liquid variable with the page path of the current record.
const recordURLParam = "record_url"

var (
	paramRegex     = regexp.MustCompile(`\{(\w+(?:\.\w+)*)\}`)
	htmlParamRegex = regexp.MustCompile(`<p>\s*\{\w+(?:\.\w+)*\}\s*</p>|\{\w+(?:\.\w+)*\}`)
)

// fill replaces the "{field}" placeholders with the values of the current record
// (the ones that aren't its fields are left as they are).
func (r *renderer) fill(text string) string {
	return r.fillParams(text, false)
}

// fillHTML is the same as [renderer.fill] but for a HTML, that must be sanitized after it.
func (r *renderer) fillHTML(text string) string {
	if r.record == nil {
		return text
	}

	// the values of the editor fields are already html
	text = htmlParamRegex.ReplaceAllStringFunc(text, func(match string) string {
		value, _ := lookup(r.record, strings.Trim(paramRegex.FindString(match), "{}"))
		str := strings.TrimSpace(scalarString(value))
		if strings.HasPrefix(str, "<") && strings.HasSuffix(str, ">") {
			// its braces aren't placeholders
			return strings.NewReplacer("{", "&#123;", "}", "&#125;").Replace(str)
		}
		return match
	})

	return r.fillParams(text, true)
}

// fillFileURL is the same as [renderer.fill] but a single placeholder of a file field is replaced with the url of the file.
func (r *renderer) fillFileURL(text string) string {
	name := strings.Trim(text, "{}")
	if r.record == nil || paramRegex.FindString(text) != text || name == "" {
		return r.fill(text)
	}

	value, ok := lookup(r.record, name)
	if !ok {
		return "" // a missing image instead of a broken one
	}
	if !strings.Contains(scalarString(value), "://") {
		if url := fileURL(r.record, name, ""); url != "" {
			return url
		}
	}
	return r.fill(text)
}

func (r *renderer) fillParams(text string, escape bool) string {
	if r.record == nil {
		return text
	}

	return paramRegex.ReplaceAllStringFunc(text, func(match string) string {
		name := strings.Trim(match, "{}")
		value, ok := lookup(r.record, name)
		if !ok && name == recordURLParam {
			value, ok = r.recordURL, true
		}
		if !ok {
			return match
		}
		if escape {
			return html.EscapeString(scalarString(value))
		}
		return scalarString(value)
	})
}
