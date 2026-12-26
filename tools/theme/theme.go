// Package theme implements the website themes: Liquid sources and JSON pages
// (sections, blocks and settings) that are parsed once and rendered to HTML on every visit.
//
// It doesn't know anything about the app: core.Website provides the storage, the
// records (see [Page]) and the tags of the app capabilities (see [Tag]).
//
// Theme files:
//
//	layout/theme.liquid          page skeleton ({{ content_for_header }}, {% sections 'header' %}, {{ content_for_layout }})
//	templates/*.json             pages (route, optional records source, sections)
//	groups/*.json                sections shared by all pages (e.g. header and footer)
//	sections/*.liquid            page sections with a {% schema %} of their settings
//	blocks/*.liquid              blocks that could be placed in the sections (or in other blocks)
//	snippets/*.liquid            {% render 'name' %} partials
//	assets/*                     static files (text, images and fonts) served at /assets/*
//	config/settings_schema.json  global settings definition
//	config/settings.json         global settings values
//
// Everything that doesn't depend on the visit is done by [Parse]: the errors are reported when the
// files are saved and a render only evaluates the compiled files.
package theme

import (
	"maps"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// Theme is a parsed and validated set of theme files. It is safe for concurrent use.
type Theme struct {
	SettingsSchema []Setting
	Assets         map[string]string // path (e.g. "/assets/app.css") -> content

	// empty is a file without content. It has the tags, filters and limits of all files
	empty *liquid.Template

	settings  *settingValues
	templates map[string]*Template
	groups    map[string]*Template
	sections  map[string]*component
	blocks    map[string]*component
	head      string // tags of the bundled css and js

	// by precedence
	sorted  []*Template
	sources []*Template // the ones with a source

	// groupSections are the sections of the groups by their id
	groupSections map[string]*Node
}

// Templates returns all page templates sorted by precedence (the ones without a source first).
//
// The result is shared and must not be modified.
func (t *Theme) Templates() []*Template { return t.sorted }

// Template returns a single page template by its name.
func (t *Theme) Template(name string) *Template { return t.templates[name] }

// Sections returns the schemas of the sections by their type.
func (t *Theme) Sections() map[string]Schema { return schemas(t.sections) }

// Blocks returns the schemas of the blocks by their type.
func (t *Theme) Blocks() map[string]Schema { return schemas(t.blocks) }

func schemas(components map[string]*component) map[string]Schema {
	result := make(map[string]Schema, len(components))
	for k, c := range components {
		result[k] = c.schema
	}
	return result
}

// index prepares the lookups of the renders.
func (t *Theme) index() {
	t.sorted = slices.SortedFunc(maps.Values(t.templates), func(a, b *Template) int {
		if (a.Source == nil) != (b.Source == nil) {
			if a.Source == nil {
				return -1
			}
			return 1
		}
		return strings.Compare(a.FileName, b.FileName)
	})
	for _, tpl := range t.sorted {
		if tpl.Source != nil {
			t.sources = append(t.sources, tpl)
		}
	}

	t.groupSections = map[string]*Node{}
	for _, name := range slices.Backward(slices.Sorted(maps.Keys(t.groups))) {
		maps.Copy(t.groupSections, t.groups[name].Sections)
	}
}
