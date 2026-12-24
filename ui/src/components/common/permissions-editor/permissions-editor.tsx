import { useTranslation } from "react-i18next"

import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useCollections } from "@/hooks/api/collections"
import type { CollectionAction, PermissionLevel, PermissionResource, PermissionsValue } from "@/lib/js-sdk"
import { COLLECTION_ACTIONS, holdsAction, holdsLevel, normalizePermissions, type PermissionLimit } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

type PermissionsEditorProps = {
  value: PermissionsValue
  onChange: (value: PermissionsValue) => void
  resources?: PermissionResource[]
  readOnly?: boolean
  /** Show only the resources that could be granted to an application. */
  application?: boolean
  /** The value only limits other permissions and it doesn't grant anything on its own. */
  ceiling?: boolean
  /** Extra limit of the grantable permissions. */
  limit?: PermissionLimit
}

const NONE = "none"

/** Matrix of the collections actions and the system resources levels. */
export const PermissionsEditor = ({ value, onChange, resources = [], readOnly, application, ceiling, limit }: PermissionsEditorProps) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()

  const actionLabels: Record<CollectionAction, string> = { list: t("List"), view: t("View"), create: t("Create"), update: t("Update"), delete: t("Delete") }
  const rows = [{ id: "*", name: t("All collections") }, ...(collections ?? []).filter((c) => !c.system)]
  const visibleResources = resources.filter((r) => (application ? r.applicationGrantable : true))

  const toggle = (key: string, action: CollectionAction, enabled: boolean) => {
    const next = normalizePermissions(value)
    const actions = COLLECTION_ACTIONS.filter((a) => (a === action ? enabled : next.collections[key]?.includes(a)))
    if (actions.length) {
      next.collections[key] = actions
    } else {
      delete next.collections[key]
    }
    onChange(next)
  }

  const setLevel = (resource: string, level: string) => {
    const next = normalizePermissions(value)
    if (level === NONE) {
      delete next.system[resource]
    } else {
      next.system[resource] = level as PermissionLevel
    }
    onChange(next)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="h-8 pl-3 text-xs">{t("Collection")}</TableHead>
              {COLLECTION_ACTIONS.map((action) => (
                <TableHead key={action} className="h-8 w-16 text-center text-xs">
                  {actionLabels[action]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ id, name }) => (
              <TableRow key={id}>
                <TableCell className={id === "*" ? "pl-3 font-semibold" : "pl-3"}>{name}</TableCell>
                {COLLECTION_ACTIONS.map((action) => {
                  const isGranted = !!value.collections?.[id]?.includes(action)
                  const isInherited = id !== "*" && !!value.collections?.["*"]?.includes(action)
                  const canGrant = (ceiling || holdsAction(permissions, id, action)) && (!limit || limit("collection", id, action))

                  return (
                    <TableCell key={action} className="text-center">
                      <Checkbox
                        aria-label={`${name} ${action}`}
                        title={isInherited ? t("Granted by All collections") : !canGrant ? t("This permission can't be granted") : undefined}
                        checked={isGranted || (isInherited && "indeterminate")}
                        disabled={readOnly || (!canGrant && !isGranted)}
                        onCheckedChange={() => toggle(id, action, !isGranted)}
                      />
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {visibleResources.length > 0 && (
        <div className="divide-y rounded-lg border">
          <div className="bg-muted rounded-t-lg px-3 py-2 text-xs font-medium">{t("System resources")}</div>
          {visibleResources.map((resource) => {
            const level = value.system?.[resource.name] || NONE

            return (
              <div key={resource.name} className="flex items-center justify-between gap-3 px-3 py-1.5" title={resource.note}>
                <span className="min-w-0">{resource.label}</span>
                {resource.assignable ? (
                  <Select value={level} onValueChange={(v) => setLevel(resource.name, v)} disabled={readOnly}>
                    <SelectTrigger size="sm" className="w-36" aria-label={resource.label}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("No access")}</SelectItem>
                      {resource.levels.map((l) => {
                        const isOwnerOnly = resource.ownerOnlyLevels?.includes(l)
                        const canGrant = (ceiling || holdsLevel(permissions, resource.name, l)) && (!limit || limit("system", resource.name, l))

                        return (
                          <SelectItem key={l} value={l} disabled={isOwnerOnly || (!canGrant && level !== l)}>
                            {l === "read" ? t("Read") : t("Write")} {isOwnerOnly && `(${t("Owner only")})`}
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-muted-foreground flex h-7 items-center text-xs">{t("Owner only")}</span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
