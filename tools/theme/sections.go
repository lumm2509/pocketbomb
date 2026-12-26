package theme

import (
	"context"
	"errors"
	"fmt"
)

// Query parameters of the section rendering: any page url returns only the HTML of some of its sections.
const (
	SectionParam      = "section_id" // a single section as HTML
	SectionsParam     = "sections"   // comma separated ids, as a JSON object
	SectionsListParam = "sections[]" // same as above but repeated
	MaxSections       = 5
)

// ErrMissingSection is returned for a section that isn't in the page nor in the theme files.
var ErrMissingSection = errors.New("missing section")

// IsSectionId reports whether the value could be the id of a section.
func IsSectionId(id string) bool { return nodeIdRegex.MatchString(id) }

// RenderSection returns the HTML of a single section in the context of the page.
//
// The id is the one of a section of the template or of the groups. Otherwise it is the name
// of a sections/*.liquid file, that is rendered with the default values of its settings.
func (t *Theme) RenderSection(ctx context.Context, tpl *Template, page *Page, id string) (result string, err error) {
	defer recoverRender(&err)

	node := t.findSection(tpl, id)
	if node == nil || node.Disabled {
		return "", fmt.Errorf("%w %q", ErrMissingSection, id)
	}

	r := t.newRenderer(ctx, page)
	if err := r.loadGlobals(tpl); err != nil {
		return "", err
	}

	return r.section(id, node)
}

func (t *Theme) findSection(tpl *Template, id string) *Node {
	if node := tpl.Sections[id]; node != nil {
		return node
	}
	if node := t.groupSections[id]; node != nil {
		return node
	}
	if c := t.sections[id]; c != nil {
		return c.standalone
	}
	return nil
}
