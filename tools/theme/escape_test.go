package theme_test

import (
	"testing"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

// The library doesn't escape the output of its own {% render %} tag.
func TestSnippetsAreEscaped(t *testing.T) {
	out := render(t, theme.Files{
		"snippets/a.liquid": "[{{ x }}{% render 'b', y: x %}]",
		"snippets/b.liquid": "<{{ y }}>",
		"sections/s.liquid": `{% if true %}{% render 'a', x: section.settings.t %}{% endif %}{% schema %}{"name":"S","settings":[{"type":"text","id":"t"}]}{% endschema %}`,
		"templates/x.json":  `{"sections":{"a":{"type":"s","settings":{"t":"<script>1</script>"}}},"order":["a"]}`,
	}, "x", &theme.Page{})
	assertContains(t, out, "[&lt;script&gt;1&lt;/script&gt;<&lt;script&gt;1&lt;/script&gt;>]")
}
