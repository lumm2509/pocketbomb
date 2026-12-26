package theme

import (
	"html"
	"net/url"
	"strconv"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

// PageURL returns the url of the page with another query parameter (an empty value removes it).
func (p *Page) PageURL(name string, value string) string {
	values := url.Values{}
	for k, v := range p.Query {
		if k != FormPostedParam {
			values.Set(k, v)
		}
	}
	values.Del(name)
	if value != "" {
		values.Set(name, value)
	}
	return (&url.URL{Path: p.Path, RawQuery: values.Encode()}).String()
}

// QueryNumber returns the number of a query parameter between 1 and limit (the fallback if it isn't a positive number).
func (p *Page) QueryNumber(name string, fallback int, limit int) int {
	return boundedInt(p.Query[name], fallback, limit)
}

// Pagination is the state of a list with many pages.
type Pagination struct {
	Param  string // query parameter with the number of the page
	Number int    // of the current page
	Size   int    // max records of a page
	Total  int    // records of all pages
}

// Liquid returns the value used by the "default_pagination" filter, with the same fields of the Shopify one.
func (p Pagination) Liquid(page *Page) map[string]any {
	pages := (p.Total + p.Size - 1) / p.Size

	link := func(title string, number int) map[string]any {
		value := ""
		if number > 1 {
			value = strconv.Itoa(number)
		}
		return map[string]any{"title": title, "url": page.PageURL(p.Param, value), "is_link": number != p.Number}
	}

	result := map[string]any{
		"total": p.Total, "pages": pages, "page_size": p.Size, "current_page": p.Number,
		"current_offset": (p.Number - 1) * p.Size, "page_param": p.Param,
	}

	// the first, the last and the ones around the current page
	parts := []any{}
	last := 0
	for _, number := range nearPages(p.Number, pages) {
		if number > last+1 {
			parts = append(parts, map[string]any{"title": "…", "url": "", "is_link": false})
		}
		parts = append(parts, link(strconv.Itoa(number), number))
		last = number
	}
	result["parts"] = parts

	if p.Number > 1 && pages > 0 {
		result["previous"] = link("Previous", min(p.Number-1, pages))
	}
	if p.Number < pages {
		result["next"] = link("Next", p.Number+1)
	}

	return result
}

func nearPages(current int, pages int) []int {
	const around = 2

	result := []int{}
	if pages > 0 {
		result = append(result, 1)
	}
	for number := max(2, current-around); number <= min(pages-1, current+around); number++ {
		result = append(result, number)
	}
	if pages > 1 {
		result = append(result, pages)
	}
	return result
}

// DefaultPagination returns the links of the pages: {{ paginate | default_pagination }}
func (filters) DefaultPagination(value any) liquid.SafeHTML {
	data, _ := value.(map[string]any)
	if pages, _ := data["pages"].(int); pages < 2 {
		return ""
	}

	var result strings.Builder
	write := func(value any, rel string, label string) {
		part, _ := value.(map[string]any)
		if part == nil {
			return
		}
		title := html.EscapeString(scalarString(part["title"]))
		if label != "" {
			label = ` aria-label="` + label + `"`
		}
		if isLink, _ := part["is_link"].(bool); isLink {
			result.WriteString(`<a href="` + html.EscapeString(scalarString(part["url"])) + `"` + rel + label + `>` + title + `</a>`)
		} else if part["url"] == "" {
			result.WriteString(`<span>` + title + `</span>`)
		} else {
			result.WriteString(`<span aria-current="page">` + title + `</span>`)
		}
	}

	result.WriteString(`<nav class="pagination" aria-label="Pages">`)
	previous, _ := data["previous"].(map[string]any)
	if previous != nil {
		write(map[string]any{"title": "←", "url": previous["url"], "is_link": true}, ` rel="prev"`, "Previous page")
	}
	parts, _ := data["parts"].([]any)
	for _, part := range parts {
		write(part, "", "")
	}
	next, _ := data["next"].(map[string]any)
	if next != nil {
		write(map[string]any{"title": "→", "url": next["url"], "is_link": true}, ` rel="next"`, "Next page")
	}
	result.WriteString(`</nav>`)

	return liquid.SafeHTML(result.String())
}
