import { isMultiple } from "@/lib/collections"
import type { Collection, CollectionField, RecordModel } from "@/lib/js-sdk"

/** Raised when the content of a JSON field can't be parsed. */
export class InvalidJSONError extends Error {
  constructor(
    readonly field: string,
    message: string
  ) {
    super(message)
  }
}

const emptyValue = (field: CollectionField) => {
  switch (field.type) {
    case "bool":
      return false
    case "number":
      return null
    case "geoPoint":
      return { lat: 0, lon: 0 }
    case "file":
      return []
    case "select":
    case "relation":
      return isMultiple(field) ? [] : ""
    default:
      return ""
  }
}

export const toFormValues = (collection: Collection, record: Record<string, any> = {}) => {
  const values: Record<string, any> = {}

  for (const field of collection.fields) {
    if (field.type === "autodate" || field.name === "tokenKey") {
      continue
    }
    const value = record[field.name]
    if (field.type === "json") {
      values[field.name] = value === null || value === undefined ? "" : JSON.stringify(value, null, 2)
    } else if (field.type === "file") {
      values[field.name] = [value ?? []].flat().filter(Boolean)
    } else {
      values[field.name] = value ?? emptyValue(field)
    }
  }
  if (collection.type === "auth") {
    values.password = ""
    values.passwordConfirm = ""
  }

  return values
}

/** Returns the body with the changed values (as multipart only if there are new files). */
export const toPayload = (collection: Collection, values: Record<string, any>, record?: RecordModel) => {
  const initial = toFormValues(collection, record)
  const body: Record<string, any> = {}
  const files: [string, File][] = []

  for (const field of collection.fields) {
    if (!(field.name in values) || (field.name === "id" && (record || !values.id))) {
      continue
    }
    const value = values[field.name]
    if (record && JSON.stringify(value) === JSON.stringify(initial[field.name]) && ![value].flat().some((v) => v instanceof File)) {
      continue
    }

    if (field.type === "json") {
      const text = String(value).trim()
      try {
        const parsed = text === "" ? null : JSON.parse(text)
        // the plain strings are sent quoted to not be parsed twice
        body[field.name] = typeof parsed === "string" ? JSON.stringify(parsed) : parsed
      } catch (error) {
        throw new InvalidJSONError(field.name, (error as Error).message)
      }
    } else if (field.type === "file") {
      body[field.name] = value.filter((v: unknown) => typeof v === "string")
      files.push(...value.filter((v: unknown) => v instanceof File).map((file: File) => [field.name, file] as [string, File]))
    } else if (field.type !== "password") {
      body[field.name] = value
    }
  }

  if (collection.type === "auth" && values.password) {
    body.password = values.password
    body.passwordConfirm = values.passwordConfirm
  }

  if (!files.length) {
    return body
  }

  const form = new FormData()
  form.set("@jsonPayload", JSON.stringify(body))
  for (const [name, file] of files) {
    form.append(`${name}+`, file)
  }

  return form
}
