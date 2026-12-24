import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { PermissionsEditor } from "@/components/common/permissions-editor"
import { useApplications } from "@/hooks/api/applications"
import { useCollections } from "@/hooks/api/collections"
import type { PermissionsValue } from "@/lib/js-sdk"
import { holdsAll, scopesLimit } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

type Props = {
  value: PermissionsValue
  onChange: (value: PermissionsValue) => void
  readOnly?: boolean
  /** Limits the grant to these scopes. */
  scopes?: string[]
}

/** Permissions granted to an application. */
export const GrantEditor = ({ value, onChange, readOnly, scopes }: Props) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { data } = useApplications()

  return (
    <div className="space-y-3">
      {!holdsAll(permissions, value) && (
        <Callout variant="warning">{t("The grant includes permissions that you don't have, so you can't save it.")}</Callout>
      )}
      <PermissionsEditor
        application
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        resources={data?.resources}
        limit={scopes && scopesLimit(scopes, collections ?? [])}
      />
    </div>
  )
}
