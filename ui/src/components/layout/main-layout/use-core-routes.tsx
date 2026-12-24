import { BrainCircuit, ChartNoAxesColumn, Database, House, ScrollText, Webhook } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useCollections } from "@/hooks/api/collections"
import { usePermissions } from "@/providers/permissions-provider"

import type { INavItem } from "../nav-item"

const MAX_COLLECTIONS = 12

/** Main menu items accessible by the current staff member. */
export const useCoreRoutes = (): INavItem[] => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()

  const items: INavItem[] = [
    { icon: House, label: t("Home"), to: "/", end: true },
    {
      icon: Database,
      label: t("Collections"),
      to: "/collections",
      permission: "any-collection",
      items: collections
        ?.filter((c) => !c.system)
        .slice(0, MAX_COLLECTIONS)
        .map((c) => ({ label: c.name, to: `/collections/${c.name}` })),
    },
    {
      icon: ChartNoAxesColumn,
      label: t("Analytics"),
      to: "/analytics",
      permission: "analytics",
      items: [
        { label: t("Live view"), to: "/analytics/live" },
        { label: t("Explore"), to: "/analytics/explore" },
        { label: t("Funnels"), to: "/analytics/funnels" },
        { label: t("Events"), to: "/analytics/events" },
        { label: t("People"), to: "/analytics/persons" },
      ],
    },
    { icon: ScrollText, label: t("Logs"), to: "/logs", permission: "logs" },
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
    {
      icon: Webhook,
      label: "Webhooks",
      to: "/webhooks",
      permission: "webhooks",
      items: [{ label: t("Deliveries"), to: "/webhooks/deliveries" }],
    },
  ]

  return items.filter((item) => permissions.check(item.permission))
}
