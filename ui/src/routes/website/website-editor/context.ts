import { createContext, useContext } from "react"

import type { WebsiteInfo } from "@/lib/js-sdk"

/** Template of the current theme with its route (also if it isn't saved yet). */
export type Page = { name: string; route: string; collection?: string }

export type EditorContextValue = {
  info: WebsiteInfo
  pages: Page[]
  readOnly: boolean
}

export const EditorContext = createContext<EditorContextValue | null>(null)

export const useEditor = () => useContext(EditorContext)!

export const recordTitle = (record: Record<string, any>): string =>
  String(record.name || record.title || record.label || record.username || record.id)

/** Path of the page of a record, e.g. "/products/{handle}" -> "/products/red-shirt". */
export const recordPath = (route: string, record: Record<string, any>) =>
  route.replace(/\{(\w+)\}/g, (_, field: string) => encodeURIComponent(String(record[field] ?? "")))
