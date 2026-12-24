import { createContext, type PropsWithChildren, useContext, useMemo } from "react"

import { useMyPermissions } from "@/hooks/api/roles"
import { Permissions } from "@/lib/permissions"

const PermissionsContext = createContext(new Permissions())

/** Loads the permissions of the current staff member (it renders nothing until they are available). */
export const PermissionsProvider = ({ children }: PropsWithChildren) => {
  const { data, error, isPending } = useMyPermissions()
  const permissions = useMemo(() => new Permissions(data), [data])

  if (error) {
    throw error
  }
  if (isPending) {
    return null
  }

  return <PermissionsContext.Provider value={permissions}>{children}</PermissionsContext.Provider>
}

export const usePermissions = () => useContext(PermissionsContext)
