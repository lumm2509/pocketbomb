package theme

import liquid "github.com/lumm2509/go-liquid"

// Option is a single choice of a select setting.
type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Setting defines a single editable setting.
type Setting struct {
	Type    string   `json:"type"`
	Id      string   `json:"id"`
	Label   string   `json:"label"`
	Info    string   `json:"info,omitempty"`
	Default any      `json:"default,omitempty"`
	Options []Option `json:"options,omitempty"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Step    *float64 `json:"step,omitempty"`
	Unit    string   `json:"unit,omitempty"`

	// Placeholder is the example value shown in the empty editor field.
	Placeholder string `json:"placeholder,omitempty"`

	// VisibleIf hides the setting in the editor unless the other
	// settings have the specified values, e.g. {"media": "video"}.
	VisibleIf map[string]any `json:"visible_if,omitempty"`
}

// Schema defines the settings and the allowed blocks of a section or block.
type Schema struct {
	Name     string    `json:"name"`
	Settings []Setting `json:"settings"`

	// Blocks is the list of the allowed block types ("*" for all).
	Blocks []string `json:"blocks"`

	// Icon is the name of the icon shown in the editor.
	Icon string `json:"icon,omitempty"`

	// Repeat is the id of a "records" setting. The nested blocks are rendered once for
	// each of its records, that are available as {{ block.items }} (record, url and content).
	Repeat string `json:"repeat,omitempty"`

	// Presets are the choices offered by the editor when adding a new section or block.
	// The sections and blocks without presets still work but they can't be added.
	Presets []Preset `json:"presets,omitempty"`

	// Preset is a shorthand for a single preset with the schema name.
	Preset *Node `json:"preset,omitempty"`
}

// Preset is the initial content of a new section or block.
type Preset struct {
	Name     string           `json:"name"`
	Category string           `json:"category,omitempty"`
	Record   bool             `json:"record,omitempty"` // only for the pages with a record
	Settings map[string]any   `json:"settings,omitempty"`
	Blocks   map[string]*Node `json:"blocks,omitempty"`
	Order    []string         `json:"order,omitempty"`
}

// Node is a section or block instance.
type Node struct {
	Type string `json:"type"`

	// Name is an optional label shown in the editor instead of the schema name.
	Name string `json:"name,omitempty"`

	Settings map[string]any   `json:"settings,omitempty"`
	Blocks   map[string]*Node `json:"blocks,omitempty"`
	Order    []string         `json:"order,omitempty"`
	Disabled bool             `json:"disabled,omitempty"`

	// set by the parser
	component *component
	values    *settingValues
}

// Source defines the records of a template (there is a page for each of them).
type Source struct {
	Collection string `json:"collection"`
	Filter     string `json:"filter,omitempty"`
	Expand     string `json:"expand,omitempty"`
}

// Template is a single templates/*.json file (or groups/*.json; aka. without a route).
type Template struct {
	FileName string `json:"-"`

	// Route is the page path. The templates with a source must have at
	// least one record field placeholder, e.g. "/products/{handle}".
	Route string `json:"route,omitempty"`

	Source *Source `json:"source,omitempty"`

	// Title and Description could have record field placeholders, e.g. "{name}".
	Title       string `json:"title,omitempty"`
	Description string `json:"description,omitempty"`

	Layout string `json:"layout,omitempty"`

	Sections map[string]*Node `json:"sections"`
	Order    []string         `json:"order"`

	// set by the parser
	layout *liquid.Template
}
