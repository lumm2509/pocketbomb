import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { RouteDrawer } from "@/components/modals"
import { useRoles } from "@/hooks/api/roles"

import { RoleForm } from "../common/role-form"

export const RoleEdit = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const { roles } = useRoles()
  const role = roles?.find((r) => r.id === id)

  return (
    <RouteDrawer className="max-w-2xl">
      <RouteDrawer.Header title={role?.name ?? t("Role")} description={role?.description} />
      {role && <RoleForm key={role.id} role={role} />}
    </RouteDrawer>
  )
}
