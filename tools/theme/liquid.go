package theme

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// maxOutputSize is the limit of the HTML of a page.
const maxOutputSize = 8 << 20

// newEnvironment returns the tags and filters that are available in all files of a theme.
func newEnvironment(tags map[string]*Tag) *liquid.Environment {
	return liquid.BuildEnvironment(func(env *liquid.Environment) {
		env.DefaultResourceLimits.RenderLengthLimit = maxOutputSize
		env.RegisterFilter(filters{})
		for name, tag := range tags {
			_ = env.RegisterTag(name, tag.factory()) // fails only if the environment is frozen
		}
		// it shares the variables of both files and the library loads it while rendering
		_ = env.RegisterTag("include", func(string, string, liquid.TagParseContext) (liquid.Tag, error) {
			return nil, fmt.Errorf("the {%% include %%} tag isn't supported, use {%% render %%}")
		})
	})
}

// fileRender is the render of a single Liquid file. Its tags get it from their Go context.
type fileRender struct {
	renderer *renderer
	ctx      context.Context
	config   liquid.ContextConfig
}

type fileKey struct{}

// fileFrom returns the current file (nil if the tag isn't rendered by a theme).
func fileFrom(ctx liquid.RenderContext) *fileRender {
	file, _ := ctx.Context().Value(fileKey{}).(*fileRender)
	return file
}

// liquid returns the output of a file with the provided variables, in addition to the ones of the renderer.
func (r *renderer) liquid(tpl *liquid.Template, vars map[string]any) (string, error) {
	file := &fileRender{renderer: r, config: r.config}
	file.ctx = context.WithValue(r.ctx, fileKey{}, file)
	file.config.Environments = append([]map[string]any{vars}, r.scopes...) // the first ones have precedence

	var out strings.Builder
	if err := file.render(tpl, nil, &out); err != nil {
		return "", err
	}
	return out.String(), r.err
}

// render outputs the file, or one of its snippets, with some local variables.
//
// note: don't use the subcontexts of the library because they don't escape the output.
func (f *fileRender) render(tpl *liquid.Template, locals map[string]any, out *strings.Builder) error {
	config := f.config
	config.OuterScope = locals

	ctx := liquid.NewContext(config)
	ctx.GoCtx = f.ctx
	ctx.AutoEscape = true

	return tpl.Root.RenderToOutputBuffer(ctx, out)
}

// -------------------------------------------------------------------

var (
	rawRegex = regexp.MustCompile(`(?s)\{%-?\s*raw\s*-?%\}.*?\{%-?\s*endraw\s*-?%\}|` +
		`\{%-?\s*comment\s*-?%\}.*?\{%-?\s*endcomment\s*-?%\}`)
	outputRegex = regexp.MustCompile(`(?s)\{%.*?%\}|\{\{.*?\}\}`)
	tagRegex    = regexp.MustCompile(`\{%-?\s*(\w+)`)
)

// normalizeBrackets replaces a[b] with a.[b] in the Liquid code because the library ignores the first one.
func normalizeBrackets(content string) string {
	if !strings.Contains(content, "[") {
		return content
	}

	var result strings.Builder
	last := 0
	for _, raw := range append(rawRegex.FindAllStringIndex(content, -1), []int{len(content), len(content)}) {
		result.WriteString(outputRegex.ReplaceAllStringFunc(content[last:raw[0]], replaceBrackets))
		result.WriteString(content[raw[0]:raw[1]])
		last = raw[1]
	}
	return result.String()
}

func replaceBrackets(tag string) string {
	if !strings.Contains(tag, "[") {
		return tag
	}

	var result strings.Builder
	var quote, previous byte
	for i := range len(tag) {
		c := tag[i]
		switch {
		case quote != 0:
			if c == quote {
				quote = 0
			}
		case c == '"' || c == '\'':
			quote = c
		case c == '[' && (previous == ']' || previous == '_' || previous == '-' || previous >= '0' && previous <= '9' ||
			previous >= 'a' && previous <= 'z' || previous >= 'A' && previous <= 'Z'):
			result.WriteByte('.')
		}
		result.WriteByte(c)
		previous = c
	}
	return result.String()
}

// standardBlocks are the tags of the library with a body.
var standardBlocks = []string{"if", "unless", "case", "for", "tablerow", "capture", "comment", "raw", "doc", "ifchanged"}

// checkBlocks reports the tags with a body that aren't closed (they are silently accepted by the library).
func checkBlocks(content string, tags map[string]*Tag) error {
	isBlock := func(name string) bool {
		return slices.Contains(standardBlocks, name) || (tags[name] != nil && tags[name].HasBody)
	}
	open := []string{}

	for _, m := range tagRegex.FindAllStringSubmatch(content, -1) {
		tag, last := m[1], ""
		if len(open) > 0 {
			last = open[len(open)-1]
		}

		if (last == "raw" || last == "comment" || last == "doc") && tag != "end"+last {
			continue
		}
		if isBlock(tag) {
			open = append(open, tag)
		} else if name, ok := strings.CutPrefix(tag, "end"); ok && isBlock(name) {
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
