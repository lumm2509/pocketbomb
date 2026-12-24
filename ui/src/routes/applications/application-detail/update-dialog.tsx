import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationMutation } from "@/hooks/api/applications"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { Application, CatalogItem, Collection } from "@/lib/js-sdk"
import { holdsAll, normalizePermissions, scopesToPermissions } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

import { GrantEditor } from "../common/grant-editor"

const allScopes = (manifest: any): string[] => [...(manifest?.access?.scopes ?? []), ...(manifest?.access?.optional_scopes ?? [])]

type Props = { app: Application; entry: CatalogItem; collections: Collection[]; onClose: () => void }

/** Reviews the scopes changes of a new version before updating the installation. */
export const UpdateDialog = ({ app, entry, collections, onClose }: Props) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { installation } = app
  // imports the version of the catalog (the server verifies its signature and digest)
  const { data, error } = useQuery({
    queryKey: ["application-update", entry.source, entry.handle, entry.version],
    queryFn: () => sdk.admin.applications.catalogImport(entry.source, entry.handle),
    staleTime: Infinity,
    retry: false,
  })
  const [edited, setGrant] = useState<ReturnType<typeof normalizePermissions>>()

  const currentManifest = app.versions?.find((v: any) => v.id === installation.versionRef)?.manifest
  const oldScopes = allScopes(currentManifest)
  const newScopes = allScopes(data?.version?.manifest)
  const added = newScopes.filter((s) => !oldScopes.includes(s))
  const removed = oldScopes.filter((s) => !newScopes.includes(s))

  // the current grant plus the new required scopes
  const suggested = normalizePermissions(installation.permissions)
  const extra = scopesToPermissions(added.filter((s) => data?.version?.manifest?.access?.scopes?.includes(s)), collections)
  for (const [key, actions] of Object.entries(extra.collections)) {
    suggested.collections[key] = [...new Set([...(suggested.collections[key] ?? []), ...actions])]
  }
  for (const [resource, level] of Object.entries(extra.system)) {
    suggested.system[resource] = suggested.system[resource] === "write" ? "write" : level
  }
  const grant = edited ?? suggested

  const { mutate, isPending, error: updateError } = useApplicationMutation(() =>
    sdk.admin.applications.updateInstallation(installation.id, { versionRef: data.version.id, permissions: grant })
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Update {{name}}", { name: app.name })}</DialogTitle>
          <DialogDescription>
            v{installation.version} → v{entry.version}
          </DialogDescription>
        </DialogHeader>
        {error && <Callout variant="critical">{errorText(error)}</Callout>}
        {!data && !error && <Skeleton className="h-48" />}
        {data && (
          <>
            {added.length > 0 && (
              <Callout variant="warning">
                {t("New scopes")}: {added.join(", ")}
              </Callout>
            )}
            {removed.length > 0 && (
              <Callout>
                {t("Removed scopes")}: {removed.join(", ")}
              </Callout>
            )}
            {!added.length && !removed.length && <p>{t("The requested scopes didn't change.")}</p>}
            <GrantEditor value={grant} onChange={setGrant} readOnly={isPending} scopes={newScopes} />
          </>
        )}
        {updateError && <Callout variant="critical">{errorText(updateError)}</Callout>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            isLoading={isPending}
            disabled={!data || !holdsAll(permissions, grant)}
            onClick={() =>
              mutate(undefined, {
                onSuccess: () => {
                  toast.success(t("App updated"))
                  onClose()
                },
              })
            }
          >
            {t("Update")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
