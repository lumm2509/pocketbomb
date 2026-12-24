import { Blocks, ChevronRight, CirclePlus, LayoutGrid, Settings } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link, Outlet } from "react-router-dom"

import { useApplicationExtensions } from "@/hooks/api/applications"
import { useExtensions } from "@/providers/extension-provider"
import { usePermissions } from "@/providers/permissions-provider"

import { NavItem } from "../nav-item"
import { Shell } from "../shell"
import { useCoreRoutes } from "./use-core-routes"

export const MainLayout = () => (
  <Shell sidebar={<MainSidebar />}>
    <div className="p-4 pb-10">
      <Outlet />
    </div>
  </Shell>
)

const SidebarHeading = ({ label, to }: { label: string; to?: string }) => {
  const className = "flex items-center gap-1 px-2 pb-1 text-xs font-medium"

  return to ? (
    <Link to={to} className={`${className} hover:text-foreground`}>
      {label} <ChevronRight className="size-3" />
    </Link>
  ) : (
    <div className={className}>{label}</div>
  )
}

const MainSidebar = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const coreRoutes = useCoreRoutes()
  const extensions = useExtensions()
  const { data } = useApplicationExtensions()
  const apps = data?.filter((e) => e.type === "dashboard.navigation") ?? []

  return (
    <>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
        <div className="space-y-px">
          {coreRoutes.map((item) => (
            <NavItem key={item.to} {...item} />
          ))}
        </div>
        {extensions.length > 0 && (
          <div>
            <SidebarHeading label={t("Extensions")} />
            {extensions.map((e) => (
              <NavItem key={e.name} icon={Blocks} iconURL={e.iconURL} label={e.label} to={`/extensions/${e.name}`} />
            ))}
          </div>
        )}
        {permissions.can("applications") && (
          <div>
            <SidebarHeading label={t("Apps")} to="/applications" />
            {apps.map((e) => (
              <NavItem
                key={`${e.applicationHandle}/${e.handle}`}
                icon={LayoutGrid}
                iconURL={e.iconURL}
                label={e.label}
                to={`/apps/${encodeURIComponent(e.applicationHandle)}?extension=${encodeURIComponent(e.handle)}`}
              />
            ))}
            <Link
              to="/applications"
              className="text-muted-foreground hover:bg-sidebar-active/60 flex h-7 items-center gap-2.5 rounded-lg px-2"
            >
              <CirclePlus className="size-4" /> {t("Add")}
            </Link>
          </div>
        )}
      </nav>
      <div className="px-2.5 py-3">
        <NavItem icon={Settings} label={t("Settings")} to="/settings" />
      </div>
    </>
  )
}
