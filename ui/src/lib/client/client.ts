import { PocketBomb } from "@/lib/js-sdk"

// the dashboard is served from /_/ (or /subpath/_/) and the API from its parent
// (the dev server proxies the API requests)
const baseUrl =
  import.meta.env.PB_BACKEND_URL ||
  (import.meta.env.DEV ? window.location.origin : new URL("..", window.location.origin + window.location.pathname).href)

export const dashboardURL = window.location.origin + window.location.pathname

export const backendUrl = baseUrl.replace(/\/+$/, "")

export const sdk = new PocketBomb({
  baseUrl,
  headers: { "x-request-source": "pbui" },
  auth: {
    collection: "_superusers",
    clientId: "pb_dashboard",
    redirectUri: dashboardURL,
    scopes: ["openid", "email"],
    storageKey: "__pb_dashboard_oauth2__" + window.location.pathname,
  },
})
