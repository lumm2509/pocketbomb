import type { LucideIcon } from "lucide-react"

export type NavChild = {
  label: string
  to: string
  permission?: string
  /** Whether it repeats the link of another entry, i.e. it's never the active one. */
  isShortcut?: boolean
}

export type NavEntry = NavChild & {
  icon?: LucideIcon
  iconURL?: string
  /** Shown under the entry while it, or one of its children, is active. */
  items?: NavChild[]
  /** Link that opens in a new tab, displayed at the end of the row. */
  external?: { icon: LucideIcon; label: string; href: string }
  isMuted?: boolean
}

export type NavSectionData = {
  id: string
  /** Without a label the section is always expanded. */
  label?: string
  permission?: string
  items: NavEntry[]
}
