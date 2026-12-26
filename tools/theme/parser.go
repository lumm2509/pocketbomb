package theme

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

const maxBlockDepth = 8

var nodeIdRegex = regexp.MustCompile(`^[\w-]{1,64}$`)

// parser is the state of a single [Parse].
type parser struct {
	files    Files
	theme    *Theme
	tags     map[string]*Tag
	env      *liquid.Environment
	snippets map[string]*snippet
	layouts  map[string]*liquid.Template

	styles, scripts strings.Builder

	inLayout bool // aka. the current file is a layout
}

// parseOrder are the directories in the order in which they are
// parsed, because each file could use the ones of the previous directories.
var parseOrder = []string{"config", "assets", "snippets", "blocks", "sections", "groups", "layout", "templates"}

// Parse parses and validates all theme files. The tags are the ones available in
// addition to the standard Liquid ones and to the ones of this package (see [Tags]).
func Parse(files Files, tags ...*Tag) (*Theme, error) {
	p := &parser{
		files: files,
		theme: &Theme{
			Assets:    map[string]string{},
			templates: map[string]*Template{},
			groups:    map[string]*Template{},
			sections:  map[string]*component{},
			blocks:    map[string]*component{},
		},
		snippets: map[string]*snippet{},
		layouts:  map[string]*liquid.Template{},
	}

	var err error
	if p.tags, err = joinTags(p.builtinTags(), tags); err != nil {
		return nil, err
	}
	p.env = newEnvironment(p.tags)
	if p.theme.empty, err = p.liquid(""); err != nil {
		return nil, err
	}

	paths := slices.Sorted(maps.Keys(files))
	for _, path := range paths {
		if err := CheckFile(path, files[path]); err != nil {
			return nil, err
		}
	}
	if err := p.parseSettings(); err != nil {
		return nil, err
	}
	for _, dir := range parseOrder {
		for _, path := range paths {
			name, ok := strings.CutPrefix(path, dir+"/")
			if !ok {
				continue
			}
			if err := p.parseFile(dir, name, files[path]); err != nil {
				return nil, fmt.Errorf("%s: %w", path, err)
			}
		}
	}

	if err := p.finish(); err != nil {
		return nil, err
	}

	return p.theme, nil
}

func (p *parser) parseFile(dir string, fileName string, content string) error {
	name := strings.TrimSuffix(fileName, filepath.Ext(fileName))

	switch dir {
	case "config":
		if fileName != "settings.json" && fileName != "settings_schema.json" {
			return errors.New("unknown config file")
		}
	case "assets":
		p.theme.Assets["/assets/"+fileName] = content
	case "snippets":
		_, err := p.snippet(name)
		return err
	case "blocks", "sections":
		return p.parseComponent(dir, name, content)
	case "groups":
		return p.parseGroup(name, content)
	case "layout":
		return p.parseLayout(name, content)
	case "templates":
		return p.parseTemplate(name, content)
	}

	return nil
}

// finish does the checks that need all files.
func (p *parser) finish() error {
	if err := p.checkPresets(); err != nil {
		return err
	}
	if err := p.addBundles(); err != nil {
		return err
	}
	p.theme.index()

	return p.checkRoutes()
}

func (p *parser) checkRoutes() error {
	used := map[string]string{}
	for _, name := range slices.Sorted(maps.Keys(p.theme.templates)) {
		route := p.theme.templates[name].Route
		if other, ok := used[route]; ok && route != "" {
			return fmt.Errorf("templates/%s.json: the route %q is already used by templates/%s.json", name, route, other)
		}
		used[route] = name
	}
	return nil
}

// checkPresets validates the presets, that would otherwise fail only when they are used.
func (p *parser) checkPresets() error {
	for _, components := range []map[string]*component{p.theme.blocks, p.theme.sections} {
		for _, name := range slices.Sorted(maps.Keys(components)) {
			c := components[name]
			for _, preset := range c.schema.Presets {
				node := &Node{Type: name, Settings: preset.Settings, Blocks: preset.Blocks, Order: preset.Order}
				if err := p.compileNode(node, c, 0); err != nil {
					return fmt.Errorf("%s: invalid preset %q: %w", c.path, preset.Name, err)
				}
			}
		}
	}
	return nil
}

// addBundles adds the files with the css and js of all sections and blocks.
func (p *parser) addBundles() error {
	for _, bundle := range []struct{ name, content, tag string }{
		{"sections.css", p.styles.String(), `<link rel="stylesheet" href="%s">`},
		{"sections.js", p.scripts.String(), `<script defer src="%s"></script>`},
	} {
		if bundle.content == "" {
			continue
		}
		path := "/assets/" + bundle.name
		if _, ok := p.theme.Assets[path]; ok {
			return fmt.Errorf("assets/%s: the file name is reserved for the sections bundle", bundle.name)
		}
		p.theme.Assets[path] = bundle.content
		p.theme.head += fmt.Sprintf(bundle.tag, AssetURL(path, bundle.content))
	}
	return nil
}

// -------------------------------------------------------------------

// Files with the global settings.
const (
	settingsPath       = "config/settings.json"
	settingsSchemaPath = "config/settings_schema.json"
)

// parseSettings parses the optional files with the global settings.
func (p *parser) parseSettings() error {
	if content, ok := p.files[settingsSchemaPath]; ok {
		err := unmarshal(content, &p.theme.SettingsSchema)
		if err == nil {
			err = checkSettings(p.theme.SettingsSchema)
		}
		if err != nil {
			return fmt.Errorf("%s: %w", settingsSchemaPath, err)
		}
	}

	values := map[string]any{}
	if content, ok := p.files[settingsPath]; ok {
		if err := unmarshal(content, &values); err != nil {
			return fmt.Errorf("%s: %w", settingsPath, err)
		}
	}

	var err error
	if p.theme.settings, err = newSettingValues(p.theme.SettingsSchema, values); err != nil {
		return fmt.Errorf("%s: %w", settingsPath, err)
	}
	return nil
}

// snippet returns a snippet, that is parsed only the first time.
func (p *parser) snippet(name string) (*snippet, error) {
	if s := p.snippets[name]; s != nil {
		if s.template == nil {
			return nil, errors.New("recursive snippets aren't allowed")
		}
		return s, nil
	}

	path := "snippets/" + name + ".liquid"
	content, ok := p.files[path]
	if !ok {
		return nil, fmt.Errorf("missing snippet %q", name)
	}

	s := &snippet{name: name}
	p.snippets[name] = s

	inLayout := p.inLayout
	p.inLayout = false
	defer func() { p.inLayout = inLayout }()

	var err error
	if s.template, err = p.liquid(content); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return s, nil
}

func (p *parser) parseComponent(dir string, name string, content string) error {
	schemas, content := cutTag(content, schemaRegex)
	styles, content := cutTag(content, stylesheetRegex)
	scripts, content := cutTag(content, javascriptRegex)

	for _, style := range styles {
		p.styles.WriteString(style + "\n")
	}
	for _, script := range scripts {
		// isolated scope + a failing section doesn't stop the others
		p.scripts.WriteString("try{(function(){\n" + script + "\n})()}catch(e){console.error(e)}\n")
	}

	var err error
	c := &component{path: dir + "/" + name + ".liquid"}
	if c.schema, err = parseSchema(schemas); err != nil {
		return err
	}
	if c.template, err = p.liquid(content); err != nil {
		return err
	}
	c.standalone = &Node{Type: name, component: c}
	if c.standalone.values, err = newSettingValues(c.schema.Settings, nil); err != nil {
		return err
	}

	if c.isBlock() {
		p.theme.blocks[name] = c
	} else {
		p.theme.sections[name] = c
	}
	return nil
}

func (p *parser) parseGroup(name string, content string) error {
	group := &Template{FileName: name}
	if err := unmarshal(content, group); err != nil {
		return err
	}
	p.theme.groups[name] = group

	return p.compileNodes(group.Sections, group.Order, p.theme.sections, 0)
}

func (p *parser) parseLayout(name string, content string) error {
	p.inLayout = true
	defer func() { p.inLayout = false }()

	var err error
	p.layouts[name], err = p.liquid(content)

	return err
}

func (p *parser) parseTemplate(name string, content string) error {
	tpl := &Template{}
	if err := unmarshal(content, tpl); err != nil {
		return err
	}
	tpl.FileName = name
	p.theme.templates[name] = tpl

	if tpl.Layout == "" {
		tpl.Layout = "theme"
	}
	if tpl.layout = p.layouts[tpl.Layout]; tpl.layout == nil {
		return fmt.Errorf("missing layout/%s.liquid", tpl.Layout)
	}
	if err := tpl.checkRoute(); err != nil {
		return err
	}

	return p.compileNodes(tpl.Sections, tpl.Order, p.theme.sections, 0)
}

// -------------------------------------------------------------------

// compileNodes validates and prepares the sections of a template or the blocks of a node.
func (p *parser) compileNodes(nodes map[string]*Node, order []string, components map[string]*component, depth int) error {
	if depth > maxBlockDepth {
		return fmt.Errorf("the blocks can't be nested more than %d levels", maxBlockDepth)
	}

	seen := make(map[string]bool, len(order))
	for _, id := range order {
		if nodes[id] == nil || seen[id] {
			return fmt.Errorf("the order has a missing or duplicated item %q", id)
		}
		seen[id] = true
	}

	for _, id := range slices.Sorted(maps.Keys(nodes)) {
		if !nodeIdRegex.MatchString(id) || !seen[id] {
			return fmt.Errorf("the item %q has an invalid id or isn't in the order", id)
		}
		c := components[nodes[id].Type]
		if c == nil {
			return fmt.Errorf("%s: unknown type %q", id, nodes[id].Type)
		}
		if err := p.compileNode(nodes[id], c, depth); err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
	}

	return nil
}

func (p *parser) compileNode(node *Node, c *component, depth int) error {
	var err error
	node.component = c
	if node.values, err = newSettingValues(c.schema.Settings, node.Settings); err != nil {
		return err
	}

	for _, id := range node.Order {
		if block := node.Blocks[id]; block != nil && !slices.Contains(c.schema.Blocks, "*") && !slices.Contains(c.schema.Blocks, block.Type) {
			return fmt.Errorf("%s: the block %q isn't allowed here", id, block.Type)
		}
	}

	return p.compileNodes(node.Blocks, node.Order, p.theme.blocks, depth+1)
}

// liquid parses the Liquid code of a file.
func (p *parser) liquid(content string) (*liquid.Template, error) {
	if err := checkBlocks(content, p.tags); err != nil {
		return nil, err
	}
	return liquid.ParseWithEnv(normalizeBrackets(content), p.env, nil)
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
