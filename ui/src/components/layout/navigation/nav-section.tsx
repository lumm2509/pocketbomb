import { ChevronRight } from "lucide-react"
import { useId, useState } from "react"

import { cn } from "@/lib/utils"

import { NavItem } from "./nav-item"
import type { NavChild, NavSectionData } from "./types"

const storageKey = (id: string) => `pb_nav_collapsed_${id}`

export const NavSection = ({ section, active }: { section: NavSectionData; active?: NavChild }) => {
  const listId = useId()
  const [isCollapsed, setIsCollapsed] = useState(() => !!section.label && localStorage.getItem(storageKey(section.id)) === "1")
  // the current page is never hidden
  const items = isCollapsed
    ? section.items.filter((item) => item === active || item.items?.some((child) => child === active))
    : section.items

  const toggle = () => {
    if (isCollapsed) {
      localStorage.removeItem(storageKey(section.id))
    } else {
      localStorage.setItem(storageKey(section.id), "1")
    }
    setIsCollapsed(!isCollapsed)
  }

  return (
    <div>
      {section.label && (
        <button
          type="button"
          aria-expanded={!isCollapsed}
          aria-controls={listId}
          onClick={toggle}
          className="text-muted-foreground hover:text-foreground mb-0.5 flex h-6 w-full items-center gap-1 rounded-lg px-2 text-xs font-medium outline-none focus-visible:ring-2"
        >
          <span className="truncate">{section.label}</span>
          <ChevronRight className={cn("size-3 shrink-0 transition-transform", !isCollapsed && "rotate-90")} />
        </button>
      )}
      <ul id={listId} className="space-y-px">
        {items.map((item) => (
          <NavItem key={item.to} item={item} active={active} />
        ))}
      </ul>
    </div>
  )
}
