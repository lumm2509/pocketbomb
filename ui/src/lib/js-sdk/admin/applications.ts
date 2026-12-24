import type { Client } from "../client"
import type { PermissionResource, PermissionsValue } from "../types"

const enc = encodeURIComponent

export type ApplicationExtension = {
  installationId: string
  handle: string
  label: string
  type: "dashboard.navigation" | "dashboard.record_action"
  applicationHandle: string
  applicationName: string
  iconURL?: string
  collection?: string
  collectionId?: string
}

export type Application = Record<string, any> & { id: string; name: string; handle: string }
export type CatalogItem = Record<string, any> & { source: string; handle: string; name: string }

export class Applications {
  constructor(private client: Client) {}

  list() {
    return this.client.fetch<{ items: Application[]; resources: PermissionResource[]; [key: string]: any }>("/api/applications")
  }
  create(body: unknown) {
    return this.client.fetch<any>("/api/applications", { method: "POST", body })
  }
  importManifest(manifest: string, format: "toml" | "json") {
    return this.client.fetch<any>("/api/applications/manifests", {
      method: "POST",
      body: manifest,
      headers: { "Content-Type": format === "toml" ? "application/toml" : "application/json" },
    })
  }
  install(id: string, permissions: PermissionsValue) {
    return this.client.fetch<any>(`/api/applications/${enc(id)}/install`, { method: "POST", body: { permissions } })
  }
  delete(id: string) {
    return this.client.fetch(`/api/applications/${enc(id)}`, { method: "DELETE" })
  }
  updateInstallation(id: string, body: unknown) {
    return this.client.fetch<any>(`/api/applications/installations/${enc(id)}`, { method: "PATCH", body })
  }
  rotateSecret(id: string) {
    return this.client.fetch<any>(`/api/applications/installations/${enc(id)}/rotate-secret`, { method: "POST" })
  }
  uninstall(id: string) {
    return this.client.fetch(`/api/applications/installations/${enc(id)}`, { method: "DELETE" })
  }
  extensions() {
    return this.client.fetch<ApplicationExtension[]>("/api/applications/extensions")
  }
  launch(id: string, body: { extension: string; recordId?: string }) {
    return this.client.fetch<any>(`/api/applications/installations/${enc(id)}/launch`, { method: "POST", body })
  }
  sessionToken(id: string, body: unknown) {
    return this.client.fetch<any>(`/api/applications/installations/${enc(id)}/session-token`, { method: "POST", body })
  }
  catalog(refresh = false) {
    return this.client.fetch<{ sources: any[]; items: CatalogItem[] }>("/api/applications/catalog", {
      query: refresh ? { refresh: 1 } : undefined,
    })
  }
  catalogManifest(source: string, handle: string) {
    return this.client.fetch<any>("/api/applications/catalog/manifest", { query: { source, handle } })
  }
  catalogInstall(source: string, handle: string, permissions: PermissionsValue) {
    return this.client.fetch<any>("/api/applications/catalog/install", { method: "POST", body: { source, handle, permissions } })
  }
  catalogImport(source: string, handle: string) {
    return this.client.fetch<any>("/api/applications/catalog/import", { method: "POST", body: { source, handle } })
  }
}
