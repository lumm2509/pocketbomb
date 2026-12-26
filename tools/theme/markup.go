package theme

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// expression is a value of the markup of a tag, e.g. 'text', 10 or record.name.
type expression struct {
	source   string
	compiled any // see [liquid.RenderContext.Evaluate]
}

func parseExpression(pc liquid.TagParseContext, source string) (expression, error) {
	if strings.Contains(quotedRegex.ReplaceAllString(source, ""), "|") {
		return expression{}, fmt.Errorf("the value %s can't have filters, use {%% assign %%} before", source)
	}
	compiled, err := pc.ParseExpression(source)
	if err != nil {
		return expression{}, fmt.Errorf("invalid value %s: %w", source, err)
	}
	return expression{source: source, compiled: compiled}, nil
}

// literal returns the content of a quoted text, aka. a value that doesn't depend on the page.
func (e expression) literal() (string, bool) {
	if len(e.source) < 2 || (e.source[0] != '\'' && e.source[0] != '"') || e.source[len(e.source)-1] != e.source[0] {
		return "", false
	}
	return e.source[1 : len(e.source)-1], true
}

func (e expression) isEmpty() bool { return e.source == "" }

type option struct {
	name  string
	value expression
}

// Markup are the values of a tag, e.g. {% tag 'argument', option: value %}.
type Markup struct {
	argument expression
	options  []option
}

// Argument returns the first value if it is a quoted text.
func (m *Markup) Argument() (string, bool) { return m.argument.literal() }

// Has reports whether the tag has the option.
func (m *Markup) Has(name string) bool { return m.find(name) != nil }

// Option returns the value of an option if it is a quoted text.
func (m *Markup) Option(name string) (string, bool) {
	if o := m.find(name); o != nil {
		return o.value.literal()
	}
	return "", false
}

func (m *Markup) find(name string) *option {
	if i := slices.IndexFunc(m.options, func(o option) bool { return o.name == name }); i >= 0 {
		return &m.options[i]
	}
	return nil
}

var (
	quotedRegex     = regexp.MustCompile(`'[^']*'|"[^"]*"`)
	optionRegex     = regexp.MustCompile(`(?s)^(\w+)\s*:\s*(.+)$`)
	identifierRegex = regexp.MustCompile(`^[a-zA-Z_]\w*$`)
)

// parseMarkup parses the optional first value and the options, separated by commas.
func parseMarkup(pc liquid.TagParseContext, source string) (*Markup, error) {
	parts, err := splitMarkup(source)
	if err != nil {
		return nil, err
	}

	result := &Markup{}
	for i, part := range parts {
		m := optionRegex.FindStringSubmatch(part)
		if m == nil {
			if i > 0 {
				return nil, fmt.Errorf("invalid option %q", part)
			}
			if result.argument, err = parseExpression(pc, part); err != nil {
				return nil, err
			}
			continue
		}
		if result.Has(m[1]) {
			return nil, fmt.Errorf("duplicated option %q", m[1])
		}
		value, err := parseExpression(pc, m[2])
		if err != nil {
			return nil, err
		}
		result.options = append(result.options, option{m[1], value})
	}

	return result, nil
}

// splitMarkup returns the not empty parts between the commas that aren't in a quoted text.
func splitMarkup(source string) ([]string, error) {
	parts := []string{}
	start := 0
	var quote byte

	add := func(end int) {
		if part := strings.TrimSpace(source[start:end]); part != "" {
			parts = append(parts, part)
		}
		start = end + 1
	}
	for i := range len(source) {
		switch c := source[i]; {
		case quote != 0:
			if c == quote {
				quote = 0
			}
		case c == '\'' || c == '"':
			quote = c
		case c == ',':
			add(i)
		}
	}
	if quote != 0 {
		return nil, errors.New("missing closing quote")
	}
	add(len(source))

	return parts, nil
}
