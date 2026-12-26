package theme

import (
	"errors"
	"fmt"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// Tags returns the definition of the tags of this package, sorted by
// their name together with the provided ones.
func Tags(tags ...*Tag) ([]*Tag, error) {
	all, err := joinTags((&parser{}).builtinTags(), tags)
	if err != nil {
		return nil, err
	}
	return sortTags(all), nil
}

// builtinTags are the tags that depend only on the theme files and on the [Page].
func (p *parser) builtinTags() []*Tag {
	return []*Tag{
		newRenderTag(p.snippet),
		newAuthTag(),
		newSectionTag(p),
		newSectionsTag(p),
	}
}

// newAuthTag returns the {% auth %}...{% else %}...{% endauth %} tag, a shorthand of {% if user %}.
func newAuthTag() *Tag {
	return &Tag{
		Name:        "auth",
		Description: "Content for the signed in visitors, with an optional {% else %} for the guests.",
		HasBody:     true,
		compile: func(name string, source string, pc liquid.TagParseContext) (liquid.Tag, error) {
			if strings.TrimSpace(source) != "" {
				return nil, tagError(name, errors.New("doesn't have options"))
			}
			return liquid.StandardTags["if"](name, "user", pc)
		},
	}
}

// newSectionTag returns the {% section 'name' %} tag of the layouts.
func newSectionTag(p *parser) *Tag {
	return &Tag{
		Name:        "section",
		Description: "Outputs a sections/*.liquid file with its default settings. Only for the layouts.",
		Argument:    "section name",
		Check: p.checkLayoutTag(func(name string) error {
			if p.theme.sections[name] == nil {
				return fmt.Errorf("missing sections/%s.liquid", name)
			}
			return nil
		}),
		Render: func(call *TagCall) error {
			name, _ := call.node.markup.Argument()
			r := call.file.renderer
			content, err := r.section(name, r.theme.sections[name].standalone)
			call.WriteHTML(content)
			return err
		},
	}
}

// newSectionsTag returns the {% sections 'name' %} tag of the layouts.
func newSectionsTag(p *parser) *Tag {
	return &Tag{
		Name:        "sections",
		Description: "Outputs the sections of a groups/*.json file. Only for the layouts.",
		Argument:    "group name",
		Check: p.checkLayoutTag(func(name string) error {
			if p.theme.groups[name] == nil {
				return fmt.Errorf("missing groups/%s.json", name)
			}
			return nil
		}),
		Render: func(call *TagCall) error {
			name, _ := call.node.markup.Argument()
			content, err := call.file.renderer.group(name)
			call.WriteHTML(content)
			return err
		},
	}
}

// checkLayoutTag validates the tags that are available only in the
// layouts (otherwise a section could include itself).
func (p *parser) checkLayoutTag(check func(name string) error) func(markup *Markup) error {
	return func(markup *Markup) error {
		if !p.inLayout {
			return errors.New("is available only in the layouts")
		}
		name, ok := markup.Argument()
		if !ok {
			return errors.New("the first value must be a quoted name")
		}
		return check(name)
	}
}
