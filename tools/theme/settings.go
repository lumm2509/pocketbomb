package theme

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

var (
	settingIdRegex = regexp.MustCompile(`^[a-zA-Z_]\w{0,63}$`)
	publicKeyRegex = regexp.MustCompile(`^pb_pk_\w+$`)
	colorRegex     = regexp.MustCompile(`^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,30}|(?:rgb|rgba|hsl|hsla)\([0-9.,%/ ]{1,60}\))$`)
)

func checkSettings(settings []Setting) error {
	ids := map[string]bool{}

	for _, s := range settings {
		if !slices.Contains(SettingTypes, s.Type) {
			return fmt.Errorf("unknown setting type %q", s.Type)
		}
		if s.Type == "header" {
			continue
		}
		if !settingIdRegex.MatchString(s.Id) || ids[s.Id] {
			return fmt.Errorf("invalid or duplicated setting id %q", s.Id)
		}
		ids[s.Id] = true

		if s.Default != nil {
			if err := checkValue(s, s.Default); err != nil {
				return err
			}
		}
	}

	return nil
}

func (t *Theme) checkValues(settings []Setting, values map[string]any) error {
	for _, s := range settings {
		if value := values[s.Id]; s.Type != "header" && value != nil {
			if err := checkValue(s, value); err != nil {
				return err
			}
		}
	}
	return nil // the values of removed settings are ignored
}

func checkValue(s Setting, value any) error {
	ok := true

	switch s.Type {
	case "number", "range":
		var number float64
		if number, ok = value.(float64); ok {
			ok = (s.Min == nil || number >= *s.Min) && (s.Max == nil || number <= *s.Max)
		}
	case "checkbox":
		_, ok = value.(bool)
	case "records":
		q, err := parseQuery(value)
		if err != nil {
			return fmt.Errorf("%s: %w", s.Id, err)
		}
		ok = q.Limit >= 0 && q.Limit <= 1000
	default:
		var str string
		if str, ok = value.(string); ok && str != "" {
			switch s.Type {
			case "color":
				ok = colorRegex.MatchString(str)
			case "alignment":
				ok = str == "left" || str == "center" || str == "right"
			case "public_key":
				// the private keys must never be published
				ok = publicKeyRegex.MatchString(str)
			case "collection":
				ok = nodeIdRegex.MatchString(str)
			case "select":
				ok = slices.ContainsFunc(s.Options, func(o Option) bool { return o.Value == str })
			}
		}
	}

	if !ok {
		return fmt.Errorf("%s: invalid %s value", s.Id, s.Type)
	}
	return nil
}

func parseQuery(value any) (Query, error) {
	q := Query{}
	raw, err := json.Marshal(value)
	if err != nil {
		return q, err
	}
	if err := unmarshal(string(raw), &q); err != nil {
		return q, err
	}
	if q.Limit == 0 {
		q.Limit = 12
	}
	return q, nil
}

// settings returns the final Liquid values: with defaults, filled with
// the record values and safe to be used even if they come from a non-developer.
func (r *renderer) settings(schema []Setting, values map[string]any) (map[string]any, error) {
	result := make(map[string]any, len(schema))

	for _, s := range schema {
		if s.Type == "header" {
			continue
		}

		value := values[s.Id]
		if value == nil {
			value = s.Default
		}

		str, _ := value.(string)

		switch s.Type {
		case "text", "textarea":
			result[s.Id] = r.fill(str, false)
		case "richtext":
			result[s.Id] = liquid.SafeHTML(SanitizeHTML(r.fill(str, true)))
		case "url":
			result[s.Id] = safeURL(r.fill(str, false))
		case "image", "video":
			result[s.Id] = safeURL(r.imageURL(str))
		case "records":
			records := []any{}
			if value != nil {
				q, err := parseQuery(value)
				if err != nil {
					return nil, fmt.Errorf("%s: %w", s.Id, err)
				}
				if q.Collection != "" {
					if r.page.Records == nil {
						return nil, errors.New("the records aren't available")
					}
					items, err := r.page.Records(q)
					if err != nil {
						return nil, fmt.Errorf("%s: %w", s.Id, err)
					}
					for _, item := range items {
						records = append(records, item)
					}
				}
			}
			result[s.Id] = records
		default:
			result[s.Id] = integers(value)
		}
	}

	return result, nil
}

// imageURL resolves a "{field}" placeholder to the url of the record file.
func (r *renderer) imageURL(value string) string {
	if m := paramRegex.FindString(value); m != "" && m == value {
		if _, ok := lookup(r.page.Record, m[1:len(m)-1]); !ok {
			return "" // a missing image instead of a broken one
		}
		if fileURL := (filters{}).FileUrl(r.page.Record, m[1:len(m)-1], nil); fileURL != "" {
			if name, _ := lookup(r.page.Record, m[1:len(m)-1]); !strings.Contains(scalarString(name), "://") {
				return fileURL
			}
		}
	}
	return r.fill(value, false)
}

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
