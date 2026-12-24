import { Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { useDeleteRole, useRoles } from "@/hooks/api/roles"
import { toastError } from "@/lib/form-helpers"
import type { Role } from "@/lib/js-sdk"
import { permissionsSummary } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

export const RoleList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { roles, isPending, error } = useRoles()
  const { mutateAsync: remove } = useDeleteRole()
  const canWrite = permissions.can("roles", "write")

  const onDelete = async (role: Role) => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: role.name }),
      description: t("The users with this role lose its permissions."),
      confirmText: t("Delete"),
      destructive: true,
    })
    if (confirmed) {
      await remove(role.id).then(() => toast.success(t("Role deleted")), toastError)
    }
  }

  return (
    <SingleColumnPage
      narrow
      title={t("Roles")}
      icon={ShieldCheck}
      actions={
        canWrite && (
          <Button asChild>
            <Link to="/settings/roles/create">
              <Plus /> {t("Create role")}
            </Link>
          </Button>
        )
      }
    >
      <p className="text-muted-foreground">
        {t("The roles define what the staff can do in the dashboard and which actions the users can perform, together with the API rules. Assign them in the page of each user.")}
      </p>
      <Section>
        <DataTable
          data={roles}
          isLoading={isPending}
          error={error}
          getRowId={(r) => r.id}
          rowHref={(r) => `/settings/roles/${r.id}/edit`}
          columns={[
            {
              id: "name",
              header: t("Name"),
              cell: ({ row: { original: r } }) => (
                <div className="max-w-72 whitespace-normal">
                  <div className="flex items-center gap-2 font-medium">
                    {r.name} {r.system && <StatusBadge>{t("System")}</StatusBadge>}
                  </div>
                  <div className="text-muted-foreground text-xs">{r.description}</div>
                </div>
              ),
            },
            {
              id: "permissions",
              header: t("Permissions"),
              cell: ({ row: { original: r } }) => {
                const summary = r.owner
                  ? [t("Full access")]
                  : permissionsSummary(r.permissions, collections, { all: t("All collections"), allActions: t("all actions") })
                return (
                  <span className="line-clamp-2 max-w-96 whitespace-normal" title={summary.join("\n")}>
                    {summary.join("; ") || t("No access")}
                  </span>
                )
              },
            },
            {
              id: "actions",
              header: "",
              cell: ({ row: { original: r } }) =>
                canWrite &&
                !r.owner && (
                  <div className="text-right">
                    <ActionMenu
                      groups={[
                        { actions: [{ icon: <Pencil />, label: t("Edit"), to: `/settings/roles/${r.id}/edit` }] },
                        { actions: [!r.system && { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => onDelete(r) }] },
                      ]}
                    />
                  </div>
                ),
            },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
