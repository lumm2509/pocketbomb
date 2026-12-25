import { Blocks, LayoutGrid, Store } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useApplicationExtensions } from "@/hooks/api/applications"
import { useExtensions } from "@/providers/extension-provider"

import type { NavSectionData } from "../types"

/** Pages of the installed applications and of the extensions registered with Go or JSVM. */
export const useAppsSection = (): NavSectionData => {
  const { t } = useTranslation()
  const extensions = useExtensions()
  const { data } = useApplicationExtensions()
  const apps = data?.filter((e) => e.type === "dashboard.navigation") ?? []

  return {
    id: "apps",
    label: t("Apps"),
    items: [
      ...apps.map((e) => ({
        icon: LayoutGrid,
        iconURL: e.iconURL,
        label: e.label,
        to: `/apps/${encodeURIComponent(e.applicationHandle)}?extension=${encodeURIComponent(e.handle)}`,
        permission: "applications",
      })),
      ...extensions.map((e) => ({ icon: Blocks, iconURL: e.iconURL, label: e.label, to: `/extensions/${e.name}` })),
      { icon: Store, label: t("Manage apps"), to: "/applications", permission: "applications", isMuted: true },
    ],
  }
}
