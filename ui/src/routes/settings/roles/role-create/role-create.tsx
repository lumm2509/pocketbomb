import { useTranslation } from "react-i18next"

import { RouteDrawer } from "@/components/modals"

import { RoleForm } from "../common/role-form"

export const RoleCreate = () => {
  const { t } = useTranslation()

  return (
    <RouteDrawer className="max-w-2xl">
      <RouteDrawer.Header title={t("Create role")} />
      <RoleForm />
    </RouteDrawer>
  )
}
