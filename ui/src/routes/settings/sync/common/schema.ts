import type { Collection } from "@/lib/js-sdk"

/** Removes the data that depends on the environment. */
export const cleanCollection = (collection: Collection): Collection => {
  const result = structuredClone(collection) as Record<string, any>
  delete result.created
  delete result.updated
  if (result.oauth2) {
    delete result.oauth2.providers
  }
  return result as Collection
}

const uniqueById = <T extends { id: string }>(items: T[]) => [...new Map(items.map((item) => [item.id, item])).values()]

/** Parses an exported schema (undefined if it isn't valid). */
export const parseSchema = (text: string): Collection[] | undefined => {
  try {
    const parsed = JSON.parse(text)
    if (!Array.isArray(parsed) || !parsed.length || parsed.some((c) => !c?.id || !c.name)) {
      return undefined
    }
    return uniqueById(parsed as Collection[]).map((c) => {
      const { created: _, updated: __, ...collection } = c
      return { ...collection, ...(Array.isArray(c.fields) && { fields: uniqueById(c.fields) }) } as Collection
    })
  } catch {
    return undefined
  }
}

/** Uses the ids of the current collections and fields with the same names. */
export const matchIds = (imported: Collection[], current: Collection[]): Collection[] => {
  const result = structuredClone(imported)

  for (const collection of result) {
    const existing = current.find((c) => c.id === collection.id) ?? current.find((c) => c.name === collection.name)
    if (!existing) {
      continue
    }

    const oldId = collection.id
    collection.id = existing.id
    for (const field of collection.fields ?? []) {
      if (!existing.fields.some((f) => f.id === field.id)) {
        field.id = existing.fields.find((f) => f.name === field.name)?.id ?? field.id
      }
    }

    if (oldId !== existing.id) {
      for (const other of result) {
        for (const field of other.fields ?? []) {
          if (field.collectionId === oldId) {
            field.collectionId = existing.id
          }
        }
      }
      // the name of the indexes could contain the id of the collection
      collection.indexes = collection.indexes?.map((index) =>
        index.replace(/create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?\S+\s+on/i, (head) => head.replace(oldId, existing.id))
      )
    }
  }

  return result
}

const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(stable)
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)])
    )
  }
  return value
}

const isEqual = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b))

/** Changes of the import. */
export const compareSchemas = (current: Collection[], imported: Collection[], deleteMissing: boolean) => ({
  added: imported.filter((c) => !current.some((old) => old.id === c.id)),
  updated: imported.flatMap((c) => {
    const before = current.find((old) => old.id === c.id)
    if (!before) {
      return []
    }
    const fields = c.fields ?? before.fields
    const after = {
      ...before,
      ...c,
      fields: deleteMissing ? fields : [...before.fields.map((f) => fields.find((n) => n.id === f.id) ?? f), ...fields.filter((f) => !before.fields.some((o) => o.id === f.id))],
    } as Collection
    return isEqual(before, after) ? [] : [{ before, after }]
  }),
  deleted: deleteMissing ? current.filter((c) => !c.system && !imported.some((n) => n.id === c.id)) : [],
})
