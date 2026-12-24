import type { LucideIcon } from "lucide-react"
import { NavLink, useLocation } from "react-router-dom"

import { cn } from "@/lib/utils"
import { useSidebar } from "@/providers/sidebar-provider"

export type INavItem = {
  icon?: LucideIcon
  iconURL?: string
  label: string
  to: string
  permission?: string
  end?: boolean
  items?: Pick<INavItem, "label" | "to" | "permission">[]
}

const isWithin = (pathname: string, to: string) => pathname === to || pathname.startsWith(to + "/")

export const NavItem = ({ icon: Icon, iconURL, label, to, items, end }: INavItem) => {
  const { pathname, search } = useLocation()
  const { setMobile } = useSidebar()
  const activeItem = items?.find((item) => isWithin(pathname, item.to.split("?")[0]))
  const isOpen = end ? pathname + search === to || pathname === to : isWithin(pathname, to.split("?")[0]) || !!activeItem

  return (
    <div>
      <NavLink
        to={to}
        end={end}
        onClick={() => setMobile(false)}
        className={cn(
          "flex h-7 items-center gap-2.5 rounded-lg px-2 font-medium outline-none focus-visible:ring-2",
          isOpen && !activeItem ? "bg-sidebar-active font-semibold" : "hover:bg-sidebar-active/60"
        )}
      >
        {iconURL ? (
          <img src={iconURL} alt="" className="size-4 shrink-0 rounded-sm" referrerPolicy="no-referrer" />
        ) : (
          Icon && <Icon className="size-4 shrink-0" strokeWidth={isOpen ? 2.4 : 2} />
        )}
        <span className="truncate">{label}</span>
      </NavLink>
      {isOpen && !!items?.length && (
        <ul className="mt-0.5 mb-2">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                onClick={() => setMobile(false)}
                className={cn(
                  "flex h-7 items-center rounded-lg pr-2 pl-[34px] outline-none focus-visible:ring-2",
                  item === activeItem
                    ? "bg-sidebar-active font-semibold"
                    : "text-muted-foreground hover:bg-sidebar-active/60 hover:text-foreground"
                )}
              >
                <span className="truncate">{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
