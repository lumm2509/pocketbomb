package theme

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// component is a parsed sections/*.liquid or blocks/*.liquid file.
type component struct {
	path     string
	schema   Schema
	template *liquid.Template

	// standalone is an instance with the default settings
	standalone *Node
}

func (c *component) isBlock() bool { return strings.HasPrefix(c.path, "blocks/") }

// Tags whose content isn't Liquid.
var (
	schemaRegex     = regexp.MustCompile(`(?s)\{%-?\s*schema\s*-?%\}(.*?)\{%-?\s*endschema\s*-?%\}`)
	stylesheetRegex = regexp.MustCompile(`(?s)\{%-?\s*stylesheet\s*-?%\}(.*?)\{%-?\s*endstylesheet\s*-?%\}`)
	javascriptRegex = regexp.MustCompile(`(?s)\{%-?\s*javascript\s*-?%\}(.*?)\{%-?\s*endjavascript\s*-?%\}`)
)

// cutTag returns the contents of the tags and the source without them (but with
// the same lines, otherwise the ones of the errors would be wrong).
func cutTag(source string, regex *regexp.Regexp) (contents []string, rest string) {
	rest = regex.ReplaceAllStringFunc(source, func(match string) string {
		contents = append(contents, strings.TrimSpace(regex.FindStringSubmatch(match)[1]))
		return strings.Repeat("\n", strings.Count(match, "\n"))
	})
	return contents, rest
}

func parseSchema(contents []string) (Schema, error) {
	schema := Schema{}

	if len(contents) != 1 {
		return schema, errors.New("expected exactly one {% schema %} tag")
	}
	if err := unmarshal(contents[0], &schema); err != nil {
		return schema, fmt.Errorf("invalid schema: %w", err)
	}
	if schema.Name == "" {
		return schema, errors.New("invalid schema: missing name")
	}
	if err := checkSettings(schema.Settings); err != nil {
		return schema, fmt.Errorf("invalid schema: %w", err)
	}
	if schema.Repeat != "" && !slices.ContainsFunc(schema.Settings, func(s Setting) bool { return s.Id == schema.Repeat && s.Type == "records" }) {
		return schema, fmt.Errorf("invalid schema: the repeat setting %q must be of type records", schema.Repeat)
	}

	if p := schema.Preset; p != nil {
		schema.Presets = append(schema.Presets, Preset{Name: schema.Name, Settings: p.Settings, Blocks: p.Blocks, Order: p.Order})
		schema.Preset = nil
	}
	if schema.Settings == nil {
		schema.Settings = []Setting{}
	}
	if schema.Blocks == nil {
		schema.Blocks = []string{}
	}

	return schema, nil
}
