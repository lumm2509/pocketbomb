import { Navigate } from "react-router-dom"

import { useSettingsRoutes } from "@/components/layout/settings-layout/use-settings-routes"

/** Redirects to the first accessible settings page. */
export const SettingsIndex = () => <Navigate replace to={useSettingsRoutes()[0]?.items[0]?.to ?? "/"} />
