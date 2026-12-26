package theme_test

import (
	"context"
	"strconv"
	"testing"

	"github.com/lumm2509/pocketbomb/tools/theme"
)

func BenchmarkParse(b *testing.B) {
	files := theme.DefaultFiles()
	b.ReportAllocs()
	for b.Loop() {
		if _, err := theme.Parse(files, appTags()...); err != nil {
			b.Fatal(err)
		}
	}
}

// A page with 12 cards (each one with 4 blocks), a list that uses a snippet and some static sections.
func BenchmarkRender(b *testing.B) {
	files := theme.DefaultFiles()
	files["templates/product.json"] = `{"route":"/products/{handle}","source":{"collection":"products"},"sections":{},"order":[]}`
	files["sections/cards.liquid"] = `{% for item in section.settings.records %}{% render 'record-card', item: item, options: section.settings %}{% endfor %}
{% schema %}{"name":"Cards","settings":[{"type":"records","id":"records"},{"type":"text","id":"title_field","default":"name"}]}{% endschema %}`
	files["templates/x.json"] = `{"title":"Home","order":["hero","text","list","cards"],"sections":{
		"hero":{"type":"hero","settings":{"title":"Welcome","text":"To the shop"}},
		"text":{"type":"section","order":["t"],"blocks":{"t":{"type":"text","settings":{"text":"<p>Some <strong>rich</strong> text</p>"}}}},
		"cards":{"type":"cards","settings":{"records":{"collection":"products","sort":"name"}}},
		"list":{"type":"section","order":["list"],"blocks":{"list":{"type":"records","settings":{"records":{"collection":"products"}},"order":["image","name","group"],"blocks":{
			"image":{"type":"image","settings":{"image":"{image}","url":"{record_url}"}},
			"name":{"type":"heading","settings":{"text":"{name}","url":"{record_url}"}},
			"group":{"type":"group","order":["price"],"blocks":{"price":{"type":"price","settings":{"value":"{price}"}}}}
		}}}}
	}}`

	parsed, err := theme.Parse(files, appTags()...)
	if err != nil {
		b.Fatal(err)
	}
	records := make([]map[string]any, 12)
	for i := range records {
		id := strconv.Itoa(i)
		records[i] = map[string]any{"id": id, "collectionId": "c1", "collectionName": "products", "handle": "product-" + id, "name": "Product " + id, "price": 10 + i, "image": "a.png"}
	}

	b.ReportAllocs()
	for b.Loop() {
		page := &theme.Page{
			Path: "/x", Site: map[string]any{"name": "Acme"}, Query: map[string]string{},
			Records: func(theme.Query) ([]map[string]any, error) { return records, nil },
		}
		if _, err := parsed.Render(context.Background(), parsed.Template("x"), page); err != nil {
			b.Fatal(err)
		}
	}
}
