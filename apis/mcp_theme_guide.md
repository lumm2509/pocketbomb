# Theme format

A theme is a set of files. Everything is compiled on save to static HTML, CSS and JS (visits never run Liquid).

- `layout/theme.liquid`: page skeleton. It must output `{{ content_for_header }}` (inside of head), `{{ content_for_layout }}` and usually `{{ groups.header }}` and `{{ groups.footer }}`.
- `templates/<name>.json`: pages. `{"route"?, "source"?: {"collection", "filter"?, "expand"?}, "title", "description", "layout"?, "sections": {id: node}, "order": [ids]}`. Without a route the path is `/<name>` (`index` is the home page and `404` the missing pages one). With a source one page is generated for each public record and the route needs a unique field, e.g. `/products/{handle}`.
- `groups/<name>.json`: sections shared by all pages: `{"sections": {id: node}, "order": [ids]}`.
- `sections/<type>.liquid` and `blocks/<type>.liquid`: components, see below.
- `snippets/<name>.liquid`: partials, used with `{% render 'name', param: value %}`.
- `assets/<file>`: static css, js, svg, images and fonts, used with `{{ 'app.css' | asset_url }}`. `assets/sections.css` and `assets/sections.js` are generated.
- `config/settings_schema.json` (list of settings) and `config/settings.json` (`{id: value}`): global settings, available as `{{ settings.id }}`.

A node is `{"type", "name"?, "settings": {id: value}, "blocks": {id: node}, "order": [ids], "disabled"?}`. The `order` must have exactly the ids of the sections or blocks. The ids can have letters, numbers, `-` and `_`.

## Components

```liquid
<div class="promo">
  <h2>{{ section.settings.title }}</h2>
  {{ content_for_blocks }}
</div>

{% stylesheet %}
  .promo { padding: 2rem; color: var(--text); }
{% endstylesheet %}

{% javascript %}
  // optional, bundled once
{% endjavascript %}

{% schema %}
{
  "name": "Promo",
  "settings": [{ "type": "text", "id": "title", "label": "Title", "default": "Hello" }],
  "blocks": ["*"],
  "presets": [{ "name": "Promo", "category": "Banners" }]
}
{% endschema %}
```

- The blocks use `block.settings` instead of `section.settings`.
- Setting types: header, text, textarea, richtext, url, image, video, color, number, range (min, max, step), checkbox, select (options: [{value, label}]), alignment, collection, public_key and records.
- A `records` value is `{"collection", "filter"?, "sort"?: "-created", "limit"?, "expand"?}` and in Liquid it is the list of records.
- `"repeat": "<id of a records setting>"` renders the nested blocks once for each record, available in `block.items` (or `section.items`) as `record`, `url` and `content`.
- `visible_if: {"other_setting": value}` hides a setting in the visual editor.
- Without `presets` the component can't be added from the visual editor.
- In the text, url and image settings `{field}` is replaced with the value of the current record and `{record_url}` with the path of its page.

## Liquid

- Variables: `site.name`, `site.url`, `settings`, `page.path`, `page.title`, `page.description`, `template`, `record` (pages with a source), `record_url`, `preview`.
- Extra filters: `asset_url`, `file_url` (`{{ record | file_url: 'image', '480x0' }}`), `field`, `json`, `newline_to_br`.
- The output is escaped. There is no `{% else %}` inside of `{% for %}`: check the size with a separate `{% if %}`.

## Data

Only the records and fields that a guest can access with the API rules of the collection are available. Anything that depends on the visitor has to be loaded with JS from `/api/collections/<name>/records` with a public API key.

The pages can't use these first path segments: api, _, application, oauth2, assets, .well-known.
