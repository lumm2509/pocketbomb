package theme

import (
	"bytes"
	"net/url"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// safeURL drops the urls that could execute code (e.g. "javascript:").
func safeURL(value string) string {
	value = strings.TrimSpace(value)

	u, err := url.Parse(value)
	if err != nil {
		return ""
	}
	switch strings.ToLower(u.Scheme) {
	case "", "http", "https", "mailto", "tel":
		return value
	}
	return ""
}

var richTextTags = map[atom.Atom][]string{
	atom.P: nil, atom.Br: nil, atom.Strong: nil, atom.B: nil, atom.Em: nil, atom.I: nil, atom.U: nil, atom.S: nil,
	atom.Ul: nil, atom.Ol: nil, atom.Li: nil, atom.Blockquote: nil, atom.Code: nil, atom.Pre: nil, atom.Hr: nil,
	atom.H1: nil, atom.H2: nil, atom.H3: nil, atom.H4: nil, atom.H5: nil, atom.H6: nil, atom.Span: nil,
	atom.A: {"href", "title"}, atom.Img: {"src", "alt", "title"},
}

// SanitizeHTML keeps only the basic text formatting tags and attributes.
func SanitizeHTML(value string) string {
	if value == "" {
		return ""
	}

	nodes, err := html.ParseFragment(strings.NewReader(value), &html.Node{Type: html.ElementNode, Data: "div", DataAtom: atom.Div})
	if err != nil {
		return ""
	}

	var out bytes.Buffer
	var write func(n *html.Node)
	write = func(n *html.Node) {
		switch n.Type {
		case html.TextNode:
			out.WriteString(html.EscapeString(n.Data))
			return
		case html.ElementNode:
		default:
			return
		}

		if n.Namespace != "" {
			return
		}
		switch n.DataAtom {
		case atom.Script, atom.Style, atom.Iframe, atom.Object, atom.Template, atom.Noscript, atom.Textarea, atom.Title:
			return // with their content
		}

		attrs, allowed := richTextTags[n.DataAtom]
		if allowed {
			out.WriteString("<" + n.Data)
			for _, attr := range n.Attr {
				if attr.Namespace != "" || !slices.Contains(attrs, attr.Key) {
					continue
				}
				if attr.Key == "href" || attr.Key == "src" {
					attr.Val = safeURL(attr.Val)
				}
				out.WriteString(" " + attr.Key + `="` + html.EscapeString(attr.Val) + `"`)
			}
			out.WriteString(">")
		}
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			write(child)
		}
		if allowed && n.DataAtom != atom.Br && n.DataAtom != atom.Hr && n.DataAtom != atom.Img {
			out.WriteString("</" + n.Data + ">")
		}
	}
	for _, n := range nodes {
		write(n)
	}

	return out.String()
}
