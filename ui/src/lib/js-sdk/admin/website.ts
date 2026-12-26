import type { Client } from "../client"

export type WebsiteFile = {
  path: string
  hash: string
  /** Empty for the images and fonts. */
  content: string
  size: number
  isBinary: boolean
  /** Whether it's the unchanged file of the default theme. */
  isDefault: boolean
  /** Whether deleting it restores the file of the default theme. */
  hasDefault: boolean
  isContent: boolean
}

export type WebsiteTheme = { id: string; name: string; base: string; published: boolean; created: string; updated: string }

export type WebsiteSettingType =
  | "header"
  | "text"
  | "textarea"
  | "richtext"
  | "url"
  | "image"
  | "video"
  | "color"
  | "number"
  | "range"
  | "checkbox"
  | "select"
  | "alignment"
  | "collection"
  | "public_key"
  | "records"

export type WebsiteSetting = {
  type: WebsiteSettingType
  id: string
  label: string
  info?: string
  default?: unknown
  options?: { value: string; label: string }[]
  min?: number
  max?: number
  step?: number
  unit?: string
  placeholder?: string
  visible_if?: Record<string, unknown>
}

/** Section or block instance. */
export type WebsiteNode = {
  type: string
  /** Label shown in the editor instead of the schema name. */
  name?: string
  settings?: Record<string, unknown>
  blocks?: Record<string, WebsiteNode>
  order?: string[]
  disabled?: boolean
}

export type WebsitePreset = Omit<WebsiteNode, "type" | "name" | "disabled"> & {
  name: string
  category?: string
  /** Whether it makes sense only in the pages of the records. */
  record?: boolean
}

export type WebsiteSchema = {
  name: string
  settings: WebsiteSetting[]
  blocks: string[]
  icon?: string
  /** Id of the "records" setting for which the nested blocks are repeated. */
  repeat?: string
  presets?: WebsitePreset[]
}

/** Content of the templates/*.json and groups/*.json files. */
export type WebsiteTemplate = {
  route?: string
  source?: { collection: string; filter?: string; expand?: string }
  title?: string
  description?: string
  layout?: string
  sections: Record<string, WebsiteNode>
  order: string[]
}

/** Liquid tag that isn't a standard one. */
export type WebsiteTag = {
  name: string
  description: string
  argument?: string
  options?: { name: string; description?: string; required?: boolean }[]
  hasBody?: boolean
}

export type WebsiteInfo = {
  tags: WebsiteTag[]
  theme: WebsiteTheme
  /** Set if the saved files aren't valid. */
  error: string
  files: WebsiteFile[]
  templates: { name: string; path: string }[]
  sections: Record<string, WebsiteSchema>
  blocks: Record<string, WebsiteSchema>
  settingsSchema: WebsiteSetting[] | null
  canEditCode: boolean
  hasAI: boolean
  /** Collection of the website visitors (empty if they can't be previewed). */
  authCollection: string
}

export type WebsiteMedia = { id: string; title: string; type: string; size: number; url: string; created: string }

export type WebsiteVersion = { id: string; changed: string[]; created: string }

export type WebsiteBuild = { warnings: string[] }

/** Changed files (null to delete them or to restore the default ones). */
export type WebsiteChanges = Record<string, string | null>

const enc = encodeURIComponent
const themePath = (theme: string, path = "") => `/api/website/themes/${enc(theme)}${path}`

/** The theme arguments are the id of a theme or "published". */
export class Website {
  constructor(private client: Client) {}

  themes() {
    return this.client.fetch<WebsiteTheme[]>("/api/website/themes")
  }
  /** Copies a theme (an empty source for the default one). */
  createTheme(name: string, source = "") {
    return this.client.fetch<WebsiteTheme>("/api/website/themes", { method: "POST", body: { name, source } })
  }
  importTheme(file: File) {
    const body = new FormData()
    body.append("file", file)
    return this.client.fetch<{ theme: WebsiteTheme; ignored: string[] }>("/api/website/themes/import", { method: "POST", body })
  }
  exportTheme(theme: string) {
    return this.client.fetchResponse(themePath(theme, "/export")).then((r) => r.blob())
  }
  renameTheme(theme: string, name: string) {
    return this.client.fetch(themePath(theme), { method: "PATCH", body: { name } })
  }
  deleteTheme(theme: string) {
    return this.client.fetch(themePath(theme), { method: "DELETE" })
  }
  publishTheme(theme: string) {
    return this.client.fetch<WebsiteBuild>(themePath(theme, "/publish"), { method: "POST" })
  }

  info(theme: string) {
    return this.client.fetch<WebsiteInfo>(themePath(theme))
  }
  /** Fails with 409 if the current hash of a changed file isn't the expected one. */
  save(theme: string, files: WebsiteChanges, expected?: Record<string, string>) {
    return this.client.fetch<WebsiteBuild>(themePath(theme, "/files"), { method: "PATCH", body: { files, expected } })
  }
  validate(theme: string, files: WebsiteChanges, signal?: AbortSignal) {
    return this.client.fetch<{ error: string }>(themePath(theme, "/validate"), { method: "POST", body: { files }, signal })
  }
  /** Compiles a page (the home one by default) with the unsaved changes, as a guest or as one of the visitors. */
  preview(theme: string, template = "", files: WebsiteChanges = {}, recordId = "", userId = "") {
    return this.client.fetch<{ url: string }>(themePath(theme, "/preview"), { method: "POST", body: { template, files, recordId, userId } })
  }
  /** Returns the changes made by the assistant (nothing is stored). */
  ai(theme: string, body: { prompt: string; template: string; files: WebsiteChanges; selected?: string; history?: string[] }, signal?: AbortSignal) {
    return this.client.fetch<{ message: string; files: WebsiteChanges }>(themePath(theme, "/ai"), { method: "POST", body, signal })
  }
  versions(theme: string) {
    return this.client.fetch<WebsiteVersion[]>(themePath(theme, "/versions"))
  }
  restore(theme: string, id: string) {
    return this.client.fetch<WebsiteBuild>(themePath(theme, `/versions/${enc(id)}/restore`), { method: "POST" })
  }

  media(query: { search?: string; page?: number } = {}) {
    return this.client.fetch<{ items: WebsiteMedia[]; hasMore: boolean }>("/api/website/media", { query })
  }
  uploadMedia(file: File) {
    const body = new FormData()
    body.append("file", file)
    return this.client.fetch<WebsiteMedia>("/api/website/media", { method: "POST", body })
  }
  deleteMedia(id: string) {
    return this.client.fetch(`/api/website/media/${encodeURIComponent(id)}`, { method: "DELETE" })
  }
}
