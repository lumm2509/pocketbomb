import { Link } from "react-router-dom"

import { cn } from "@/lib/utils"
import { useSidebar } from "@/providers/sidebar-provider"

import type { NavChild, NavEntry } from "./types"

const rowClassName = "flex h-7 items-center rounded-lg outline-none focus-visible:ring-2"

export const NavItem = ({ item, active }: { item: NavEntry; active?: NavChild }) => {
  const { setMobile } = useSidebar()
  const { icon: Icon, external } = item
  const activeIndex = item.items?.findIndex((child) => child === active) ?? -1
  const isActive = item === active
  const isOpen = isActive || activeIndex >= 0
  const hasItems = !!item.items?.length

  return (
    <li>
      <div className="group/item relative">
        <Link
          to={item.to}
          aria-current={isActive ? "page" : undefined}
          // on mobile the menu stays open to choose one of the children
          onClick={() => setMobile(hasItems)}
          className={cn(
            rowClassName,
            "gap-2.5 px-2 font-medium",
            isActive ? "bg-sidebar-active font-semibold" : "hover:bg-sidebar-active/60",
            item.isMuted && !isActive && "text-muted-foreground hover:text-foreground",
            external && "pr-9"
          )}
        >
          {item.iconURL ? (
            <img src={item.iconURL} alt="" className="size-4 shrink-0 rounded-sm" referrerPolicy="no-referrer" />
          ) : (
            Icon && <Icon className="size-4 shrink-0" strokeWidth={isOpen ? 2.4 : 2} />
          )}
          <span className="truncate">{item.label}</span>
        </Link>
        {external && (
          <a
            href={external.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={external.label}
            title={external.label}
            className="text-muted-foreground hover:text-foreground absolute top-0.5 right-1 grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 md:opacity-0 md:group-hover/item:opacity-100 md:focus-visible:opacity-100"
          >
            <external.icon className="size-4" />
          </a>
        )}
      </div>
      {isOpen && hasItems && (
        <ul className="mt-px mb-2 space-y-px">
          {item.items?.map((child, i) => (
            <li key={child.to} className="relative">
              <Link
                to={child.to}
                aria-current={i === activeIndex ? "page" : undefined}
                onClick={() => setMobile(false)}
                className={cn(
                  rowClassName,
                  "pr-2 pl-[34px]",
                  i === activeIndex
                    ? "bg-sidebar-active font-semibold"
                    : "text-muted-foreground hover:bg-sidebar-active/60 hover:text-foreground"
                )}
              >
                <span className="truncate">{child.label}</span>
              </Link>
              {/* line from the icon of the parent to the active child */}
              {i <= activeIndex && (
                <span
                  aria-hidden
                  className={cn(
                    "border-muted-foreground/50 pointer-events-none absolute -top-px left-[15.5px] border-l",
                    i === activeIndex ? "h-[15px] w-2.5 rounded-bl-md border-b" : "-bottom-px"
                  )}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
