# Theme format

A theme is a set of files. The pages are rendered with Liquid on every visit, with the current records. The files are validated on save.

- `layout/theme.liquid`: page skeleton. It must output `{{ content_for_header }}` (inside of head), `{{ content_for_layout }}` and usually `{{ groups.header }}` and `{{ groups.footer }}`.
- `templates/<name>.json`: pages. `{"route"?, "source"?: {"collection", "filter"?, "expand"?}, "title", "description", "layout"?, "sections": {id: node}, "order": [ids]}`. Without a route the path is `/<name>` (`index` is the home page and `404` the missing pages one). With a source there is a page for each public record, found by the value of the route, that needs a unique (and preferably indexed) field, e.g. `/products/{handle}`.
- `groups/<name>.json`: sections shared by all pages: `{"sections": {id: node}, "order": [ids]}`.
- `sections/<type>.liquid` and `blocks/<type>.liquid`: components, see below.
- `snippets/<name>.liquid`: partials, used with `{% render 'name', param: value %}`. The name must be a quoted text, and there is no `{% include %}`.
- In the layouts `{% section 'name' %}` renders a section file with its default settings and `{% sections 'name' %}` a group.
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

- Variables: `site.name`, `site.url`, `settings`, `page.path`, `page.title`, `page.description`, `template`, `record` (pages with a source), `record_url`, `preview`, `user` (the signed in visitor, nil for the guests), `routes.login_url`, `routes.register_url`, `request.path`, `request.host`, `request.query` (e.g. `request.query.q`), `request.design_mode`, `collections`.
- All records of a list have `record_url`, the path of their page (empty if they don't have one).
- Extra filters: `asset_url`, `file_url` (`{{ record | file_url: 'image', '480x0' }}`), `field`, `json`, `newline_to_br`, `default_pagination`.
- The output is escaped. There is no `{% else %}` inside of `{% for %}`: check the size with a separate `{% if %}`.

## Forms

```liquid
{% form 'create', collection: 'messages', class: 'form' %}
  <input name="email" value="{{ form.values.email }}">
  {% if form.errors.email %}<p>{{ form.errors.email }}</p>{% endif %}
  <button>Send</button>
  {% if form.success %}<p>Thanks!</p>{% endif %}
{% endform %}
```

- Types: `create` (needs `collection`), `update` and `delete` (need `record`, a record or its id, with its `collection` if it is an id), `logout` and `chat` (needs `profile`, the name of a LLM profile; it sends the input `message` and `form.messages` has the `role` and `content` of the conversation).
- Options: `id` (unique in the page, by default the type, collection and record), `collection`, `record`, `return_to` (path after a success, `{id}` is the id of the record), `class` and `attributes`.
- The names of the inputs are the fields of the record, also for the files. The API rules, validations and hooks are the ones of the API, with the current visitor.
- `form` has `id`, `success`, `message`, `errors` and `values`. It works without JS.

## Data

The pages are rendered as the current visitor: only the records and fields that it can access with the API rules of the collection are available (e.g. `owner = @request.auth.id`). The protected files work with the regular `file_url`. A page can have up to 50 different lists of records and 5 seconds to render.

```liquid
{% for product in collections.products %}{{ product.name }}{% endfor %}   (the first 50)

{% query 'products', filter: 'price <= {:max} && active = true', max: request.query.max, sort: '-created', limit: 8, as: 'cheap' %}
{% for product in cheap.items %}{{ product.name }}{% endfor %}

{% paginate 'products', by: 12, sort: 'name' %}
  {% for product in paginate.items %}{{ product.name }}{% endfor %}
  {{ paginate | default_pagination }}
{% endpaginate %}

{% search 'products', query: request.query.q, limit: 24 %}
{% for product in search.items %}{{ product.name }}{% endfor %}

{% similar record, limit: 4 %}
{% for product in similar.items %}{{ product.name }}{% endfor %}
```

- `{% record 'products', id: request.query.id, as: 'product' %}` or with `filter`: a single record, nil if it doesn't exist or the visitor can't see it. `as` is required.
- `{% auth %}...{% else %}...{% endauth %}`: signed in visitors and guests.
- `{% llm 'profile', prompt: 'Summarize: {:text}', text: record.description, cache: 86400 %}{{ llm.text | newline_to_br }}`: generated text. The parameters can be also records and lists (sent as JSON). `llm.error` is true if it isn't available (rule or quota of the profile, or a failure of the provider), so the page must work without it. The text is shared by all visits with the same prompt during `cache` seconds (a day by default, max 30 days, 0 to generate it on every visit). Each new text is a paid request and the page waits for it: max 3 per page, and avoid prompts with free text of the visitor. It isn't generated in the editor.
- `{% event 'product_viewed', product: record.id %}`: tracks an analytics event with any properties each time that the page or its section is rendered.
- `query`, `search` and `similar` don't have an end tag. The result is in a variable with the name of the tag, or in the one of `as`.
- Options: `filter`, `sort`, `expand`, `limit` (max 100). `paginate` has `by` instead of `limit`, and `param` (the query parameter, by default `page`).
- The values of the visitor must be sent as `{:name}` parameters of the filter, never concatenated.
- `paginate` has `items`, `total`, `pages`, `current_page`, `previous.url`, `next.url` and `parts`.
- `search` has `items`, `terms`, `performed` and `semantic`. The signed in visitors search by meaning if the collection has vectors, and the guests by text. `guests: true` also allows the guests, but each new search is a paid request (30 per minute and visitor, then by text). `fields: 'name,description'` are the fields of the search by text.
- `similar` needs the vectors of the record and it's free. `collection: 'posts'` searches in another collection.

## JavaScript

The JS never calls the API: the server resolves everything. `window.PocketBomb` has only the public data of the page (`site`, `page`, `template`, `routes`, `isAuth`, `designMode`). More data can be added with `{{ value | json }}`.

To update a part of a page ask for the HTML of its sections, with the url of any page:

```js
const id = element.closest(".pb-section").id.replace("section-", "")
await (await fetch(`/products?page=2&section_id=${id}`)).text()        // HTML of a section
await (await fetch(`/products?page=2&sections=${id},header`)).json()   // {id: html or null}, max 5
await (await fetch(`${location.pathname}?sections=${id}`, { method: "POST", body: new FormData(form) })).json()
// submits a {% form %}: {success, id, message, errors, redirect, sections: {id: html or null}}
```

- The id is the one of the section in the template or group, or the name of any `sections/*.liquid` file (rendered with the default settings, e.g. for the suggestions of a search).
- `assets/theme.js` of the default theme already does it: the element with `data-update="<unique id>"` is replaced after a click on its `.pagination` links and after the submit of its forms (or of the ones with `data-updates="<id>"`). The event `pb:submit` is sent before.

The pages can't use these first path segments: api, _, application, oauth2, assets, .well-known.
