import { Lock } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Outlet, useMatches } from "react-router-dom"

import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { usePermissions } from "@/providers/permissions-provider"

export type RouteHandle = {
  breadcrumb?: (match: any) => React.ReactNode
  /** Required permission, e.g. "logs", "logs:write", "owner" or "any-collection". */
  permission?: string
}

/** Renders the page only if the staff member has the permissions of all matched routes. */
export const RoutePermissionGuard = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const matches = useMatches()
  const isAllowed = matches.every((match) => permissions.check((match.handle as RouteHandle | undefined)?.permission))

  if (isAllowed) {
    return <Outlet />
  }

  const roles = permissions.info?.roles ?? []

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Section>
        <EmptyState
          icon={Lock}
          title={t("You don't have access to this section")}
          description={
            <>
              {t("Ask an Owner to update your roles if you need access.")}
              <br />
              {t("Your roles")}: {roles.join(", ") || t("none")}
            </>
          }
        />
      </Section>
    </div>
  )
}
