import { Admin } from "./admin"
import { Auth, type AuthConfig } from "./auth"
import { AuthStore } from "./auth-store"
import { Client } from "./client"

export * from "./error"
export * from "./types"
export type { Application, ApplicationExtension, CatalogItem } from "./admin/applications"
export type { LLMLog } from "./admin/llm"
export type { WebhookDelivery, WebhookTopics } from "./admin/webhooks"
export type {
  WebsiteChanges,
  WebsiteInfo,
  WebsiteTag,
  WebsiteMedia,
  WebsiteNode,
  WebsitePreset,
  WebsiteSchema,
  WebsiteSetting,
  WebsiteTemplate,
  WebsiteTheme,
} from "./admin/website"
export type { DeepPartial } from "./admin"

export type SdkConfig = {
  baseUrl: string
  headers?: Record<string, string>
  auth: AuthConfig & { storageKey: string }
}

/** Minimal PocketBomb SDK with the services used by the dashboard. */
export class PocketBomb {
  authStore: AuthStore
  client: Client
  auth: Auth
  admin: Admin

  constructor(config: SdkConfig) {
    this.authStore = new AuthStore(config.auth.storageKey)
    this.client = new Client({ baseUrl: config.baseUrl, authStore: this.authStore, headers: config.headers })
    this.auth = new Auth(this.client, config.auth)
    this.admin = new Admin(this.client)
  }
}
export * from "./filter"
