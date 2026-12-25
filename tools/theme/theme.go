// Package theme implements the website themes: Liquid sources and JSON pages
// (sections, blocks and settings) that are compiled to plain HTML, CSS and JS.
//
// It doesn't know anything about the app (see core.Website for the storage and the records).
//
// Theme files:
//
//	layout/theme.liquid          page skeleton ({{ content_for_header }}, {{ groups.header }}, {{ content_for_layout }})
//	templates/*.json             pages (route, optional records source, sections)
//	groups/*.json                sections shared by all pages (e.g. header and footer)
//	sections/*.liquid            page sections with a {% schema %} of their settings
//	blocks/*.liquid              blocks that could be placed in the sections (or in other blocks)
//	snippets/*.liquid            {% render 'name' %} partials
//	assets/*                     static files (text, images and fonts) served at /assets/*
//	config/settings_schema.json  global settings definition
//	config/settings.json         global settings values
package theme

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"mime"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	liquid "github.com/lumm2509/go-liquid"
)

//go:embed all:default
var defaultFS embed.FS

// Limits of a single theme.
const (
	MaxFileSize   = 1 << 20 // text files
	MaxBinarySize = 5 << 20 // images and fonts
	maxBlockDepth = 8
	maxPartials   = 500
)

// NotFoundTemplate is the name of the template of the missing pages.
const NotFoundTemplate = "404"

// ReservedSegments are the first path segments that can't be used by the pages.
var ReservedSegments = []string{"api", "_", "application", "oauth2", "assets", ".well-known"}

const binaryExtensions = `png|jpg|jpeg|gif|webp|avif|ico|woff|woff2|ttf|otf`

var (
	filePathRegex  = regexp.MustCompile(`^(?:(?:layout|sections|blocks|snippets)/[\w-]{1,64}\.liquid|(?:templates|groups|config)/[\w-]{1,64}\.json|assets/[\w-][\w.-]{0,99}\.(?:css|js|mjs|json|svg|txt|xml|webmanifest|` + binaryExtensions + `))$`)
	binaryRegex    = regexp.MustCompile(`^assets/.+\.(?:` + binaryExtensions + `)$`)
	schemaRegex    = regexp.MustCompile(`(?s)\{%-?\s*schema\s*-?%\}(.*?)\{%-?\s*endschema\s*-?%\}`)
	styleRegex     = regexp.MustCompile(`(?s)\{%-?\s*stylesheet\s*-?%\}(.*?)\{%-?\s*endstylesheet\s*-?%\}`)
	scriptRegex    = regexp.MustCompile(`(?s)\{%-?\s*javascript\s*-?%\}(.*?)\{%-?\s*endjavascript\s*-?%\}`)
	nodeIdRegex    = regexp.MustCompile(`^[\w-]{1,64}$`)
	routeRegex     = regexp.MustCompile(`^/[^\s?#%\\\x00-\x1f]*$`)
	htmlParamRegex = regexp.MustCompile(`<p>\s*\{\w+(?:\.\w+)*\}\s*</p>|\{\w+(?:\.\w+)*\}`)
	paramRegex     = regexp.MustCompile(`\{(\w+(?:\.\w+)*)\}`)
)

// Files maps the theme file paths to their content.
type Files map[string]string

// DefaultFiles returns the files of the embedded default theme.
func DefaultFiles() Files {
	result := Files{}

	err := fs.WalkDir(defaultFS, "default", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := defaultFS.ReadFile(path)
		if err != nil {
			return err
		}
		result[strings.TrimPrefix(path, "default/")] = string(raw)
		return nil
	})
	if err != nil {
		panic(err) // the files are embedded
	}

	return result
}

// IsContentPath reports whether the file has only content (aka. it can't add code to the pages).
func IsContentPath(path string) bool {
	return strings.HasPrefix(path, "templates/") || strings.HasPrefix(path, "groups/") || path == "config/settings.json"
}

// IsBinaryPath reports whether the file is an image or a font, aka. its content isn't text.
func IsBinaryPath(path string) bool {
	return binaryRegex.MatchString(path)
}

func maxSize(path string) int {
	if IsBinaryPath(path) {
		return MaxBinarySize
	}
	return MaxFileSize
}

// contentTypes are the types that could be missing in the system.
var contentTypes = map[string]string{
	".avif": "image/avif", ".ico": "image/x-icon", ".webp": "image/webp", ".webmanifest": "application/manifest+json",
	".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".mjs": "text/javascript; charset=utf-8",
}

// ContentType returns the content type of an assets/* file.
func ContentType(path string) string {
	ext := filepath.Ext(path)
	if t := contentTypes[ext]; t != "" {
		return t
	}
	if t := mime.TypeByExtension(ext); t != "" {
		return t
	}
	return "text/plain; charset=utf-8"
}

// CheckFile validates the path and the size of a single theme file.
func CheckFile(path string, content string) error {
	if !filePathRegex.MatchString(path) {
		return fmt.Errorf("%s: invalid theme file path", path)
	}
	if limit := maxSize(path); len(content) > limit {
		return fmt.Errorf("%s: the file exceeds the max allowed size of %d bytes", path, limit)
	}
	if !IsBinaryPath(path) && !utf8.ValidString(content) {
		return fmt.Errorf("%s: the file isn't valid UTF-8 text", path)
	}
	return nil
}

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

// SettingTypes is the list of the supported setting types ("header" is only a title of the editor form).
var SettingTypes = []string{"header", "text", "textarea", "richtext", "url", "image", "video", "color", "number", "range", "checkbox", "select", "alignment", "collection", "public_key", "records"}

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
}

// Source defines the records of a template (one page is generated for each of them).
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
}

// Path returns the page path for the provided record (nil for the templates without source).
func (t *Template) Path(record map[string]any) (string, error) {
	if t.Source == nil {
		return t.Route, nil
	}

	var err error
	path := paramRegex.ReplaceAllStringFunc(t.Route, func(match string) string {
		value, _ := lookup(record, match[1:len(match)-1])
		str := scalarString(value)
		if str == "" || str == "." || str == ".." || strings.ContainsAny(str, "/\\") || strings.ContainsFunc(str, func(r rune) bool { return r < ' ' }) {
			err = fmt.Errorf("the record value of %s can't be used in a path", match)
		}
		return str
	})
	if err == nil && isReservedPath(path) {
		err = fmt.Errorf("the path %q is reserved", path)
	}

	return path, err
}

func isReservedPath(path string) bool {
	first, _, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
	return slices.Contains(ReservedSegments, strings.ToLower(first))
}

// component is a parsed section or block file.
type component struct {
	schema   Schema
	template *liquid.Template
}

// Theme is a parsed and validated set of theme files. It is safe for concurrent use.
type Theme struct {
	Settings       map[string]any
	SettingsSchema []Setting
	Assets         map[string]string // path (e.g. "/assets/app.css") -> content

	templates map[string]*Template
	groups    map[string]*Template
	layouts   map[string]*liquid.Template
	sections  map[string]*component
	blocks    map[string]*component
	head      string
}

// Templates returns all page templates sorted by precedence (the ones without a source first).
func (t *Theme) Templates() []*Template {
	return slices.SortedFunc(maps.Values(t.templates), func(a, b *Template) int {
		if (a.Source == nil) != (b.Source == nil) {
			if a.Source == nil {
				return -1
			}
			return 1
		}
		return strings.Compare(a.FileName, b.FileName)
	})
}

// Template returns a single page template by its name.
func (t *Theme) Template(name string) *Template {
	return t.templates[name]
}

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

// Parse parses and validates all theme files.
func Parse(files Files) (*Theme, error) {
	t := &Theme{
		Settings:  map[string]any{},
		Assets:    map[string]string{},
		templates: map[string]*Template{},
		groups:    map[string]*Template{},
		layouts:   map[string]*liquid.Template{},
		sections:  map[string]*component{},
		blocks:    map[string]*component{},
	}

	if err := checkRecursion(files); err != nil {
		return nil, err
	}

	var styles, scripts strings.Builder

	for _, path := range slices.Sorted(maps.Keys(files)) {
		content := files[path]
		if err := CheckFile(path, content); err != nil {
			return nil, err
		}

		dir, name, _ := strings.Cut(path, "/")
		base := strings.TrimSuffix(strings.TrimSuffix(name, ".liquid"), ".json")

		var err error
		switch dir {
		case "layout":
			t.layouts[base], err = parseLiquid(files, content)
		case "snippets":
			_, err = parseLiquid(files, content)
		case "sections", "blocks":
			var c *component
			c, err = parseComponent(files, content, &styles, &scripts)
			if dir == "sections" {
				t.sections[base] = c
			} else {
				t.blocks[base] = c
			}
		case "templates", "groups":
			tpl := &Template{}
			if err = unmarshal(content, tpl); err == nil {
				tpl.FileName = base
				if dir == "templates" {
					t.templates[base] = tpl
				} else {
					t.groups[base] = tpl
				}
			}
		case "assets":
			t.Assets["/"+path] = content
		case "config":
			switch base {
			case "settings":
				err = unmarshal(content, &t.Settings)
			case "settings_schema":
				if err = unmarshal(content, &t.SettingsSchema); err == nil {
					err = checkSettings(t.SettingsSchema)
				}
			default:
				err = errors.New("unknown config file")
			}
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
	}

	// the sections and blocks css and js are bundled in single files
	for path, bundle := range map[string]string{"/assets/sections.css": styles.String(), "/assets/sections.js": scripts.String()} {
		if bundle == "" {
			continue
		}
		if _, ok := t.Assets[path]; ok {
			return nil, fmt.Errorf("%s: the file name is reserved for the sections bundle", strings.TrimPrefix(path, "/"))
		}
		t.Assets[path] = bundle
		if strings.HasSuffix(path, ".css") {
			t.head += `<link rel="stylesheet" href="` + AssetURL(path, bundle) + `">`
		} else {
			t.head += `<script defer src="` + AssetURL(path, bundle) + `"></script>`
		}
	}

	return t, t.validate()
}

func (t *Theme) validate() error {
	if err := t.checkValues(t.SettingsSchema, t.Settings); err != nil {
		return fmt.Errorf("config/settings.json: %w", err)
	}

	routes := map[string]string{}

	for _, name := range slices.Sorted(maps.Keys(t.templates)) {
		tpl := t.templates[name]
		if err := t.validateTemplate(tpl); err != nil {
			return fmt.Errorf("templates/%s.json: %w", name, err)
		}
		if other, ok := routes[tpl.Route]; ok && tpl.Route != "" {
			return fmt.Errorf("templates/%s.json: the route %q is already used by templates/%s.json", name, tpl.Route, other)
		}
		routes[tpl.Route] = name
	}

	for _, name := range slices.Sorted(maps.Keys(t.groups)) {
		group := t.groups[name]
		if err := t.checkNodes(group.Sections, group.Order, t.sections, nil, 0); err != nil {
			return fmt.Errorf("groups/%s.json: %w", name, err)
		}
	}

	// the presets would otherwise fail only when they are used
	for dir, components := range map[string]map[string]*component{"sections": t.sections, "blocks": t.blocks} {
		for _, name := range slices.Sorted(maps.Keys(components)) {
			for _, p := range components[name].schema.Presets {
				node := &Node{Type: name, Settings: p.Settings, Blocks: p.Blocks, Order: p.Order}
				if err := t.checkNodes(map[string]*Node{"preset": node}, []string{"preset"}, components, []string{"*"}, 0); err != nil {
					return fmt.Errorf("%s/%s.liquid: invalid preset %q: %w", dir, name, p.Name, err)
				}
			}
		}
	}

	return nil
}

func (t *Theme) validateTemplate(tpl *Template) error {
	if tpl.Layout == "" {
		tpl.Layout = "theme"
	}
	if t.layouts[tpl.Layout] == nil {
		return fmt.Errorf("missing layout/%s.liquid", tpl.Layout)
	}

	if tpl.FileName == NotFoundTemplate {
		if tpl.Route != "" || tpl.Source != nil {
			return errors.New("the 404 template can't have a route or source")
		}
	} else {
		if tpl.Route == "" && tpl.Source == nil {
			tpl.Route = "/" + tpl.FileName
			if tpl.FileName == "index" {
				tpl.Route = "/"
			}
		}
		if len(tpl.Route) > 1 {
			tpl.Route = strings.TrimRight(tpl.Route, "/")
		}

		withoutParams := paramRegex.ReplaceAllString(tpl.Route, "x")
		if !routeRegex.MatchString(tpl.Route) || strings.ContainsAny(withoutParams, "{}") || strings.Contains(tpl.Route, "//") ||
			slices.ContainsFunc(strings.Split(tpl.Route, "/"), func(s string) bool { return s == "." || s == ".." }) {
			return fmt.Errorf("invalid route %q", tpl.Route)
		}
		if isReservedPath(tpl.Route) {
			return fmt.Errorf("the route %q is reserved", tpl.Route)
		}

		hasParams := paramRegex.MatchString(tpl.Route)
		if tpl.Source != nil && (tpl.Source.Collection == "" || !hasParams) {
			return errors.New(`the templates with a source must have a collection and a route with a record field, e.g. "/products/{id}"`)
		}
		if tpl.Source == nil && hasParams {
			return errors.New("the routes with a record field must have a source")
		}
	}

	return t.checkNodes(tpl.Sections, tpl.Order, t.sections, nil, 0)
}

func (t *Theme) checkNodes(nodes map[string]*Node, order []string, components map[string]*component, allowed []string, depth int) error {
	if depth > maxBlockDepth {
		return fmt.Errorf("the blocks can't be nested more than %d levels", maxBlockDepth)
	}

	seen := map[string]bool{}
	for _, id := range order {
		if nodes[id] == nil || seen[id] {
			return fmt.Errorf("the order has a missing or duplicated item %q", id)
		}
		seen[id] = true
	}

	for id, node := range nodes {
		if !nodeIdRegex.MatchString(id) || !seen[id] {
			return fmt.Errorf("the item %q has an invalid id or isn't in the order", id)
		}

		c := components[node.Type]
		if c == nil {
			return fmt.Errorf("%s: unknown type %q", id, node.Type)
		}
		if depth > 0 && !slices.Contains(allowed, "*") && !slices.Contains(allowed, node.Type) {
			return fmt.Errorf("%s: the block %q isn't allowed here", id, node.Type)
		}
		if err := t.checkValues(c.schema.Settings, node.Settings); err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		if err := t.checkNodes(node.Blocks, node.Order, t.blocks, c.schema.Blocks, depth+1); err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
	}

	return nil
}

func parseComponent(files Files, content string, styles, scripts *strings.Builder) (*component, error) {
	c := &component{}

	matches := schemaRegex.FindAllStringSubmatch(content, -1)
	if len(matches) != 1 {
		return nil, errors.New("expected exactly one {% schema %} tag")
	}
	if err := unmarshal(matches[0][1], &c.schema); err != nil {
		return nil, fmt.Errorf("invalid schema: %w", err)
	}
	if c.schema.Name == "" {
		return nil, errors.New("invalid schema: missing name")
	}
	if err := checkSettings(c.schema.Settings); err != nil {
		return nil, fmt.Errorf("invalid schema: %w", err)
	}
	if p := c.schema.Preset; p != nil {
		c.schema.Presets = append(c.schema.Presets, Preset{Name: c.schema.Name, Settings: p.Settings, Blocks: p.Blocks, Order: p.Order})
		c.schema.Preset = nil
	}
	if c.schema.Repeat != "" && !slices.ContainsFunc(c.schema.Settings, func(s Setting) bool { return s.Id == c.schema.Repeat && s.Type == "records" }) {
		return nil, fmt.Errorf("invalid schema: the repeat setting %q must be of type records", c.schema.Repeat)
	}
	if c.schema.Settings == nil {
		c.schema.Settings = []Setting{}
	}
	if c.schema.Blocks == nil {
		c.schema.Blocks = []string{}
	}
	content = schemaRegex.ReplaceAllString(content, "")

	for _, m := range styleRegex.FindAllStringSubmatch(content, -1) {
		styles.WriteString(strings.TrimSpace(m[1]) + "\n")
	}
	content = styleRegex.ReplaceAllString(content, "")

	for _, m := range scriptRegex.FindAllStringSubmatch(content, -1) {
		// isolated scope + a failing section doesn't stop the others
		scripts.WriteString("try{(function(){\n" + strings.TrimSpace(m[1]) + "\n})()}catch(e){console.error(e)}\n")
	}
	content = scriptRegex.ReplaceAllString(content, "")

	var err error
	c.template, err = parseLiquid(files, content)

	return c, err
}

// partials is the {% render %} file system of a single parsed file.
//
// go-liquid loads the partials while parsing and it never returns for the ones that include
// themselves, hence the limit of the total loaded files (in addition to [checkRecursion]).
type partials struct {
	files Files
	total int
}

func (p *partials) ReadTemplateFile(name string) (string, error) {
	p.total++
	if p.total > maxPartials {
		return "", fmt.Errorf("snippets/%s.liquid: too many (or recursive) snippets", strings.TrimPrefix(name, "snippets/"))
	}

	content, ok := p.files["snippets/"+strings.TrimPrefix(name, "snippets/")+".liquid"]
	if !ok {
		return "", fmt.Errorf("missing snippet %q", name)
	}

	return content, nil
}

var (
	tagRegex     = regexp.MustCompile(`\{%-?\s*(\w+)`)
	partialRegex = regexp.MustCompile(`\b(?:render|include)\s+(?:'([^']+)'|"([^"]+)")`)
	blockTags    = []string{"if", "unless", "case", "for", "tablerow", "capture", "comment", "raw", "doc", "ifchanged"}
)

// checkTags reports the block tags that aren't closed (they are silently accepted by go-liquid).
func checkTags(content string) error {
	open := []string{}

	for _, m := range tagRegex.FindAllStringSubmatch(content, -1) {
		tag := m[1]
		last := ""
		if len(open) > 0 {
			last = open[len(open)-1]
		}

		if (last == "raw" || last == "comment" || last == "doc") && tag != "end"+last {
			continue
		}
		if slices.Contains(blockTags, tag) {
			open = append(open, tag)
		} else if name, ok := strings.CutPrefix(tag, "end"); ok && slices.Contains(blockTags, name) {
			if name != last {
				return fmt.Errorf("unexpected {%% %s %%}", tag)
			}
			open = open[:len(open)-1]
		}
	}

	if len(open) > 0 {
		return fmt.Errorf("the {%% %s %%} tag was never closed", open[len(open)-1])
	}
	return nil
}

// checkRecursion reports the snippets that (directly or not) include themselves.
func checkRecursion(files Files) error {
	const visiting, done = 1, 2
	state := map[string]int{}

	var visit func(path string) error
	visit = func(path string) error {
		content, ok := files[path]
		if !ok || state[path] == done {
			return nil
		}
		if state[path] == visiting {
			return fmt.Errorf("%s: recursive snippets aren't allowed", path)
		}
		state[path] = visiting
		for _, m := range partialRegex.FindAllStringSubmatch(content, -1) {
			if err := visit("snippets/" + strings.TrimPrefix(m[1]+m[2], "snippets/") + ".liquid"); err != nil {
				return err
			}
		}
		state[path] = done
		return nil
	}

	for _, path := range slices.Sorted(maps.Keys(files)) {
		if strings.HasPrefix(path, "snippets/") {
			if err := visit(path); err != nil {
				return err
			}
		}
	}
	return nil
}

func parseLiquid(files Files, content string) (*liquid.Template, error) {
	if err := checkTags(content); err != nil {
		return nil, err
	}

	env := liquid.NewEnvironment()
	env.FileSystem = &partials{files: files}
	env.DefaultResourceLimits.RenderLengthLimit = 8 << 20
	env.RegisterFilter(filters{})

	return liquid.ParseWithEnv(content, env, nil)
}

func unmarshal(content string, target any) error {
	decoder := json.NewDecoder(strings.NewReader(content))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return fmt.Errorf("invalid json: %w", err)
	}
	if decoder.More() {
		return errors.New("invalid json: unexpected trailing data")
	}
	return nil
}
