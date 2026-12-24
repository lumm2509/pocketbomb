export type IndexColumn = { name: string; collate?: string; sort?: string }

export type ParsedIndex = {
  unique: boolean
  optional: boolean
  schemaName: string
  indexName: string
  tableName: string
  columns: IndexColumn[]
  where: string
}

const unquote = (value: string) => value.trim().replace(/^["'`[{]|["'`\]}]$/g, "")

export const randomId = (length = 10) => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => alphabet[b % alphabet.length]).join("")
}

/** Parses a CREATE INDEX statement (returns null if invalid). */
export const parseIndex = (raw: string): ParsedIndex | null => {
  const match =
    /^\s*create\s+(unique\s+)?\s*index\s*(if\s+not\s+exists\s+)?(\S*)\s+on\s+(\S*?)\s*\(([\s\S]*)\)(?:\s*where\s+([\s\S]*?))?\s*;?\s*$/i.exec(raw)
  if (!match) {
    return null
  }

  // split by the top level commas
  const parts: string[] = [""]
  let depth = 0
  for (const char of match[5]) {
    depth += char === "(" ? 1 : char === ")" ? -1 : 0
    if (char === "," && depth === 0) {
      parts.push("")
    } else {
      parts[parts.length - 1] += char
    }
  }

  const name = match[3].split(".")
  return {
    unique: !!match[1],
    optional: !!match[2],
    schemaName: name.length === 2 ? unquote(name[0]) : "",
    indexName: unquote(name.at(-1) ?? ""),
    tableName: unquote(match[4]),
    columns: parts
      .map((part) => {
        const column = /^([\s\S]+?)(?:\s+collate\s+(\w+))?(?:\s+(asc|desc))?$/i.exec(part.trim())
        return { name: unquote(column?.[1] ?? ""), collate: column?.[2] ?? "", sort: column?.[3]?.toUpperCase() ?? "" }
      })
      .filter((column) => column.name),
    where: match[6]?.trim() ?? "",
  }
}

export const buildIndex = (index: ParsedIndex) => {
  const columns = index.columns.map(
    ({ name, collate, sort }) =>
      (/[(\s]/.test(name) ? name : `\`${name}\``) + (collate ? ` COLLATE ${collate}` : "") + (sort ? ` ${sort}` : "")
  )

  return [
    "CREATE",
    index.unique && "UNIQUE",
    "INDEX",
    index.optional && "IF NOT EXISTS",
    (index.schemaName ? `\`${index.schemaName}\`.` : "") + `\`${index.indexName || `idx_${randomId()}`}\``,
    `ON \`${index.tableName}\``,
    columns.length > 1 ? `(\n  ${columns.join(",\n  ")}\n)` : `(${columns.join("")})`,
    index.where && `WHERE ${index.where}`,
  ]
    .filter(Boolean)
    .join(" ")
}

/** Updates an index (the statements that can't be parsed are returned as they are). */
export const updateIndex = (raw: string, update: (index: ParsedIndex) => Partial<ParsedIndex>) => {
  const parsed = parseIndex(raw)
  return parsed ? buildIndex({ ...parsed, ...update(parsed) }) : raw
}

export const renameIndexColumn = (raw: string, from: string, to: string) =>
  parseIndex(raw)?.columns.some((c) => c.name.toLowerCase() === from.toLowerCase())
    ? updateIndex(raw, (index) => ({
        columns: index.columns.map((c) => (c.name.toLowerCase() === from.toLowerCase() ? { ...c, name: to } : c)),
      }))
    : raw
