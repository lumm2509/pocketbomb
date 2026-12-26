<p align="center">
    <a href="https://pocketbase.io" target="_blank" rel="noopener">
        <img src="https://i.imgur.com/aCBbjKx.png" alt="PocketBomb - backend in 1 file (PocketBase fork)" />
    </a>
</p>

<p align="center">
    <a href="https://pkg.go.dev/github.com/lumm2509/pocketbomb" target="_blank" rel="noopener"><img src="https://pkg.go.dev/badge/github.com/lumm2509/pocketbomb.svg" alt="Go package documentation" /></a>
    <a href="LICENSE.md" target="_blank" rel="noopener"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/status-alpha-orange.svg" alt="Status: alpha" />
</p>

# PocketBomb

PocketBomb is a **fork of [PocketBase](https://github.com/pocketbase/pocketbase)** that keeps
the single-file Go backend model while extending it with a GraphQL read API, an
OAuth2/OIDC-only auth system with RBAC, API keys, applications/extensions, webhooks
and an LLM API.

The inherited PocketBase foundation is still there:

- embedded database (_SQLite_) with **realtime subscriptions**
- built-in **files and users management**
- convenient **dashboard UI**
- simple **REST-ish API**
- **Go framework/toolkit** and **JSVM** hooks/migrations

> [!WARNING]
> PocketBomb is under active development and is **not production-ready**.
> Full backward compatibility is not guaranteed before v1.0.0 and the fork may
> intentionally diverge from upstream PocketBase.

## Status of the fork

PocketBomb tracks the upstream PocketBase core but is **not a drop-in replacement**
for every upstream feature. The main differences at the moment are:

| Area | Status in PocketBomb |
|------|----------------------|
| GraphQL read API | Built-in, enabled by default at `/api/graphql` (queries only, Relay connections, introspection, depth/cost limits). |
| Auth | Vanilla PocketBase auth was replaced by **OAuth2/OIDC** (authorization code + PKCE, refresh rotation, token exchange, hosted login/consent pages). |
| Resource servers | Protected resources per issuer (**Resource Indicators**, RFC 8707): the allowed clients get **JWT access tokens** (RFC 9068, `typ: at+jwt`) for other services, verifiable offline with the issuer JWKS, with custom claims from `OnOAuth2TokenRequest`. |
| Authorization | Real **RBAC** with the built-in `Owner` role, staff roles, per-collection/system permissions and scopes. |
| External issuer | An auth collection can take its tokens and sessions from **another OpenID Connect issuer** (or a small gateway in front of any auth vendor) while the rules, roles and relations stay in PocketBomb. |
| API keys | Public and private keys bound to OAuth2 clients, with allowed origins, buyer IP and permission ceilings. |
| Applications | Application catalog, manifests, installs/uninstalls, managed OAuth2 clients and dashboard extensions. |
| Analytics | Product analytics compatible with the **PostHog SDKs**, stored in **Parquet** (local or S3) or **DuckDB**. |
| Website | Visual **website builder** (Liquid sections and blocks) in the same executable: the pages are rendered on every visit with the current records and served as the fallback of the missing routes. Many themes (zip upload and download, drafts) and a code editor based on Monaco. |
| Agents | **MCP server** at `/api/mcp` so AI agents can work with the data and the themes, using scoped tokens. |
| Vectors | Search of records by meaning (`/api/vectors`) over texts, images, audios, videos and PDFs, restricted by the collection rules. |
| Dashboard | Rewritten in React (see [`ui/README.md`](ui/README.md)). The extensions of the PocketBase dashboard are not compatible. |
| Other additions | Webhooks, LLM API, sessions/impersonation, staff management. |

Because of the auth changes, the **upstream auth/REST auth documentation does not apply
as-is**. Use this repository as the source of truth for the fork-specific behavior.

## Quick start

### Standalone executable

If a release is available for your platform, download it from the
[Releases page](https://github.com/lumm2509/pocketbomb/releases), extract the archive
and run `./pocketbase serve` in the extracted directory.

You can also build the example server locally:

```sh
go run ./examples/base serve
```

The server starts on `http://127.0.0.1:8090` with the embedded dashboard UI. On the
first run you will be asked to create the initial `Owner`.

The prebuilt executables are based on [`examples/base/main.go`](examples/base/main.go)
and include the JSVM plugin enabled by default.

### Use as a Go framework/toolkit

PocketBomb is distributed as a regular Go library package which allows you to build
your own custom app-specific business logic and still have a single portable executable.

Here is a minimal example that also hooks into the GraphQL API:

```go
package main

import (
    "log"

    "github.com/lumm2509/pocketbomb"
    "github.com/lumm2509/pocketbomb/core"
)

func main() {
    app := pocketbomb.New()

    app.OnServe().BindFunc(func(se *core.ServeEvent) error {
        // registers a new "GET /hello" route
        se.Router.GET("/hello", func(re *core.RequestEvent) error {
            return re.String(200, "Hello world!")
        })

        return se.Next()
    })

    // the GraphQL read API is registered automatically at /api/graphql
    // (see Settings -> GraphQL). This hook can inspect, rewrite or
    // short-circuit the incoming GraphQL operations.
    app.OnGraphQLRequest().BindFunc(func(e *core.GraphQLRequestEvent) error {
        app.Logger().Info("GraphQL request", "operation", e.OperationName)
        return e.Next()
    })

    if err := app.Start(); err != nil {
        log.Fatal(err)
    }
}
```

0. [Install Go 1.27+](https://go.dev/doc/install) (_if you haven't already_)
1. Save the file above as `main.go` in a new project directory.
2. Run `go mod init myapp && go mod tidy`.
3. Run `go run main.go serve`.
4. To build a statically linked executable, run `CGO_ENABLED=0 go build` and start it with `./myapp serve`.

### GraphQL API

The GraphQL API is **read-only** and is generated from the regular collections that are
reachable through the REST API (i.e. those with a public `listRule` or `viewRule`).
It is enabled by default and can be configured from **Settings -> GraphQL** in the dashboard.

- Endpoint: `GET|POST /api/graphql`
- Schema/introspection report: `GET /api/graphql/collections`
- Requests must identify a client with an API key (`X-PB-Public-Key` or
  `X-PB-Private-Key` + `X-PB-Buyer-IP`) or with an OAuth2 access token.
- Only queries are accepted; mutations and subscriptions are rejected.
- Default limits: max depth `10`, max cost `1000`, max page size `250`, max query size `32KB`,
  request timeout `10s`.

Example query using a public API key:

```sh
curl -X POST http://127.0.0.1:8090/api/graphql \
  -H "Content-Type: application/json" \
  -H "X-PB-Public-Key: YOUR_PUBLIC_KEY" \
  -d '{
    "query": "query { posts(first: 10, sort: \"-created\") { totalCount nodes { id title } pageInfo { hasNextPage endCursor } } }"
  }'
```

Collections are exposed using Relay-style connections (`FooConnection { edges { cursor node } nodes pageInfo }`),
a singular query (`post(id: ...)` or by a unique field) and a global `node(id: ...)` lookup.
The schema follows the collection names but may normalize them to valid GraphQL names; use
`GET /api/graphql/collections` (requires collections read permission) or introspection to
discover the generated types and fields.

The `OnGraphQLRequest` hook is available in Go and JSVM to inspect or modify the query,
variables and operation name, or to short-circuit the request.

### Analytics

PocketBomb can receive the events of the official [PostHog SDKs](https://posthog.com/docs/libraries).
Enable it and copy the project token from **Settings -> Analytics** in the dashboard, then use
`{APP_URL}/api/analytics` as the PostHog host:

```js
import posthog from "posthog-js"

posthog.init("YOUR_PROJECT_TOKEN", { api_host: "http://127.0.0.1:8090/api/analytics" })
posthog.capture("purchase", { amount: 10.5 })
```

The events are stored with one of these providers:

| Provider | Storage | Requirements |
|----------|---------|--------------|
| `parquet` (default) | Compressed files in `pb_data` or in a S3 compatible storage. | None. |
| `duckdb` | A DuckDB database in `pb_data`, faster with large volumes. | An executable built with `CGO_ENABLED=1 go build -tags duckdb`. |

Changing the provider doesn't move the existing events.

The events can be also tracked from Go with `app.Analytics().Track("USER_ID", "purchase", map[string]any{"amount": 10.5})`.

The capture, batch, identify and alias calls are supported. Session replay, feature flags,
experiments and surveys are not (the SDKs receive an empty configuration for them).

### Website

Every path without a route (or a file in `pb_public`) is served by the website, that initially has only a 404 page.
The pages are created in **Website** in the dashboard from sections and nested blocks, with a live preview, a media
library, a version history and an optional assistant (it uses the default LLM provider and never publishes by itself).

There can be many themes, but only one is published. The others are drafts, that can be edited and previewed without
changing the website. A theme can be duplicated, downloaded as a zip file or uploaded from one (e.g. the one that GitHub
generates from a repository, the files outside of the theme folders are ignored). An uploaded theme is independent of the
default one. The Shopify themes use the same language but other objects and tags, therefore they have to be adapted.

**Edit code** opens the editor of VS Code (Monaco) with the files of the theme, global search, live errors and a preview.

The Liquid templates are parsed once, kept in memory and rendered on every visit. **Save** validates the files of the
published theme and renders its pages once, and the changes are published only if there are no errors.

A template can be also the page of all records of a collection:

```json
{
  "route": "/products/{handle}",
  "source": { "collection": "products" },
  "title": "{name}",
  "sections": { "main": { "type": "hero", "settings": { "title": "{name}" } } },
  "order": ["main"]
}
```

The record is found by the value of the route on every visit, therefore its changes are visible immediately. Add an index
to the fields used in the routes of the large collections. The pages are rendered as the current visitor: only the
records and fields that it can access (List **and** View API rules, e.g. `owner = @request.auth.id`) are used.

The visitors sign in with the hosted OAuth2 pages of the default auth collection (or the only one) from
`{{ routes.login_url }}` and `{{ routes.register_url }}`. `{{ user }}` is their record, and nil for the guests. The browser
only has a HttpOnly cookie of a regular auth session, that isn't accepted by the API. The staff is always a guest.

The forms work without JS and with the rules, validations and hooks of the API:

```liquid
{% form 'create', collection: 'reviews', return_to: '/reviews' %}
  <input name="title" value="{{ form.values.title }}"> {{ form.errors.title }}
  <button>Send</button>
{% endform %}
```

The types are `create`, `update`, `delete` (with a `record`), `logout` and `chat`.

The capabilities of PocketBomb have their own tags. They run only when the page reaches them (e.g. not inside of a false `{% if %}`),
with the access of the visitor, and the values of the visitor are sent as `{:name}` parameters:

| Liquid | Description |
|--------|-------------|
| `collections.products` | The first 50 records. |
| `{% query 'products', filter: 'price <= {:max}', max: request.query.max %}` | The records are in `query.items`. |
| `{% paginate 'products', by: 12 %}...{% endpaginate %}` | A page of records in `paginate.items`, and its links with `{{ paginate \| default_pagination }}`. |
| `{% search 'products', query: request.query.q %}` | By meaning for the signed in visitors if the collection has vectors, otherwise by text. With `guests: true` also the guests can make these paid searches (30 per minute). |
| `{% record 'products', id: request.query.id, as: 'product' %}` | A single record by its `id` or with a `filter` (nil if the visitor can't see it). |
| `{% auth %}...{% else %}...{% endauth %}` | Content for the signed in visitors and for the guests. |
| `{% llm 'writer', prompt: 'Summarize: {:text}', text: record.description %}` | The answer of a LLM profile in `llm.text`, with its rule and quotas. It is generated once and shared by all visits for a day (`cache: 3600` to change the seconds, 0 to disable it). |
| `{% event 'product_viewed', product: record.id %}` | Tracks an analytics event from the server. The guests have an anonymous id that changes every day, without cookies. |
| `{% similar record, limit: 4 %}` | The records with the closest vectors, without requests to the LLM provider. |

When PocketBomb is used as a Go framework, the app can add its own tags and types of forms. They are also offered by the code editor:

```go
app.Website().RegisterTag(&theme.Tag{
	Name:     "weather", // {% weather 'Madrid' %}{{ weather.degrees }}
	Argument: "city",
	Render: func(call *theme.TagCall) error {
		degrees, err := findDegrees(call.Context(), theme.Text(call.Argument()))
		call.SetResult(map[string]any{"degrees": degrees})
		return err
	},
})

app.Website().RegisterForm(&core.WebsiteForm{
	FormType: theme.FormType{Name: "newsletter", Description: "Subscribes an email."}, // {% form 'newsletter' %}
	Submit: func(e *core.WebsiteFormEvent) error {
		return subscribe(e.Body["email"])
	},
})
```

The JS of the themes doesn't call the API and it has no credentials: everything is resolved by the server. As in the Shopify themes,
it can only ask for the final HTML of up to 5 sections of any page, with the same context and access of the page:

| Request | Response |
|---------|----------|
| `GET /products?page=2&section_id=main` | The HTML of the section. |
| `GET /products?page=2&sections=main,header` | `{"main": "<div...", "header": "<div..."}` (null for the ones that can't be rendered). |
| `POST /products?sections=main` with the data of a `{% form %}` | Submits the form and returns `success`, `id`, `message`, `errors`, `redirect` and the updated `sections`. |

`window.PocketBomb` has the public data of the page: `site`, `page`, `template`, `routes`, `isAuth` and `designMode`.
`{% form 'chat', profile: 'support' %}` sends its `message` to a LLM profile, and the conversation is in `form.messages`.

The default theme has sections for paginated records, search, similar records and the account, and an AI chat block. In the
editor the Owners can see the pages as any of the users.

| Files | Description |
|-------|-------------|
| `templates/*.json`, `groups/*.json` | Pages and shared sections (e.g. header and footer). |
| `sections/*.liquid`, `blocks/*.liquid` | Components with a `{% schema %}` and optional `{% stylesheet %}` and `{% javascript %}`. |
| `layout/*.liquid`, `snippets/*.liquid`, `assets/*` | Page skeleton, `{% render %}` partials and static files (CSS, JS, SVG, images and fonts). |
| `config/settings_schema.json`, `config/settings.json` | Definition and values of the theme settings. |

The `{% schema %}` defines the editor form and the choices of the section picker:

```json
{
  "name": "Promo",
  "settings": [
    { "type": "select", "id": "media", "label": "Media", "default": "image", "options": [{ "value": "image", "label": "Image" }, { "value": "video", "label": "Video" }] },
    { "type": "video", "id": "video", "label": "Video", "visible_if": { "media": "video" } },
    { "type": "records", "id": "products", "label": "Products" }
  ],
  "blocks": ["*"],
  "repeat": "products",
  "presets": [{ "name": "Promo", "category": "Banners" }]
}
```

- Setting types: `header`, `text`, `textarea`, `richtext`, `url`, `image`, `video`, `color`, `number`, `range`, `checkbox`, `select`, `alignment`, `collection`, `public_key` and `records`.
- `repeat` renders the nested blocks once for each record of a `records` setting. They are available in `block.items` (or `section.items`) with their `record`, `url` and `content`.
- The texts, links and images can have `{field}` placeholders of the current record, and `{record_url}` for the path of its page.
- The components without `presets` keep working but they can't be added from the editor.

The `website` permission allows changing the pages and their content. The theme code can be changed, uploaded and deleted only by the Owners
because it runs in the same origin as the dashboard.

The paths starting with `/api`, `/_`, `/application`, `/oauth2`, `/assets` and `/.well-known` are reserved. A `pb_public/index.html`
keeps handling all paths unless the server is started with `--indexFallback=false`.

From Go use `app.Website()`. The applications proxy is available at `/application/{subpath}`.

### AI agents (MCP)

The [Model Context Protocol](https://modelcontextprotocol.io) server is available at `/api/mcp` (Streamable HTTP).
Create a token in **Settings > Agents (MCP)** and add the server to the client, for example:

```sh
claude mcp add --transport http pocketbomb https://example.com/api/mcp --header "Authorization: Bearer pb_at_..."
```

| Scope | Allows |
|-------|--------|
| `records:read`, `records:write` | Search and change the records. |
| `collections:read`, `collections:write` | See, create and change the collections. They can't be deleted. |
| `website:read`, `website:write` | See the themes, and create and change drafts. |
| `website:publish` | Publish a draft. |
| `logs:read` | Search the logs. |

- An agent acts as the staff member who created its token and never has more access than that person.
- The tokens are only valid in the MCP server, can expire and can be revoked at any time.
- The system collections (e.g. staff, clients, keys and sessions), the settings and the SQL console are never available.
- The published theme can't be changed directly: the agent works on a draft that can be reviewed before publishing it.
- The clients must send the `Authorization` header, there is no OAuth flow for them yet.

### Protected resources (resource servers)

Other services of a platform (e.g. a payments API) can authorize the users of an auth
collection without calling PocketBomb on every request:

1. Register the service as a protected resource of the issuer collection
   (**Collection options -> OAuth2 / OIDC provider -> Protected resources**, or
   `collection.OAuth2Server.Resources`): an identifier (absolute URI without query and
   fragment, e.g. `https://payments.example.com` or `urn:example:payments`) and the
   access token duration (keep it short, default 300s).
2. Allow the OAuth2 clients that call it (**Settings -> OAuth2 clients -> Allowed resources**).
3. The client requests a token for it with the `resource` token request parameter
   (`authorization_code` or `refresh_token` grant, one resource per request):

   ```sh
   curl -X POST https://example.com/oauth2/users/token \
     -d grant_type=refresh_token -d client_id=web -d refresh_token=... \
     -d resource=https://payments.example.com
   ```

The issued `access_token` is a JWT access token (RFC 9068) signed with the collection
signing keys: header `typ: at+jwt` and `kid`, claims `iss`, `sub`, `aud` (the resource),
`client_id`, `scope`, `sid`, `jti`, `iat`, `exp`, `auth_time` and `act` (impersonation).
The resource server verifies it with `{issuer}/jwks.json` and must check the `typ`
header, `iss`, `aud` and `exp`. Unknown or not allowed resources fail with `invalid_target`.

Custom claims (e.g. the actor roles) are added from the token hook; they can't replace
the registered ones:

```go
app.OnOAuth2TokenRequest("users").BindFunc(func(e *core.OAuth2TokenRequestEvent) error {
    if e.Resource != nil && e.Resource.Identifier == "https://payments.example.com" {
        e.AccessTokenClaims["roles"] = []string{"customer"}
    }
    return e.Next()
})
```

The resource tokens are not accepted by PocketBomb itself, and since they are verified
offline a revoked session is cut off when they expire (the refresh token is rejected right away).

### External issuer (bring your own auth)

An auth collection can authenticate its records with the tokens of an external issuer instead
of the local sign in methods. If the auth vendor is not compatible with the contract below,
put a small web app (gateway) in front of it that signs in the user with the vendor and issues
its own tokens. PocketBomb knows only the gateway, so replacing the vendor doesn't affect it.

Enable it from **Collection options -> Auth -> External issuer**, or with
`collection.ExternalIssuer`. The clients then send the issuer token to all APIs as usual:
`Authorization: Bearer TOKEN`.

**What the issuer must provide**

- `GET {issuer}/.well-known/openid-configuration` with at least `issuer` and `jwks_uri`
  (not needed if the JWKS URL is set in the collection options).
- The JWKS with the public keys. Each key needs a `kid`; `RS256` (2048+ bits) and `ES256` are supported.
- JWT access tokens with a `kid` header and these claims:

| Claim | Required | Description |
|-------|----------|-------------|
| `iss` | yes | Exactly the configured issuer. |
| `aud` | yes | Must contain the configured audience. |
| `sub` | yes | Stable and never reused id of the user. |
| `iat`, `exp` | yes | The lifetime can be up to 24h, but 5-15 minutes is recommended. |
| `sid` | recommended | Session id. Needed to end a single session. |
| `email`, `email_verified` | recommended | `email` is needed if the collection requires it. A verified email is kept in sync and could be used to link the existing records. |
| `name`, `preferred_username`, `picture` | no | Saved on record creation in the fields mapped in the collection OAuth2 options. |

**Logout.** The tokens are verified offline, so an ended session works until its token expires
unless the issuer notifies it. Send an
[OpenID Connect back-channel logout](https://openid.net/specs/openid-connect-backchannel-1_0.html)
token, signed with the same keys, to end the session `sid` (or all sessions of `sub` if there is no `sid`):

```sh
curl -X POST https://example.com/oauth2/users/backchannel-logout -d logout_token=...
```

**What stays in PocketBomb**

- Each user has a regular auth record, linked to the issuer `sub` in `_externalAuths`. It is created on
  the first request (`createRecords`) or linked to the record with the same verified email (`linkByEmail`).
- The roles are assigned only in PocketBomb. Role or scope claims in the token are ignored.
- The collection `authRule` is checked on every request, e.g. `blocked = false` cuts off a user right away.
  Deleting the record is not enough, because with `createRecords` it is created again on the next request.
- The staff can still impersonate the users. `_superusers` always signs in locally,
  so the dashboard remains accessible if the issuer is down.

The issuer must use https. For local development run the app with `--dev`, or enable
the private targets in the webhooks settings, to allow `http://localhost` issuers.

### Building and running the repo example

1. [Install Go 1.27+](https://go.dev/doc/install) (_if you haven't already_)
2. Clone/download the repo
3. Navigate to `examples/base`
4. Run `CGO_ENABLED=0 go build` to build a binary for your current environment
   (_or target other platforms with `GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build`;
   see https://go.dev/doc/install/source#environment_)
5. Start the executable with `./base serve`

Note that the supported build targets by the pure Go SQLite driver at the moment are:

| GOOS    | GOARCH  |
|---------|---------|
| darwin  | amd64   |
| darwin  | arm64   |
| freebsd | 386     |
| freebsd | amd64   |
| freebsd | arm     |
| freebsd | arm64   |
| linux   | 386     |
| linux   | amd64   |
| linux   | arm     |
| linux   | arm64   |
| linux   | loong64 |
| linux   | ppc64le |
| linux   | riscv64 |
| linux   | s390x   |
| netbsd  | amd64   |
| openbsd | amd64   |
| openbsd | arm64   |
| windows | 386     |
| windows | amd64   |
| windows | arm64   |

### Testing

PocketBomb comes with a mix of unit and integration tests. To run them, use the standard
`go test` command:

```sh
go test ./...

# or using the Makefile
make test
```

The fork-specific dashboard/auth/GraphQL flows are also covered by the browser end-to-end
suite in `.tmp/e2e` (kept out of version control). See `.tmp/e2e/README.md` for details.

## Documentation

- Upstream PocketBase docs: https://pocketbase.io/docs
  These are useful for the shared foundation (collections, records, files, realtime,
  JSVM, migrations), but **auth and some APIs differ in this fork**.
- GraphQL settings and the generated schema are documented in the dashboard
  (**Settings -> GraphQL** and the collection **GraphQL** tab).

## Security

If you discover a security vulnerability that is specific to PocketBomb, please report it
through the [fork's issue tracker](https://github.com/lumm2509/pocketbomb/issues) without
publishing exploit details. For vulnerabilities that also affect upstream PocketBase,
follow the [upstream security policy](https://github.com/pocketbase/pocketbase/security/policy).

## Contributing

PocketBomb is free and open source software licensed under the [MIT License](LICENSE.md).
You are free to do whatever you want with it, even offering it as a paid service.

Before opening a PR, please:

- read [CONTRIBUTING.md](CONTRIBUTING.md);
- add or update tests for your change (`go test ./...`, `make lint`);
- open an issue first for larger features or behavioral changes so the design can be discussed.

## License

[MIT](LICENSE.md). PocketBomb is a fork of PocketBase, which is also MIT licensed.
