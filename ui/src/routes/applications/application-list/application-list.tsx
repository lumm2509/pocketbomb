import { ArrowUpCircle, Blocks, Plus, RefreshCw, Search, Settings2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { EmptyState } from "@/components/common/empty-state"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationCatalog, useApplications, useRefreshCatalog } from "@/hooks/api/applications"
import { toastError } from "@/lib/form-helpers"
import type { Application } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { ApplicationIcon } from "../common/application-icon"

export const ApplicationList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { data, isPending, error } = useApplications()
  const catalog = useApplicationCatalog()
  const refresh = useRefreshCatalog()
  const [search, setSearch] = useState("")

  if (error) {
    throw error
  }

  const matches = (item: { name: string; handle: string; description?: string; developerName?: string; developer?: { name: string } }) =>
    [item.name, item.handle, item.description, item.developerName, item.developer?.name].join(" ").toLowerCase().includes(search.trim().toLowerCase())

  const apps = data?.items.filter(matches) ?? []
  const installed = apps.filter((a) => a.installation)
  const available = apps.filter((a) => !a.installation)
  const catalogItems = catalog.data?.items.filter((item) => matches(item) && !item.installed) ?? []
  const failedSources = catalog.data?.sources.filter((s) => s.error) ?? []
  const hasSources = !!catalog.data?.sources.length
  const canWrite = permissions.can("applications", "write")

  const updateOf = (app: Application) => catalog.data?.items.find((i) => i.applicationId === app.id && i.updateAvailable)

  const createButton = canWrite && (
    <Button asChild>
      <Link to="/applications/create">
        <Plus /> {t("Create app")}
      </Link>
    </Button>
  )

  return (
    <SingleColumnPage
      title={t("Apps")}
      icon={Blocks}
      actions={
        <>
          <ActionMenu
            groups={[
              {
                actions: [
                  hasSources && { icon: <RefreshCw />, label: t("Refresh the catalogs"), onClick: () => refresh.mutate(undefined, { onError: toastError }) },
                  permissions.can("settings") && { icon: <Settings2 />, label: t("App catalogs"), to: "/settings/catalogs" },
                ],
              },
            ]}
          />
          {createButton}
        </>
      }
    >
      {isPending && <Skeleton className="h-64" />}
      {data && !data.items.length && !hasSources && (
        <Section>
          <EmptyState
            icon={Blocks}
            title={t("Extend your backend with apps")}
            description={t("The apps have their own credentials and permissions, and can add pages and actions to this dashboard.")}
          >
            {createButton}
            {permissions.can("settings") && (
              <Button variant="outline" asChild>
                <Link to="/settings/catalogs">{t("Add a catalog")}</Link>
              </Button>
            )}
          </EmptyState>
        </Section>
      )}
      {data && (data.items.length > 0 || hasSources) && (
        <>
          <div className="relative">
            <Search className="text-muted-foreground absolute top-2 left-3 size-4" />
            <Input className="bg-card pl-9" placeholder={t("Search apps")} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Section>
            <SectionHeader title={t("Installed")} />
            {installed.length ? (
              <div className="divide-y border-t">
                {installed.map((app) => (
                  <Link key={app.id} to={`/applications/${app.handle}`} className="hover:bg-muted flex items-center gap-3 px-4 py-3">
                    <ApplicationIcon url={app.iconURL} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{app.name}</div>
                      <div className="text-muted-foreground truncate text-xs">
                        v{app.installation.version} {app.developerName && `· ${app.developerName}`}
                      </div>
                    </div>
                    {updateOf(app) && (
                      <StatusBadge color="info">
                        <ArrowUpCircle /> {t("Update available")}
                      </StatusBadge>
                    )}
                    <StatusBadge color={app.installation.status === "active" ? "success" : "warning"}>{app.installation.status}</StatusBadge>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground px-4 pb-6">{search ? t("No results") : t("There are no installed apps yet.")}</p>
            )}
          </Section>
          {available.length > 0 && (
            <Section>
              <SectionHeader title={t("Not installed")} description={t("Custom apps ready to be installed.")} />
              <div className="divide-y border-t">
                {available.map((app) => (
                  <Link key={app.id} to={`/applications/${app.handle}`} className="hover:bg-muted flex items-center gap-3 px-4 py-3">
                    <ApplicationIcon url={app.iconURL} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{app.name}</div>
                      <div className="text-muted-foreground truncate text-xs">{app.description || app.handle}</div>
                    </div>
                    <span className="text-muted-foreground text-xs">v{app.latestVersion?.version}</span>
                  </Link>
                ))}
              </div>
            </Section>
          )}
          {hasSources && (
            <div className={cn("space-y-3", refresh.isPending && "opacity-60")}>
              <h2 className="pt-2 font-semibold">{t("Catalog")}</h2>
              {failedSources.map((s) => (
                <Callout key={s.name} variant="warning">
                  {s.name}: {s.error}
                </Callout>
              ))}
              {!catalogItems.length && <p className="text-muted-foreground">{t("There are no more apps in the catalogs.")}</p>}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {catalogItems.map((item) => (
                  <Link
                    key={`${item.source}/${item.handle}`}
                    to={`/applications/catalog/${encodeURIComponent(item.source)}/${encodeURIComponent(item.handle)}`}
                    className="bg-card shadow-card hover:bg-muted flex gap-3 rounded-xl p-4"
                  >
                    <ApplicationIcon url={item.iconURL} className="size-12" />
                    <div className="min-w-0">
                      <div className="font-semibold">{item.name}</div>
                      <div className="text-muted-foreground text-xs">
                        {item.developer?.name || item.source} {item.signed && `· ${t("Signed")}`}
                      </div>
                      <p className="mt-1 line-clamp-2">{item.description}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </SingleColumnPage>
  )
}
