import type { TFunction } from "i18next"

import type { Collection, CollectionField, RecordModel } from "@/lib/js-sdk"

import { parseIndex, randomId, updateIndex } from "./indexes"

export const SUPERUSERS = "_superusers"

export const RULES = ["listRule", "viewRule", "createRule", "updateRule", "deleteRule"] as const

export const isMultiple = (field: CollectionField) =>
  ["select", "file", "relation"].includes(field.type) && (field.maxSelect ?? 1) > 1

/** Returns the names available in the filters and rules of a collection. */
export const filterCompletions = (collection: Pick<Collection, "fields" | "type">, collections: Collection[] = [], isRule = false) => {
  const names = (fields: CollectionField[], prefix: string, depth = 0): string[] =>
    fields
      .filter((f) => f.type !== "password" && f.name !== "tokenKey")
      .flatMap((f) => {
        const name = prefix + f.name
        const result = isMultiple(f) ? [name, `${name}:length`, `${name}:each`] : [name]
        if (f.type === "relation" && depth < 1) {
          const related = collections.find((c) => c.id === f.collectionId)
          result.push(...names(related?.fields ?? [], `${name}.`, depth + 1))
        }
        return result
      })

  const macros = ["@now", "@todayStart", "@todayEnd", "@monthStart", "@monthEnd", "@yearStart", "@yearEnd", "@yesterday", "@tomorrow"]
  const result = [...names(collection.fields, ""), ...macros, "true", "false", "null"]

  if (isRule) {
    const authFields = collections.filter((c) => c.type === "auth").flatMap((c) => names(c.fields, "@request.auth.", 1))
    result.push(
      "@request.method",
      "@request.context",
      "@request.query.",
      "@request.headers.",
      "@request.auth.collectionName",
      ...authFields,
      ...names(collection.fields, "@request.body.", 1).flatMap((n) => [n, `${n}:isset`, `${n}:changed`]),
      ...collections.flatMap((c) => names(c.fields, `@collection.${c.name}.`, 1))
    )
  }

  return [...new Set(result)]
}

/** Merges the system fields and indexes of the new type after changing it. */
export const applyScaffold = (collection: Collection, scaffold: Collection): Collection => {
  const custom = collection.fields.filter((f) => !f.system)
  const system = scaffold.fields.map((field) => ({ ...field, ...collection.fields.find((f) => f.system && f.name === field.name) }))
  const fields = [...system, ...custom]
  const names = new Set(fields.map((f) => f.name.toLowerCase()))

  return {
    ...scaffold,
    ...Object.fromEntries(["id", "name", ...RULES].map((key) => [key, collection[key]])),
    type: scaffold.type,
    viewQuery: scaffold.type === "view" ? collection.viewQuery || "" : undefined,
    fields: scaffold.type === "view" ? [] : fields,
    indexes:
      scaffold.type === "view"
        ? []
        : [
            ...collection.indexes.filter((idx) => parseIndex(idx)?.columns.every((c) => names.has(c.name.toLowerCase()))),
            ...scaffold.indexes,
          ],
  } as Collection
}

export const duplicateCollection = (collection: Collection): Partial<Collection> => {
  const name = `${collection.name}_duplicate`

  return {
    ...structuredClone(collection),
    id: "",
    name,
    system: false,
    created: "",
    updated: "",
    fields: collection.fields.map((field) => ({ ...field, id: "" })),
    indexes: collection.indexes.map((idx) =>
      updateIndex(idx, (index) => ({ indexName: `${index.indexName}_${randomId(3)}`, tableName: name }))
    ),
  }
}

/** Describes the changes that could lose data or affect the API access. */
export const describeChanges = (t: TFunction, before: Collection, after: Collection) => {
  const lines: string[] = []

  if (before.name !== after.name) {
    lines.push(t("Renamed collection {{from}} to {{to}}", { from: before.name, to: after.name }))
  }

  for (const field of before.type === "view" ? [] : before.fields) {
    const next = after.fields.find((f) => f.id === field.id)
    if (!next) {
      lines.push(t("Deleted field {{name}} (its data will be permanently lost)", { name: field.name }))
      continue
    }
    if (next.name !== field.name) {
      lines.push(t("Renamed field {{from}} to {{to}}", { from: field.name, to: next.name }))
    }
    if (isMultiple(field) && !isMultiple(next)) {
      lines.push(t("Field {{name}} will keep only the last of its multiple values", { name: next.name }))
    }
  }

  for (const rule of [...RULES, "authRule", "manageRule"]) {
    if (before[rule] !== undefined && after[rule] !== undefined && before[rule] !== after[rule]) {
      lines.push(t("Changed {{rule}} to: {{value}}", { rule, value: after[rule] === null ? t("Superusers only") : after[rule] || t("Public") }))
    }
  }

  const host = (url: string) => {
    try {
      return new URL(url).host
    } catch {
      return ""
    }
  }
  for (const provider of after.oauth2?.providers ?? []) {
    const old = before.oauth2?.providers?.find((p: any) => p.name === provider.name)
    if (provider.name.startsWith("oidc") && old && host(old.authURL) !== host(provider.authURL)) {
      lines.push(t("Changed the host of the {{name}} provider: review the existing _externalAuths records", { name: provider.name }))
    }
  }

  return lines
}

const summaryFields = ["title", "name", "slug", "email", "username", "nickname", "displayName", "label", "subject", "key", "heading"]

const stripHTML = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? ""

const summaryValue = (field: CollectionField, value: any): string => {
  if (value === null || value === undefined || value === "") {
    return ""
  }
  if (field.type === "editor") {
    return stripHTML(String(value))
  }
  if (field.type === "geoPoint") {
    return `${value.lat}, ${value.lon}`
  }
  return Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)
}

/** Short text that identifies a record (from its presentable fields). */
export const recordSummary = (record: RecordModel, collection?: Collection, collections: Collection[] = []): string => {
  const presentable = collection?.fields.filter((f) => f.presentable && !f.hidden) ?? []
  const values = presentable.map((field) => {
    if (field.type === "relation") {
      const related = collections.find((c) => c.id === field.collectionId)
      const expanded = [record.expand?.[field.name] ?? []].flat() as RecordModel[]
      return expanded.map((r) => recordSummary(r, related)).join(", ")
    }
    return summaryValue(field, record[field.name])
  })

  const text =
    values.filter(Boolean).join(" · ") || summaryFields.map((name) => record[name]).find((v) => typeof v === "string" && v) || record.id

  return text.length > 100 ? `${text.slice(0, 100)}…` : text
}

/** Converts a search term into a filter (the terms with an operator are used as they are). */
export const searchFilter = (term: string, fields: string[]) => {
  const value = term.trim()
  if (!value || /[=~><]/.test(value)) {
    return value
  }
  const quoted = JSON.stringify(value.replace(/^["']|["']$/g, ""))
  return fields.map((name) => `${name} ?~ ${quoted}`).join(" || ")
}

export const searchableFields = (collection: Collection) =>
  collection.fields.filter((f) => !["password", "geoPoint", "autodate", "date", "bool"].includes(f.type) && !f.hidden).map((f) => f.name)
