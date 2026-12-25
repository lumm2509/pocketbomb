import { type RouteObject } from "react-router-dom"

import { ProtectedRoute } from "@/components/authentication/protected-route"
import { RoutePermissionGuard } from "@/components/authentication/route-permission-guard"
import { MainLayout } from "@/components/layout/main-layout"
import { PublicLayout } from "@/components/layout/public-layout"
import { SettingsLayout } from "@/components/layout/settings-layout"
import { ErrorBoundary } from "@/components/utilities/error-boundary"
import { HydrateFallback } from "@/components/utilities/hydrate-fallback"

/** Page restricted by a permission (see [Permissions.check]). */
const guarded = (path: string, permission: string, children: RouteObject[]): RouteObject => ({
  path,
  element: <RoutePermissionGuard />,
  errorElement: <ErrorBoundary />,
  handle: { permission },
  children,
})

export function getRouteMap(): RouteObject[] {
  return [
    {
      element: <ProtectedRoute />,
      errorElement: <ErrorBoundary />,
      hydrateFallbackElement: <HydrateFallback />,
      children: [
        {
          element: <MainLayout />,
          children: [
            { path: "/", errorElement: <ErrorBoundary />, lazy: () => import("../../routes/home") },
            guarded("/analytics", "analytics", [
              { path: "", lazy: () => import("../../routes/analytics/analytics-overview") },
              { path: "live", lazy: () => import("../../routes/analytics/analytics-live") },
              { path: "explore", lazy: () => import("../../routes/analytics/analytics-explore") },
              { path: "funnels", lazy: () => import("../../routes/analytics/analytics-funnels") },
              { path: "events", lazy: () => import("../../routes/analytics/analytics-events") },
              { path: "persons", lazy: () => import("../../routes/analytics/analytics-person-list") },
              { path: "persons/:id", lazy: () => import("../../routes/analytics/analytics-person-detail") },
            ]),
            guarded("/collections", "any-collection", [
              {
                path: "",
                lazy: () => import("../../routes/collections/collection-list"),
                children: [{ path: "create", handle: { permission: "collections:write" }, lazy: () => import("../../routes/collections/collection-create") }],
              },
              {
                path: ":collection",
                lazy: () => import("../../routes/records/record-list"),
                children: [
                  { path: "schema", handle: { permission: "collections:write" }, lazy: () => import("../../routes/collections/collection-edit") },
                  { path: "api", lazy: () => import("../../routes/collections/collection-api") },
                  { path: "create", lazy: () => import("../../routes/records/record-create") },
                  { path: ":recordId/edit", lazy: () => import("../../routes/records/record-edit") },
                ],
              },
            ]),
            guarded("/logs", "logs", [
              {
                path: "",
                lazy: () => import("../../routes/logs/log-list"),
                children: [{ path: ":id", lazy: () => import("../../routes/logs/log-detail") }],
              },
            ]),
            guarded("/llm", "llm", [
              { path: "", lazy: () => import("../../routes/llm/llm-overview") },
              {
                path: "logs",
                lazy: () => import("../../routes/llm/llm-log-list"),
                children: [{ path: ":id", lazy: () => import("../../routes/llm/llm-log-detail") }],
              },
              { path: "playground", lazy: () => import("../../routes/llm/llm-playground") },
            ]),
            guarded("/webhooks", "webhooks", [
              {
                path: "",
                lazy: () => import("../../routes/webhooks/webhook-list"),
                children: [
                  { path: "create", handle: { permission: "webhooks:write" }, lazy: () => import("../../routes/webhooks/webhook-create") },
                  { path: "receiver", lazy: () => import("../../routes/webhooks/webhook-receiver") },
                  { path: ":id/edit", lazy: () => import("../../routes/webhooks/webhook-edit") },
                ],
              },
              {
                path: "deliveries",
                lazy: () => import("../../routes/webhooks/delivery-list"),
                children: [{ path: ":id", lazy: () => import("../../routes/webhooks/delivery-detail") }],
              },
            ]),
            guarded("/website", "website", [{ path: "", lazy: () => import("../../routes/website/theme-list") }]),
            guarded("/applications", "applications", [
              {
                path: "",
                lazy: () => import("../../routes/applications/application-list"),
                children: [
                  { path: "create", handle: { permission: "applications:write" }, lazy: () => import("../../routes/applications/application-create") },
                  { path: "catalog/:source/:handle", lazy: () => import("../../routes/applications/application-catalog-detail") },
                ],
              },
              { path: ":handle", lazy: () => import("../../routes/applications/application-detail") },
            ]),
            { path: "/apps/:handle/*", errorElement: <ErrorBoundary />, lazy: () => import("../../routes/applications/application-frame") },
            { path: "/extensions/:name/*", errorElement: <ErrorBoundary />, lazy: () => import("../../routes/extensions/extension-page") },
          ],
        },
        // full screen, aka. without the main menu
        guarded("/website/themes/:theme", "website", [
          { path: "", lazy: () => import("../../routes/website/website-editor") },
          { path: "code", handle: { permission: "owner" }, lazy: () => import("../../routes/website/code-editor") },
        ]),
        {
          path: "/settings",
          element: <SettingsLayout />,
          errorElement: <ErrorBoundary />,
          children: [
            { index: true, lazy: () => import("../../routes/settings/settings-index") },
            guarded("general", "settings", [{ path: "", lazy: () => import("../../routes/settings/general") }]),
            guarded("mail", "settings", [{ path: "", lazy: () => import("../../routes/settings/mail") }]),
            guarded("storage", "settings", [{ path: "", lazy: () => import("../../routes/settings/storage") }]),
            guarded("backups", "backups", [{ path: "", lazy: () => import("../../routes/settings/backups") }]),
            guarded("crons", "crons", [{ path: "", lazy: () => import("../../routes/settings/crons") }]),
            guarded("analytics", "settings", [{ path: "", lazy: () => import("../../routes/settings/analytics") }]),
            guarded("llm", "settings", [{ path: "", lazy: () => import("../../routes/settings/llm") }]),
            guarded("webhooks", "settings", [{ path: "", lazy: () => import("../../routes/settings/webhooks") }]),
            guarded("graphql", "owner", [{ path: "", lazy: () => import("../../routes/settings/graphql") }]),
            guarded("catalogs", "owner", [{ path: "", lazy: () => import("../../routes/settings/catalogs") }]),
            guarded("oauth2", "collections", [{ path: "", lazy: () => import("../../routes/settings/oauth2") }]),
            guarded("oauth2-clients", "oauth2_clients", [
              {
                path: "",
                lazy: () => import("../../routes/settings/oauth2-clients/client-list"),
                children: [{ path: "create", handle: { permission: "oauth2_clients:write" }, lazy: () => import("../../routes/settings/oauth2-clients/client-create") }],
              },
              { path: ":id", lazy: () => import("../../routes/settings/oauth2-clients/client-detail") },
            ]),
            { path: "agents", errorElement: <ErrorBoundary />, lazy: () => import("../../routes/settings/agents") },
            guarded("roles", "roles", [
              {
                path: "",
                lazy: () => import("../../routes/settings/roles/role-list"),
                children: [
                  { path: "create", handle: { permission: "roles:write" }, lazy: () => import("../../routes/settings/roles/role-create") },
                  { path: ":id/edit", lazy: () => import("../../routes/settings/roles/role-edit") },
                ],
              },
            ]),
            guarded("export-collections", "collections", [{ path: "", lazy: () => import("../../routes/settings/sync/export-collections") }]),
            guarded("import-collections", "collections:write", [{ path: "", lazy: () => import("../../routes/settings/sync/import-collections") }]),
            guarded("sql", "owner", [{ path: "", lazy: () => import("../../routes/settings/sql") }]),
          ],
        },
      ],
    },
    {
      element: <PublicLayout />,
      errorElement: <ErrorBoundary />,
      hydrateFallbackElement: <HydrateFallback />,
      children: [
        { path: "/login", lazy: () => import("../../routes/login") },
        { path: "/pbinstall/:token", lazy: () => import("../../routes/installer") },
        { path: "*", lazy: () => import("../../routes/no-match") },
      ],
    },
  ]
}
