import { createContext, type PropsWithChildren, useContext, useSyncExternalStore } from "react"

import type { DashboardApp } from "@/dashboard-app"
import type { DashboardExtension } from "@/dashboard-app/types"

const ExtensionContext = createContext<DashboardApp | null>(null)

export const ExtensionProvider = ({ app, children }: PropsWithChildren<{ app: DashboardApp }>) => (
  <ExtensionContext.Provider value={app}>{children}</ExtensionContext.Provider>
)

/** Returns the Go/JSVM registered UI extensions. */
export const useExtensions = (): DashboardExtension[] => {
  const app = useContext(ExtensionContext)
  if (!app) {
    throw new Error("useExtensions must be used within an ExtensionProvider")
  }
  return useSyncExternalStore(app.subscribe, app.getExtensions)
}
