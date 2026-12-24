/** Escapes and quotes a filter expression value. */
export const filterValue = (value: unknown): string => {
  if (value === null || value === undefined) {
    return "null"
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (value instanceof Date) {
    return `'${value.toISOString().replace("T", " ")}'`
  }
  return `'${String(value).replace(/\\(?=')/g, "\\\\").replace(/'/g, "\\'")}'`
}

/** Joins the non-empty filter expressions. */
export const joinFilters = (...filters: (string | undefined | null | false)[]) => {
  const parts = filters.filter((f): f is string => !!f && !!f.trim())
  return parts.length > 1 ? parts.map((f) => `(${f})`).join(" && ") : (parts[0] ?? "")
}
