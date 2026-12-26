package theme

import (
	"strings"
	"testing"
)

func TestNormalizeBrackets(t *testing.T) {
	for content, expected := range map[string]string{
		"{{ a[b].c['d'][0] }} a[b]":                     "{{ a.[b].c.['d'].[0] }} a[b]",
		"{% if a[b[c]] == 'x[y]' %}":                    "{% if a.[b.[c]] == 'x[y]' %}",
		"{% raw %}{{ a[b] }}{% endraw %}{{ a[b] }}":     "{% raw %}{{ a[b] }}{% endraw %}{{ a.[b] }}",
		"{% comment %}{{ a[b] }}{% endcomment %}[{{a}}": "{% comment %}{{ a[b] }}{% endcomment %}[{{a}}",
	} {
		if result := normalizeBrackets(content); result != expected {
			t.Errorf("[%s] Expected\n%s\ngot\n%s", content, expected, result)
		}
	}
}

func TestSplitMarkup(t *testing.T) {
	for source, expected := range map[string]string{
		"":                               "",
		" 'a, b' , c: \"d'e, f\",, g: 1": `'a, b'|c: "d'e, f"|g: 1`,
	} {
		parts, err := splitMarkup(source)
		if result := strings.Join(parts, "|"); err != nil || result != expected {
			t.Errorf("[%s] Expected %s, got %s (%v)", source, expected, result, err)
		}
	}
	if _, err := splitMarkup("'a"); err == nil {
		t.Error("Expected a quote error")
	}
}
