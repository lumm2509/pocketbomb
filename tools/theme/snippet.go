package theme

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// snippet is a parsed snippets/*.liquid file.
type snippet struct {
	name     string
	template *liquid.Template // nil while it is being parsed
}

// renderSource is the optional record or list of the {% render 'name' with source as variable, option: value %} tag.
var (
	renderNameRegex   = regexp.MustCompile(`^\s*(?:'([^']*)'|"([^"]*)")`)
	renderSourceRegex = regexp.MustCompile(`^\s*(with|for)\s+([^,\s]+)(?:\s+as\s+(\w+))?\s*(?:,|$)`)
)

// newRenderTag returns the {% render %} tag, that replaces the one of the library: the snippets are parsed only once
// with the theme and shared by all files (instead of during the first visit), and their output is escaped.
func newRenderTag(find func(name string) (*snippet, error)) *Tag {
	return &Tag{
		Name:        "render",
		Description: "Outputs a snippets/*.liquid file. It only has its own variables and the global ones.",
		Argument:    "snippet name",
		AnyOption:   true,
		compile: func(tag string, source string, pc liquid.TagParseContext) (liquid.Tag, error) {
			node, err := parseRender(source, pc, find)
			if err != nil {
				return nil, tagError(tag, err)
			}
			node.TagBase = liquid.NewTagBase(tag, source, pc)
			return node, nil
		},
	}
}

type renderNode struct {
	liquid.TagBase

	snippet *snippet
	options []option

	// variable is set to the source or, if isList is true, to each one of its items
	variable string
	source   expression
	isList   bool
}

func parseRender(markup string, pc liquid.TagParseContext, find func(name string) (*snippet, error)) (*renderNode, error) {
	m := renderNameRegex.FindStringSubmatch(markup)
	if m == nil {
		return nil, errors.New("the first value must be the quoted name of a snippet")
	}
	rest := markup[len(m[0]):]

	node := &renderNode{}
	var err error
	if node.snippet, err = find(strings.TrimPrefix(m[1]+m[2], "snippets/")); err != nil {
		return nil, err
	}

	if m := renderSourceRegex.FindStringSubmatch(rest); m != nil {
		rest = rest[len(m[0]):]
		node.isList = m[1] == "for"
		if node.source, err = parseExpression(pc, m[2]); err != nil {
			return nil, err
		}
		if node.variable = m[3]; node.variable == "" {
			node.variable = strings.ReplaceAll(node.snippet.name, "-", "_")
		}
	}

	parsed, err := parseMarkup(pc, rest)
	if err != nil {
		return nil, err
	}
	if !parsed.argument.isEmpty() {
		return nil, fmt.Errorf("invalid option %q", parsed.argument.source)
	}
	node.options = parsed.options

	return node, nil
}

// RenderToOutputBuffer implements the [liquid.Node] interface.
func (n *renderNode) RenderToOutputBuffer(ctx liquid.RenderContext, out *strings.Builder) error {
	file := fileFrom(ctx)
	if file == nil {
		return tagError(n.TagName(), errors.New("isn't available here"))
	}

	if !n.isList {
		return n.render(ctx, file, ctx.Evaluate(n.source.compiled), out)
	}
	for _, item := range liquid.SliceCollection(ctx.Evaluate(n.source.compiled), nil, nil) {
		if err := n.render(ctx, file, item, out); err != nil {
			return err
		}
	}
	return nil
}

func (n *renderNode) render(ctx liquid.RenderContext, file *fileRender, source any, out *strings.Builder) error {
	locals := make(map[string]any, len(n.options)+1)
	if n.variable != "" {
		locals[n.variable] = source
	}
	for _, o := range n.options {
		locals[o.name] = ctx.Evaluate(o.value.compiled)
	}

	if err := file.render(n.snippet.template, locals, out); err != nil {
		return fmt.Errorf("snippets/%s.liquid: %w", n.snippet.name, err)
	}
	return nil
}
