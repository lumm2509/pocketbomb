import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { RouteDrawer, useRouteModal } from "@/components/modals"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationMutation } from "@/hooks/api/applications"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { Collection } from "@/lib/js-sdk"
import { holdsAll, scopesToPermissions } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

import { ApplicationIcon } from "../common/application-icon"
import { type ApplicationCredentials, CredentialsDialog } from "../common/credentials-dialog"
import { GrantEditor } from "../common/grant-editor"

type Manifest = {
  entry: Record<string, any>
  manifest: Record<string, any>
  scopes: { scope: string; label: string; optional: boolean }[]
}

/** Reviews and installs an application of a catalog. */
export const ApplicationCatalogDetail = () => {
  const { source = "", handle = "" } = useParams()
  const { collections } = useCollections()
  const { data, error } = useQuery({
    queryKey: ["applications", "catalog", source, handle],
    queryFn: () => sdk.admin.applications.catalogManifest(source, handle) as Promise<Manifest>,
  })

  return (
    <RouteDrawer className="max-w-2xl">
      <RouteDrawer.Header title={data?.entry.name ?? handle} description={source} />
      {error && (
        <RouteDrawer.Body>
          <Callout variant="critical">{errorText(error)}</Callout>
        </RouteDrawer.Body>
      )}
      {!error && (!data || !collections) && (
        <RouteDrawer.Body>
          <Skeleton className="h-64" />
        </RouteDrawer.Body>
      )}
      {data && collections && <Install data={data} collections={collections} />}
    </RouteDrawer>
  )
}

const Install = ({ data: { entry, manifest, scopes }, collections }: { data: Manifest; collections: Collection[] }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { handleSuccess } = useRouteModal()
  const [grant, setGrant] = useState(() =>
    scopesToPermissions(
      scopes.filter((s) => !s.optional).map((s) => s.scope),
      collections
    )
  )
  const [credentials, setCredentials] = useState<ApplicationCredentials>()
  const { mutate, isPending, error } = useApplicationMutation(() => sdk.admin.applications.catalogInstall(entry.source, entry.handle, grant))

  const canInstall = permissions.can("applications", "write") && !entry.installed && !entry.conflict

  return (
    <>
      <RouteDrawer.Body className="space-y-4">
        <div className="flex gap-3">
          <ApplicationIcon url={entry.iconURL} className="size-14" />
          <div>
            <div className="text-base font-semibold">{entry.name}</div>
            <div className="text-muted-foreground">
              v{entry.version} · {entry.developer?.name || entry.source} · {entry.signed ? t("Signed catalog") : t("Unsigned catalog")}
            </div>
          </div>
        </div>
        {entry.description && <p>{entry.description}</p>}
        {entry.conflict && <Callout variant="warning">{t("Another app with the same handle already exists.")}</Callout>}
        {entry.installed && (
          <Callout>
            {t("The app is already installed.")}{" "}
            <Link className="underline" to={`/applications/${entry.handle}`}>
              {t("View app")}
            </Link>
          </Callout>
        )}
        <div className="space-y-2">
          <h3 className="font-semibold">{t("Requested scopes")}</h3>
          {!scopes.length && <p className="text-muted-foreground">{t("The app doesn't request any scope.")}</p>}
          <ul className="space-y-1.5">
            {scopes.map((s) => (
              <li key={s.scope} className="flex flex-wrap items-center gap-2">
                {s.label} <code className="text-muted-foreground text-xs">{s.scope}</code>
                {s.optional && <Badge variant="outline">{t("Optional")}</Badge>}
              </li>
            ))}
          </ul>
        </div>
        {manifest.extensions?.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-semibold">{t("Dashboard extensions")}</h3>
            <p>{manifest.extensions.map((e: any) => e.label).join(", ")}</p>
          </div>
        )}
        {canInstall && (
          <div className="space-y-2">
            <h3 className="font-semibold">{t("Permissions to grant")}</h3>
            <p className="text-muted-foreground">{t("They can be reduced or extended with the optional scopes.")}</p>
            <GrantEditor value={grant} onChange={setGrant} readOnly={isPending} scopes={scopes.map((s) => s.scope)} />
          </div>
        )}
        {error && <Callout variant="critical">{errorText(error)}</Callout>}
      </RouteDrawer.Body>
      {canInstall && (
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button variant="outline">{t("Cancel")}</Button>
          </RouteDrawer.Close>
          <Button
            isLoading={isPending}
            disabled={!holdsAll(permissions, grant)}
            onClick={() =>
              mutate(undefined, {
                onSuccess: (result) => {
                  toast.success(t("App installed"))
                  setCredentials(result)
                },
              })
            }
          >
            {t("Install")}
          </Button>
        </RouteDrawer.Footer>
      )}
      {credentials && <CredentialsDialog credentials={credentials} onClose={() => handleSuccess(`/applications/${entry.handle}`)} />}
    </>
  )
}
