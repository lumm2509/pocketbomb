import { Eye, PanelsTopLeft } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { NavSectionData } from "../types"

/** Where the data is published. */
export const useChannelsSection = (): NavSectionData => {
  const { t } = useTranslation()

  return {
    id: "channels",
    label: t("Channels"),
    items: [
      {
        icon: PanelsTopLeft,
        label: t("Website"),
        to: "/website",
        permission: "website",
        external: { icon: Eye, label: t("View website"), href: "/" },
      },
    ],
  }
}
