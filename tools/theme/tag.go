package theme

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// OptionAs is the option with the name of the variable of the result (by default the name of the tag).
const OptionAs = "as"

// Tag defines a custom Liquid tag: {% name argument, option: value %}, or
// {% name argument, option: value %}...{% endname %} if it has a body.
//
// The JSON of the tags is used by the code editor.
type Tag struct {
	Name        string `json:"name"`
	Description string `json:"description"`

	// Argument describes the first value, that is required (empty if the tag doesn't have it).
	Argument string `json:"argument,omitempty"`

	Options []TagOption `json:"options,omitempty"`

	// Placeholders is the name of an option whose text could have "{:name}" placeholders. Their
	// values are the other options of the tag, see [TagCall.Params] and [TagCall.Fill].
	Placeholders string `json:"placeholders,omitempty"`

	// AnyOption allows also the options that aren't in the list, see [TagCall.Params].
	AnyOption bool `json:"anyOption,omitempty"`

	HasBody bool `json:"hasBody,omitempty"`

	// Check optionally validates the values that don't depend on the page. It is called when the theme is parsed.
	Check func(markup *Markup) error `json:"-"`

	// Render is called each time that the tag is rendered. An error stops the render of the page.
	Render func(call *TagCall) error `json:"-"`

	// compile replaces all of the above for the tags with their own syntax.
	compile liquid.TagFactory
}

// TagOption is an option of a [Tag].
type TagOption struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Required    bool   `json:"required,omitempty"`
}

var (
	tagNameRegex     = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	placeholderRegex = regexp.MustCompile(`\{:(\w+)\}`)
)

// CheckTag validates the definition of a tag.
func CheckTag(tag *Tag) error {
	if tag == nil || !tagNameRegex.MatchString(tag.Name) || strings.HasPrefix(tag.Name, "end") {
		return errors.New("invalid tag name")
	}
	if _, ok := liquid.StandardTags[tag.Name]; ok && tag.compile == nil {
		return fmt.Errorf("the tag %q can't replace the standard one", tag.Name)
	}
	if tag.Render == nil && tag.compile == nil {
		return fmt.Errorf("the tag %q doesn't have a render function", tag.Name)
	}
	if tag.Placeholders != "" && tag.option(tag.Placeholders) == nil {
		return fmt.Errorf("the tag %q doesn't have the option %q", tag.Name, tag.Placeholders)
	}
	return nil
}

func (t *Tag) option(name string) *TagOption {
	if i := slices.IndexFunc(t.Options, func(o TagOption) bool { return o.Name == name }); i >= 0 {
		return &t.Options[i]
	}
	return nil
}

func (t *Tag) optionNames() string {
	names := make([]string, len(t.Options))
	for i, o := range t.Options {
		names[i] = o.Name
	}
	return strings.Join(names, ", ")
}

// factory returns the function that parses the tag.
func (t *Tag) factory() liquid.TagFactory {
	if t.compile != nil {
		return t.compile
	}
	return func(name string, source string, pc liquid.TagParseContext) (liquid.Tag, error) {
		node, err := t.parse(source, pc)
		if err != nil {
			return nil, tagError(name, err)
		}
		return node, nil
	}
}

func tagError(name string, err error) error {
	return fmt.Errorf("{%% %s %%}: %w", name, err)
}

func (t *Tag) parse(source string, pc liquid.TagParseContext) (*tagNode, error) {
	markup, err := parseMarkup(pc, source)
	if err != nil {
		return nil, err
	}

	if markup.argument.isEmpty() != (t.Argument == "") {
		if t.Argument == "" {
			return nil, fmt.Errorf("invalid option %q", markup.argument.source)
		}
		return nil, fmt.Errorf("the first value must be a %s", t.Argument)
	}

	node := &tagNode{tag: t, markup: markup, variable: t.Name}
	for _, o := range t.Options {
		if o.Required && !markup.Has(o.Name) {
			return nil, fmt.Errorf("the %q option is required", o.Name)
		}
	}
	if t.option(OptionAs) != nil && markup.Has(OptionAs) {
		name, ok := markup.Option(OptionAs)
		if !ok || !identifierRegex.MatchString(name) {
			return nil, fmt.Errorf("the %q option must be a quoted variable name", OptionAs)
		}
		node.variable = name
	}
	if err := t.checkOptions(markup); err != nil {
		return nil, err
	}
	if t.Check != nil {
		if err := t.Check(markup); err != nil {
			return nil, err
		}
	}

	if node.Tag, err = parseBody(t, source, pc); err != nil {
		return nil, err
	}

	return node, nil
}

// checkOptions reports the unknown options and the placeholders without a value.
func (t *Tag) checkOptions(markup *Markup) error {
	params := []string{}
	for _, o := range markup.options {
		if t.option(o.name) == nil {
			params = append(params, o.name)
		}
	}
	if t.AnyOption {
		return nil
	}

	text := ""
	if t.Placeholders != "" && markup.Has(t.Placeholders) {
		var isLiteral bool
		if text, isLiteral = markup.Option(t.Placeholders); !isLiteral {
			return nil // it depends on the page
		}
	}
	used := []string{}
	for _, m := range placeholderRegex.FindAllStringSubmatch(text, -1) {
		used = append(used, m[1])
	}

	for _, name := range params {
		if slices.Contains(used, name) {
			continue
		}
		if t.Placeholders == "" {
			return fmt.Errorf("unknown option %q, must be one of %s", name, t.optionNames())
		}
		return fmt.Errorf("unknown option %q, must be one of %s or a {:%s} parameter of the %s", name, t.optionNames(), name, t.Placeholders)
	}
	for _, name := range used {
		if !slices.Contains(params, name) {
			return fmt.Errorf("missing the value of the {:%s} parameter of the %s", name, t.Placeholders)
		}
	}

	return nil
}

// -------------------------------------------------------------------

// tagNode is a parsed tag of a file. It is shared by all renders.
type tagNode struct {
	liquid.Tag // the body, or an empty tag

	tag      *Tag
	markup   *Markup
	variable string
}

// RenderToOutputBuffer implements the [liquid.Node] interface.
func (n *tagNode) RenderToOutputBuffer(ctx liquid.RenderContext, out *strings.Builder) error {
	file := fileFrom(ctx)
	if file == nil {
		return tagError(n.tag.Name, errors.New("isn't available here"))
	}

	if n.tag.HasBody {
		// the variable is available only in the body
		previous := ctx.FindVariable(n.variable, false)
		defer ctx.Set(n.variable, previous)
	}

	err := n.tag.Render(&TagCall{node: n, file: file, ctx: ctx, out: out})
	if err != nil {
		err = tagError(n.tag.Name, err)
		file.renderer.fail(err)
	}
	return err
}

// TagCall is a single render of a [Tag].
type TagCall struct {
	node *tagNode
	file *fileRender
	ctx  liquid.RenderContext
	out  *strings.Builder
}

// Context returns the context of [Theme.Render].
func (c *TagCall) Context() context.Context { return c.file.renderer.ctx }

// Page returns the rendered page.
func (c *TagCall) Page() *Page { return c.file.renderer.page }

// Argument returns the first value.
func (c *TagCall) Argument() any { return c.ctx.Evaluate(c.node.markup.argument.compiled) }

// Has reports whether the tag has the option.
func (c *TagCall) Has(option string) bool { return c.node.markup.Has(option) }

// Option returns the value of an option (nil if the tag doesn't have it).
func (c *TagCall) Option(name string) any {
	if o := c.node.markup.find(name); o != nil {
		return c.ctx.Evaluate(o.value.compiled)
	}
	return nil
}

// Text returns the value of an option as text.
func (c *TagCall) Text(option string) string { return scalarString(c.Option(option)) }

// Number returns the value of an option between 1 and limit (the fallback if it isn't a positive number).
func (c *TagCall) Number(option string, fallback int, limit int) int {
	return boundedInt(c.Option(option), fallback, limit)
}

// Params returns the scalar values of the options that aren't in the
// definition of the tag, see [Tag.Placeholders] and [Tag.AnyOption].
func (c *TagCall) Params() map[string]any {
	result := map[string]any{}
	for _, o := range c.node.markup.options {
		if c.node.tag.option(o.name) == nil {
			result[o.name] = Scalar(c.ctx.Evaluate(o.value.compiled))
		}
	}
	return result
}

// Fill returns the text of an option with its placeholders replaced by the text of their values (see [Text]).
func (c *TagCall) Fill(option string) string {
	return placeholderRegex.ReplaceAllStringFunc(Text(c.Option(option)), func(match string) string {
		name := match[2 : len(match)-1]
		if c.node.tag.option(name) != nil || !c.Has(name) {
			return match
		}
		return Text(c.Option(name))
	})
}

// Records returns the Liquid value of some records, with the path of their page as "record_url".
func (c *TagCall) Records(records []map[string]any) []any {
	return c.file.renderer.theme.withURLs(records)
}

// SetResult sets the variable of the tag. If the tag has a body, it's available only there.
func (c *TagCall) SetResult(value any) { c.ctx.Set(c.node.variable, value) }

// WriteHTML outputs a HTML that must be safe.
func (c *TagCall) WriteHTML(value string) { c.out.WriteString(value) }

// RenderBody outputs the content of the tag.
func (c *TagCall) RenderBody() error { return renderBody(c.node.Tag, c.ctx, c.out) }

// -------------------------------------------------------------------

// The library doesn't export its block tags. The body of our tags is the standard {% ifchanged %}
// one, that is a plain block: it ends with the "end" tag of the name with which it was created.
const blockTag = "ifchanged"

func parseBody(t *Tag, source string, pc liquid.TagParseContext) (liquid.Tag, error) {
	if !t.HasBody {
		return liquid.NewTagBase(t.Name, source, pc), nil
	}
	return liquid.StandardTags[blockTag](t.Name, source, pc)
}

func renderBody(body liquid.Tag, ctx liquid.RenderContext, out *strings.Builder) error {
	// it only outputs the content that is different from the one of the register
	previous := ctx.RegisterGet(blockTag)
	defer ctx.RegisterSet(blockTag, previous)
	ctx.RegisterSet(blockTag, nil)

	return body.RenderToOutputBuffer(ctx, out)
}

// joinTags returns all tags by their name. The names must be unique.
func joinTags(groups ...[]*Tag) (map[string]*Tag, error) {
	result := map[string]*Tag{}
	for _, tag := range slices.Concat(groups...) {
		if err := CheckTag(tag); err != nil {
			return nil, err
		}
		if result[tag.Name] != nil {
			return nil, fmt.Errorf("the tag %q is already registered", tag.Name)
		}
		result[tag.Name] = tag
	}
	return result, nil
}

// sortTags returns the tags by their name.
func sortTags(tags map[string]*Tag) []*Tag {
	return slices.SortedFunc(maps.Values(tags), func(a, b *Tag) int { return strings.Compare(a.Name, b.Name) })
}
