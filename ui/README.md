PocketBomb dashboard
======================================================================

React app embedded in the PocketBomb executable (see `embed.go`) and served at `/_/`.

It's built with Vite, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com), React Router and
TanStack Query. The structure of `src/` follows the one of the
[Medusa admin dashboard](https://github.com/medusajs/medusa/tree/develop/packages/admin/dashboard):

| Path | Content |
|------|---------|
| `dashboard-app/` | App class, routes map and the UI extensions registry. |
| `routes/` | A directory per page (`routes/{domain}/{domain}-{list,detail,create,edit}`), lazy loaded. |
| `components/` | `ui` (shadcn), `common`, `layout`, `modals`, `data-table`, `charts`, `filtering` and `inputs`. |
| `hooks/api/` | Queries and mutations of each resource. |
| `providers/` | Theme, permissions, search, sidebar and extensions. |
| `lib/js-sdk/` | Client of the PocketBomb API, without dependencies on the rest of the dashboard. |
| `i18n/` | The English texts are the keys, so only the other languages have a file in `translations/`. |

## Development

```sh
# install dependencies
npm install

# start a dev server with hot reload at http://localhost:5173
# (it uses the PocketBomb server of http://127.0.0.1:8090 or the one of the PB_BACKEND_URL env variable)
npm run dev

# check the types and generate the production bundle in dist/
npm run build
```

`dist/` is committed because it's embedded in the Go executable.

## UI extensions

> [!WARNING]
> The extensions API could change before the stable release.

The `main.js` of the extensions registered in `ServeEvent.UIExtensions` can add pages to the dashboard:

```js
window.PocketBomb.register({
    name:  "reports",
    label: "Reports",
    // optional
    iconURL: "./extensions/reports/icon.svg",
    // called when the page #/extensions/reports is opened
    mount(element, { fetch, path, navigate, toast }) {
        const button = document.createElement("button")
        button.textContent = "Count posts"
        button.onclick = async () => {
            // authenticated as the current user
            const result = await fetch("/api/collections/posts/records?perPage=1")
            toast.success(`${result.totalItems} posts`)
        }
        element.append(button)

        // optional cleanup when leaving the page
        return () => button.remove()
    },
})
```

The apps with their own server should use the [application extensions](../README.md) instead, which are
loaded in a sandboxed iframe.
