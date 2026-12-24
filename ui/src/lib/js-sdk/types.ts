export type ListResult<T> = {
  items: T[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
}

export type ListParams = {
  page?: number
  perPage?: number
  sort?: string
  filter?: string
  expand?: string
  fields?: string
  skipTotal?: boolean
}

export type RecordModel = {
  id: string
  collectionId: string
  collectionName: string
  expand?: Record<string, RecordModel | RecordModel[]>
  [key: string]: any
}

// Permissions
// -------------------------------------------------------------------

export type PermissionLevel = "read" | "write"
export type CollectionAction = "list" | "view" | "create" | "update" | "delete"

export type PermissionsValue = {
  collections: Record<string, CollectionAction[]>
  system: Record<string, PermissionLevel | "">
}

export type PermissionResource = {
  name: string
  label: string
  levels: PermissionLevel[]
  ownerOnlyLevels: PermissionLevel[]
  assignable: boolean
  applicationGrantable: boolean
  note?: string
}

export type PermissionsInfo = {
  kind: string
  owner: boolean
  roles: string[]
  permissions: PermissionsValue
  collections: string[]
  record?: RecordModel
  registry?: {
    resources: PermissionResource[]
    actions: CollectionAction[]
    systemCollections: Record<string, string>
  }
}

export type Role = {
  id: string
  name: string
  description: string
  permissions: PermissionsValue
  system: boolean
  owner: boolean
  created: string
  updated: string
}

export type RoleAssignments = { items?: Role[]; roles?: Role[]; [key: string]: any }

// Collections
// -------------------------------------------------------------------

export type FieldType =
  | "text"
  | "editor"
  | "number"
  | "bool"
  | "email"
  | "url"
  | "date"
  | "autodate"
  | "file"
  | "relation"
  | "select"
  | "json"
  | "geoPoint"
  | "password"

export type CollectionField = {
  id: string
  name: string
  type: FieldType
  system: boolean
  hidden: boolean
  presentable: boolean
  required?: boolean
  help?: string
  [key: string]: any
}

export type CollectionType = "base" | "auth" | "view"

export type Collection = {
  id: string
  name: string
  type: CollectionType
  system: boolean
  fields: CollectionField[]
  indexes: string[]
  listRule: string | null
  viewRule: string | null
  createRule: string | null
  updateRule: string | null
  deleteRule: string | null
  created: string
  updated: string
  viewQuery?: string
  [key: string]: any
}

export type OAuth2Provider = { name: string; displayName: string; logo: string }

// Settings
// -------------------------------------------------------------------

export type S3Settings = {
  enabled: boolean
  bucket: string
  region: string
  endpoint: string
  accessKey: string
  secret?: string
  forcePathStyle: boolean
}

export type AnalyticsProvider = "parquet" | "duckdb"

export type Settings = {
  meta: { appName: string; appURL: string; accentColor: string; senderName: string; senderAddress: string; hideControls: boolean }
  smtp: { enabled: boolean; host: string; port: number; username: string; password?: string; authMethod: string; tls: boolean; localName: string }
  s3: S3Settings
  backups: { cron: string; cronMaxKeep: number; s3: S3Settings }
  logs: { maxDays: number; minLevel: number; maxDataSize: number; logIP: boolean; logAuthId: boolean }
  batch: { enabled: boolean; maxRequests: number; timeout: number; maxBodySize: number }
  rateLimits: {
    enabled: boolean
    rules: { label: string; audience: string; duration: number; maxRequests: number }[]
    excludedIPs: string[]
  }
  trustedProxy: { headers: string[]; useLeftmostIP: boolean }
  superuserIPs: string[]
  oauth2Server: { defaultCollection: string }
  llm: {
    defaultProvider: string
    providers: LLMProviderConfig[]
    envProviders?: LLMProviderConfig[]
    profiles: LLMProfile[]
    logs: { enabled: boolean; storeContent: boolean; maxDays: number }
  }
  webhooks: {
    enabled: boolean
    maxAttempts: number
    retryBaseInterval: number
    retryMaxInterval: number
    timeout: number
    allowPrivateTargets: boolean
    maxDays: number
    autoDisableAfter: number
  }
  applications: { catalogs: ApplicationCatalogSource[] }
  graphql: { enabled: boolean; maxDepth: number; maxCost: number; maxPageSize: number }
  analytics: {
    enabled: boolean
    provider: AnalyticsProvider
    projectToken: string
    maxDays: number
    captureIP: boolean
    allowHistorical: boolean
    s3: S3Settings
  }
}

export type LLMProviderConfig = {
  name: string
  provider: string
  baseURL: string
  /** Write-only. */
  apiKey?: string
  hasApiKey?: boolean
  defaultModel: string
  models: string[]
  timeout: number
  enabled: boolean
}
export type LLMQuota = { requests: number; tokens: number; window: "" | "minute" | "hour" | "day" }
export type LLMProfile = {
  name: string
  provider: string
  model: string
  allowedModels: string[]
  systemPrompt: string
  maxTokens: number
  temperature: number | null
  allowClientOverrides: boolean
  rule: string | null
  quotas: { perUser: LLMQuota; perGuestIP: LLMQuota }
  storeContent: boolean | null
}
export type ApplicationCatalogSource = { name: string; url: string; publicKey: string }

// Logs
// -------------------------------------------------------------------

export type Log = { id: string; created: string; level: number; message: string; data: Record<string, any> }
export type Backup = { key: string; size: number; modified: string }
export type Cron = { id: string; expression: string }

// Analytics
// -------------------------------------------------------------------

export type AnalyticsInfo = {
  enabled: boolean
  provider: AnalyticsProvider
  projectToken: string
  maxDays: number
  duckdbAvailable: boolean
}

export type AnalyticsFilter = {
  property: string
  operator: "eq" | "neq" | "contains" | "not_contains" | "gt" | "lt" | "set" | "not_set"
  value?: string
}

export type AnalyticsQuery = { from?: string; to?: string; events?: string[]; filters?: AnalyticsFilter[] }
export type AnalyticsInterval = "minute" | "hour" | "day" | "week" | "month"
export type AnalyticsMetric = "total" | "users" | "sessions" | "sum" | "avg"

export type AnalyticsTrendsQuery = AnalyticsQuery & {
  interval: AnalyticsInterval
  timezone?: string
  metric?: AnalyticsMetric
  metricProperty?: string
  breakdown?: string
  limit?: number
}

export type AnalyticsTrends = {
  interval: AnalyticsInterval
  buckets: string[]
  series: { label: string; data: number[]; total: number }[]
}
export type AnalyticsTopItem = { value: string; events: number; users: number; last: string }
export type AnalyticsOverview = {
  events: number
  pageviews: number
  users: number
  sessions: number
  bounceRate: number
  avgSessionDuration: number
}
export type AnalyticsEvent = {
  uuid: string
  event: string
  distinctId: string
  sessionId: string
  timestamp: string
  receivedAt: string
  properties: Record<string, any>
}
export type AnalyticsFunnelStep = { event: string; users: number; conversion: number }
export type AnalyticsPerson = {
  id: string
  identified: boolean
  properties: Record<string, any>
  created: string
  updated: string
}
