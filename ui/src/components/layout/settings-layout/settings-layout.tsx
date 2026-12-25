import { Search, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSettings } from "@/hooks/api/settings"
import { sdk } from "@/lib/client"
import { cn } from "@/lib/utils"

import { Shell } from "../shell"
import { initials } from "../user-menu"
import { useSettingsRoutes } from "./use-settings-routes"

/** Full page settings: navigation card + content, each one with its own scroll (except on mobile). */
export const SettingsLayout = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const content = useRef<HTMLDivElement>(null)
  // not the whole path because the modals are child routes
  const page = useLocation().pathname.split("/")[2]

  useEffect(() => {
    content.current?.scrollTo(0, 0)
  }, [page])

  return (
    <Shell>
      <Button
        variant="secondary"
        size="icon"
        className="absolute top-3 right-5 z-10"
        aria-label={t("Close settings")}
        onClick={() => navigate("/")}
      >
        <X />
      </Button>
      <div className="md:flex md:h-full md:pl-[max(1rem,calc((100%-1080px)/2))]">
        <div className="p-4 pt-6 md:flex md:w-72 md:shrink-0 md:flex-col md:px-0">
          <SettingsNav />
        </div>
        {/* it reaches the edge of the window, so that the scrollbar isn't next to the forms */}
        <div ref={content} className="min-w-0 md:flex-1 md:overflow-y-auto">
          <div className="max-w-[776px] p-4 pb-16 md:pt-6 md:pr-14 md:pl-6">
            <Outlet />
          </div>
        </div>
      </div>
    </Shell>
  )
}

const SettingsNav = () => {
  const { t } = useTranslation()
  const { settings } = useSettings()
  const [search, setSearch] = useState("")
  const groups = useSettingsRoutes()
  const appName = settings?.meta.appName || "PocketBomb"
  const email = sdk.authStore.record?.email ?? ""
  const term = search.trim().toLowerCase()

  return (
    <aside className="bg-card shadow-card flex min-h-0 flex-col overflow-hidden rounded-xl">
      <div className="bg-muted flex shrink-0 items-center gap-2.5 border-b p-3">
        <Avatar className="size-7 rounded-lg">
          <AvatarFallback className="rounded-lg bg-teal-300 text-[11px] font-semibold text-teal-950">{initials(appName)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="truncate font-semibold">{appName}</div>
          <div className="text-muted-foreground truncate text-xs">{settings?.meta.appURL}</div>
        </div>
      </div>
      <div className="flex min-h-0 flex-col p-3">
        <div className="relative mb-3 shrink-0">
          <Search className="text-muted-foreground absolute top-2 left-2.5 size-4" />
          <Input className="pl-8" placeholder={t("Search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <nav className="max-h-[40vh] min-h-0 space-y-3 overflow-y-auto md:max-h-none">
          {groups.map((group) => {
            const items = group.items.filter((item) => item.label.toLowerCase().includes(term))
            return (
              items.length > 0 && (
                <div key={group.label}>
                  <div className="text-muted-foreground px-2 pb-1 text-xs">{group.label}</div>
                  {items.map(({ icon: Icon, label, to }) => (
                    <NavLink
                      key={to}
                      to={to}
                      className={({ isActive }) =>
                        cn("flex h-8 items-center gap-2.5 rounded-lg px-2 font-medium", isActive ? "bg-accent" : "hover:bg-muted")
                      }
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </NavLink>
                  ))}
                </div>
              )
            )
          })}
        </nav>
      </div>
      <div className="flex shrink-0 items-center gap-2.5 border-t p-3">
        <Avatar className="size-6 rounded-md">
          <AvatarFallback className="rounded-md bg-lime-400 text-[10px] font-semibold text-lime-950">{initials(email)}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 truncate">{email}</span>
      </div>
    </aside>
  )
}
