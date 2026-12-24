import { Search, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { NavLink, Outlet, useNavigate } from "react-router-dom"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSettings } from "@/hooks/api/settings"
import { sdk } from "@/lib/client"
import { cn } from "@/lib/utils"

import { Shell } from "../shell"
import { initials } from "../user-menu"
import { useSettingsRoutes } from "./use-settings-routes"

/** Full page settings: navigation card + content. */
export const SettingsLayout = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <Shell>
      <Button
        variant="secondary"
        size="icon"
        className="absolute top-3 right-3 z-10"
        aria-label={t("Close settings")}
        onClick={() => navigate("/")}
      >
        <X />
      </Button>
      <div className="mx-auto grid max-w-[1080px] items-start gap-6 p-4 pt-6 pb-16 md:grid-cols-[288px_minmax(0,1fr)] md:pr-14">
        <SettingsNav />
        <div className="min-w-0">
          <Outlet />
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
    <aside className="bg-card shadow-card overflow-hidden rounded-xl md:sticky md:top-6">
      <div className="bg-muted flex items-center gap-2.5 border-b p-3">
        <Avatar className="size-7 rounded-lg">
          <AvatarFallback className="rounded-lg bg-teal-300 text-[11px] font-semibold text-teal-950">{initials(appName)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="truncate font-semibold">{appName}</div>
          <div className="text-muted-foreground truncate text-xs">{settings?.meta.appURL}</div>
        </div>
      </div>
      <div className="p-3">
        <div className="relative mb-3">
          <Search className="text-muted-foreground absolute top-2 left-2.5 size-4" />
          <Input className="pl-8" placeholder={t("Search")} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <nav className="max-h-[40vh] space-y-3 overflow-y-auto md:max-h-[calc(100vh-280px)]">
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
      <div className="flex items-center gap-2.5 border-t p-3">
        <Avatar className="size-6 rounded-md">
          <AvatarFallback className="rounded-md bg-lime-400 text-[10px] font-semibold text-lime-950">{initials(email)}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 truncate">{email}</span>
      </div>
    </aside>
  )
}
