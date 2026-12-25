import type { Client } from "../client"
import type {
  AnalyticsEvent,
  AnalyticsFunnelStep,
  AnalyticsInfo,
  AnalyticsOverview,
  AnalyticsPerson,
  AnalyticsQuery,
  AnalyticsTopItem,
  AnalyticsTrends,
  AnalyticsTrendsQuery,
  Backup,
  Collection,
  CollectionType,
  Cron,
  ListParams,
  ListResult,
  Log,
  OAuth2Provider,
  PermissionResource,
  PermissionsInfo,
  RecordModel,
  Role,
  Settings,
} from "../types"
import { Applications } from "./applications"
import { LLM } from "./llm"
import { Webhooks } from "./webhooks"
import { Website } from "./website"

const enc = encodeURIComponent

export type DeepPartial<T> = T extends (infer U)[] ? U[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T

/** Records of a single collection. */
export class Records<T extends RecordModel = RecordModel> {
  private path: string
  constructor(
    private client: Client,
    collection: string
  ) {
    this.path = `/api/collections/${enc(collection)}/records`
  }

  list(query: ListParams = {}) {
    return this.client.fetch<ListResult<T>>(this.path, { query })
  }

  async listAll(query: ListParams = {}) {
    const items: T[] = []
    for (let page = 1; ; page++) {
      const result = await this.list({ ...query, page, perPage: 500, skipTotal: true })
      items.push(...result.items)
      if (result.items.length < 500) {
        return items
      }
    }
  }

  retrieve(id: string, query: Pick<ListParams, "expand" | "fields"> = {}) {
    return this.client.fetch<T>(`${this.path}/${enc(id)}`, { query })
  }

  create(body: FormData | Record<string, unknown>, query?: Pick<ListParams, "expand">) {
    return this.client.fetch<T>(this.path, { method: "POST", body, query })
  }

  update(id: string, body: FormData | Record<string, unknown>, query?: Pick<ListParams, "expand">) {
    return this.client.fetch<T>(`${this.path}/${enc(id)}`, { method: "PATCH", body, query })
  }

  delete(id: string) {
    return this.client.fetch(`${this.path}/${enc(id)}`, { method: "DELETE" })
  }
}

class Collections {
  constructor(private client: Client) {}

  list() {
    return this.client.fetch<ListResult<Collection>>("/api/collections", { query: { perPage: 1000, skipTotal: true } }).then((r) => r.items)
  }
  create(body: Partial<Collection>) {
    return this.client.fetch<Collection>("/api/collections", { method: "POST", body })
  }
  update(id: string, body: Partial<Collection>) {
    return this.client.fetch<Collection>(`/api/collections/${enc(id)}`, { method: "PATCH", body })
  }
  delete(id: string) {
    return this.client.fetch(`/api/collections/${enc(id)}`, { method: "DELETE" })
  }
  truncate(id: string) {
    return this.client.fetch(`/api/collections/${enc(id)}/truncate`, { method: "DELETE" })
  }
  import(collections: unknown[], deleteMissing = false) {
    return this.client.fetch("/api/collections/import", { method: "PUT", body: { collections, deleteMissing } })
  }
  scaffolds() {
    return this.client.fetch<Record<CollectionType, Collection>>("/api/collections/meta/scaffolds")
  }
  oauth2Providers() {
    return this.client.fetch<OAuth2Provider[]>("/api/collections/meta/oauth2-providers")
  }
  dryRunView(query: string) {
    return this.client.fetch<any>("/api/collections/meta/dry-run-view", { method: "POST", body: { query } })
  }
  requestVerification(collection: string, email: string) {
    return this.client.fetch(`/api/collections/${enc(collection)}/request-verification`, { method: "POST", body: { email } })
  }
  rotateSigningKey(collection: string, alg = "RS256") {
    return this.client.fetch<any>(`/api/oauth2/${enc(collection)}/keys/rotate`, { method: "POST", body: { alg } })
  }
}

class SettingsResource {
  constructor(private client: Client) {}

  retrieve() {
    return this.client.fetch<Settings>("/api/settings")
  }
  update(body: DeepPartial<Settings>) {
    return this.client.fetch<Settings>("/api/settings", { method: "PATCH", body })
  }
  testS3(filesystem: "storage" | "backups" | "analytics") {
    return this.client.fetch("/api/settings/test/s3", { method: "POST", body: { filesystem } })
  }
  testEmail(body: { collection: string; email: string; template: string }) {
    return this.client.fetch("/api/settings/test/email", { method: "POST", body })
  }
  generateAppleClientSecret(body: { clientId: string; teamId: string; keyId: string; privateKey: string; duration: number }) {
    return this.client.fetch<{ secret: string }>("/api/settings/apple/generate-client-secret", { method: "POST", body })
  }
}

class Logs {
  constructor(private client: Client) {}

  list(query: ListParams = {}) {
    return this.client.fetch<ListResult<Log>>("/api/logs", { query })
  }
  retrieve(id: string) {
    return this.client.fetch<Log>(`/api/logs/${enc(id)}`)
  }
  stats(query: { filter?: string } = {}) {
    return this.client.fetch<{ date: string; total: number }[]>("/api/logs/stats", { query })
  }
  truncate() {
    return this.client.fetch("/api/logs", { method: "DELETE" })
  }
}

class Backups {
  constructor(
    private client: Client,
    private prefix = "/api/backups",
    private headers?: Record<string, string>
  ) {}

  list() {
    return this.client.fetch<Backup[]>(this.prefix)
  }
  create(name: string) {
    return this.client.fetch(this.prefix, { method: "POST", body: { name } })
  }
  upload(file: File) {
    const body = new FormData()
    body.set("file", file)
    return this.client.fetch(`${this.prefix}/upload`, { method: "POST", body, headers: this.headers })
  }
  restore(key: string) {
    return this.client.fetch(`${this.prefix}/${enc(key)}/restore`, { method: "POST", headers: this.headers })
  }
  delete(key: string) {
    return this.client.fetch(`${this.prefix}/${enc(key)}`, { method: "DELETE" })
  }
  downloadURL(key: string, token: string) {
    return this.client.buildURL(`${this.prefix}/${enc(key)}`, { token })
  }
}

class Crons {
  constructor(private client: Client) {}

  list() {
    return this.client.fetch<Cron[]>("/api/crons")
  }
  run(id: string) {
    return this.client.fetch(`/api/crons/${enc(id)}`, { method: "POST" })
  }
}

class Roles {
  constructor(private client: Client) {}

  list() {
    return this.client.fetch<{ items: Role[]; resources: PermissionResource[]; actions: string[] }>("/api/roles")
  }
  me() {
    return this.client.fetch<PermissionsInfo>("/api/permissions/me")
  }
  assignments(collection: string, record: string) {
    return this.client.fetch<any>("/api/roles/assignments", { query: { collection, record } })
  }
  setAssignments(collection: string, record: string, roles: string[]) {
    return this.client.fetch("/api/roles/assignments", { method: "PUT", body: { collection, record, roles } })
  }
}

class OAuth2Clients {
  constructor(private client: Client) {}

  rotateSecret(id: string) {
    return this.client.fetch<{ clientSecret: string }>(`/api/oauth2/clients/${enc(id)}/rotate-secret`, { method: "POST" })
  }
  apiKeys(id: string) {
    const path = `/api/oauth2/clients/${enc(id)}/api-keys`
    return {
      list: () => this.client.fetch<any>(path),
      create: (body: unknown) => this.client.fetch<any>(path, { method: "POST", body }),
      update: (keyId: string, body: unknown) => this.client.fetch<any>(`${path}/${enc(keyId)}`, { method: "PATCH", body }),
      rotateSecret: (keyId: string) => this.client.fetch<any>(`${path}/${enc(keyId)}/rotate-secret`, { method: "POST" }),
      delete: (keyId: string) => this.client.fetch(`${path}/${enc(keyId)}`, { method: "DELETE" }),
    }
  }
}

export type AgentToken = {
  id: string
  name: string
  /** Email of the staff member as whom the agent acts. */
  staff: string
  staffId: string
  tokenPrefix: string
  scopes: string[]
  expired: boolean
  expiresAt: string
  lastUsedAt: string
  created: string
}

/** Tokens of the MCP server (/api/mcp). */
class AgentTokens {
  constructor(private client: Client) {}

  list() {
    return this.client.fetch<AgentToken[]>("/api/agent-tokens")
  }
  create(body: { name: string; scopes: string[]; expiresIn: number }) {
    return this.client.fetch<{ agentToken: AgentToken; token: string }>("/api/agent-tokens", { method: "POST", body })
  }
  delete(id: string) {
    return this.client.fetch(`/api/agent-tokens/${enc(id)}`, { method: "DELETE" })
  }
}

class Analytics {
  constructor(private client: Client) {}

  private query<T>(name: string, body: unknown, signal?: AbortSignal) {
    return this.client.fetch<T>(`/api/analytics/query/${name}`, { method: "POST", body, signal })
  }
  info() {
    return this.client.fetch<AnalyticsInfo>("/api/analytics/info")
  }
  events(query: AnalyticsQuery & { limit?: number; beforeUUID?: string; distinctIds?: string[] }, signal?: AbortSignal) {
    return this.query<AnalyticsEvent[]>("events", query, signal)
  }
  trends(query: AnalyticsTrendsQuery, signal?: AbortSignal) {
    return this.query<AnalyticsTrends>("trends", query, signal)
  }
  top(query: AnalyticsQuery & { property: string; limit?: number }, signal?: AbortSignal) {
    return this.query<AnalyticsTopItem[]>("top", query, signal)
  }
  overview(query: AnalyticsQuery, signal?: AbortSignal) {
    return this.query<AnalyticsOverview>("overview", query, signal)
  }
  funnel(query: AnalyticsQuery & { steps: { event: string }[]; window?: number }, signal?: AbortSignal) {
    return this.query<AnalyticsFunnelStep[]>("funnel", query, signal)
  }
  properties() {
    return this.client.fetch<string[]>("/api/analytics/properties")
  }
  persons(query: ListParams = {}) {
    return this.client.fetch<ListResult<AnalyticsPerson>>("/api/analytics/persons", { query })
  }
  person(id: string) {
    return this.client.fetch<{ id: string; person: AnalyticsPerson | null; distinctIds: string[] }>(`/api/analytics/persons/${enc(id)}`)
  }
  truncate() {
    return this.client.fetch("/api/analytics/events", { method: "DELETE" })
  }
}

class GraphQL {
  constructor(private client: Client) {}

  collections() {
    return this.client.fetch<any>("/api/graphql/collections")
  }
  query(query: string, variables?: Record<string, unknown>) {
    return this.client.fetch<any>("/api/graphql", { method: "POST", body: { query, variables } })
  }
  schema() {
    return this.client.fetch<any>("/api/graphql/schema")
  }
  plan(body: unknown) {
    return this.client.fetch<any>("/api/graphql/schema/plan", { method: "POST", body })
  }
  apply(body: unknown) {
    return this.client.fetch<any>("/api/graphql/schema/apply", { method: "POST", body })
  }
}

class Files {
  constructor(private client: Client) {}

  token() {
    return this.client.fetch<{ token: string }>("/api/files/token", { method: "POST" }).then((r) => r.token)
  }
  url(record: Pick<RecordModel, "id" | "collectionId">, filename: string, query?: { thumb?: string; token?: string; download?: boolean }) {
    return this.client.buildURL(`/api/files/${enc(record.collectionId)}/${enc(record.id)}/${enc(filename)}`, query)
  }
}

export class Admin {
  collections: Collections
  settings: SettingsResource
  logs: Logs
  backups: Backups
  crons: Crons
  roles: Roles
  oauth2Clients: OAuth2Clients
  analytics: Analytics
  graphql: GraphQL
  files: Files
  applications: Applications
  llm: LLM
  webhooks: Webhooks
  website: Website
  agentTokens: AgentTokens

  constructor(private client: Client) {
    this.collections = new Collections(client)
    this.settings = new SettingsResource(client)
    this.logs = new Logs(client)
    this.backups = new Backups(client)
    this.crons = new Crons(client)
    this.roles = new Roles(client)
    this.oauth2Clients = new OAuth2Clients(client)
    this.analytics = new Analytics(client)
    this.graphql = new GraphQL(client)
    this.files = new Files(client)
    this.applications = new Applications(client)
    this.llm = new LLM(client)
    this.webhooks = new Webhooks(client)
    this.website = new Website(client)
    this.agentTokens = new AgentTokens(client)
  }

  records<T extends RecordModel = RecordModel>(collection: string) {
    return new Records<T>(this.client, collection)
  }

  sql(query: string) {
    return this.client.fetch<any>("/api/sql", { method: "POST", body: { query } })
  }

  endSession(id: string) {
    return this.client.fetch(`/api/sessions/${enc(id)}/end`, { method: "POST" })
  }

  health() {
    return this.client.fetch<{ message: string; data: Record<string, any> }>("/api/health")
  }

  installer(token: string) {
    const headers = { Authorization: token }
    return {
      create: (body: { email: string; password: string; passwordConfirm: string }) =>
        this.client.fetch<any>("/api/installer", { method: "POST", body, headers }),
      backups: new Backups(this.client, "/api/installer/backups", headers),
    }
  }
}
