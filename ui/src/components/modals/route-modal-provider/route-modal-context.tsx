import { createContext, useContext } from "react"

type RouteModalState = {
  /** Closes the modal after a successful submit (skips the unsaved changes prompt). */
  handleSuccess: (path?: string) => void
}

export const RouteModalContext = createContext<RouteModalState | null>(null)

export const useRouteModal = () => {
  const context = useContext(RouteModalContext)
  if (!context) {
    throw new Error("useRouteModal must be used within a RouteFocusModal or RouteDrawer")
  }
  return context
}
