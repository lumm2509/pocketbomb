import { useSyncExternalStore } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"

import { sdk } from "@/lib/client"
import { PermissionsProvider } from "@/providers/permissions-provider"
import { SearchProvider } from "@/providers/search-provider"
import { SidebarProvider } from "@/providers/sidebar-provider"

export const ProtectedRoute = () => {
  const location = useLocation()
  const recordId = useSyncExternalStore(sdk.authStore.subscribe, () => sdk.authStore.record?.id)

  if (!recordId) {
    return sdk.auth.isLoggingOut ? null : <Navigate to="/login" state={{ from: location }} replace />
  }

  return (
    <PermissionsProvider>
      <SearchProvider>
        <SidebarProvider>
          <Outlet />
        </SidebarProvider>
      </SearchProvider>
    </PermissionsProvider>
  )
}
