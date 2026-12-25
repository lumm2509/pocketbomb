import { BrainCircuit, ScrollText, Webhook } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { NavSectionData } from "../types"

/** Integrations and their diagnostics. */
export const useDevelopersSection = (): NavSectionData => {
  const { t } = useTranslation()

  return {
    id: "developers",
    label: t("Developers"),
    items: [
      { icon: ScrollText, label: t("Logs"), to: "/logs", permission: "logs" },
      {
        icon: Webhook,
        label: "Webhooks",
        to: "/webhooks",
        permission: "webhooks",
        items: [{ label: t("Deliveries"), to: "/webhooks/deliveries" }],
      },
      {
        icon: BrainCircuit,
        label: "LLM",
        to: "/llm",
        permission: "llm",
        items: [
          { label: t("Requests"), to: "/llm/logs" },
          { label: t("Playground"), to: "/llm/playground" },
        ],
      },
    ],
  }
}
