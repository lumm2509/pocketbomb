import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { RouteDrawer } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useRoleAssignments, useRoles, useSetRoleAssignments } from "@/hooks/api/roles"
import { sdk } from "@/lib/client"
import { SUPERUSERS } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

export const RecordRoles = ({ collection, record }: { collection: Collection; record: RecordModel }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { roles } = useRoles()
  const { data } = useRoleAssignments(collection.id, record.id)
  const { mutateAsync, isPending } = useSetRoleAssignments(collection.id, record.id)
  const [selected, setSelected] = useState<string[]>([])

  const isStaff = collection.name === SUPERUSERS
  const isSelf = isStaff && sdk.authStore.record?.id === record.id
  const canWrite = permissions.can("roles", "write") && !isSelf
  const assigned: string[] = data?.roles ?? []
  const hasChanges = [...selected].sort().join() !== [...assigned].sort().join()

  useEffect(() => setSelected(data?.roles ?? []), [data])

  const defaults = ((collection.defaultRoles as string[]) ?? []).map((id) => roles?.find((r) => r.id === id)?.name ?? id)

  return (
    <>
      <RouteDrawer.Body>
        <p className="text-muted-foreground">
          {isStaff
            ? t("A staff member without roles has no access to the dashboard.")
            : t("When no role is assigned the default roles of the collection apply. The API rules still apply.")}
        </p>
        {isSelf && <Callout>{t("You can't change your own roles.")}</Callout>}
        {data && !data.explicit && !isStaff && (
          <Callout>
            {t("Using the default roles")}: {defaults.join(", ") || t("none")}
          </Callout>
        )}
        <div className="divide-y rounded-lg border">
          {roles
            ?.filter((role) => isStaff || !role.owner)
            .map((role) => (
              <label key={role.id} className="flex items-start gap-3 p-3">
                <Checkbox
                  className="mt-0.5"
                  checked={selected.includes(role.id)}
                  disabled={!canWrite || (role.owner && !permissions.isOwner)}
                  onCheckedChange={(checked) => setSelected(checked ? [...selected, role.id] : selected.filter((id) => id !== role.id))}
                />
                <span>
                  <span className="block font-medium">{role.name}</span>
                  <span className="text-muted-foreground block text-xs">{role.description}</span>
                </span>
              </label>
            ))}
        </div>
      </RouteDrawer.Body>
      {canWrite && (
        <RouteDrawer.Footer>
          <Button
            disabled={!hasChanges}
            isLoading={isPending}
            onClick={() => mutateAsync(selected).then(() => toast.success(t("Roles saved")), toastError)}
          >
            {t("Save roles")}
          </Button>
        </RouteDrawer.Footer>
      )}
    </>
  )
}
