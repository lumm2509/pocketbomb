import { ChartNoAxesColumn, Database, House, UsersRound } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"

import { useCollections } from "@/hooks/api/collections"
import type { Collection } from "@/lib/js-sdk"

import type { NavChild, NavEntry, NavSectionData } from "../types"

const MAX_COLLECTIONS = 10

const toLink = (c: Collection): NavChild => ({ label: c.name, to: `/collections/${c.name}` })

/** The daily work: the data, the users and how they behave. */
export const useMainSection = (): NavSectionData => {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const { collections } = useCollections()

  const own = collections?.filter((c) => !c.system) ?? []
  const auth = own.filter((c) => c.type === "auth").map(toLink)
  const data = own.filter((c) => c.type !== "auth").map(toLink)

  // the opened collection is always visible
  const visible = data.filter((link, i) => i < MAX_COLLECTIONS || pathname === link.to || pathname.startsWith(link.to + "/"))
  if (visible.length < data.length) {
    visible.push({ label: t("See all"), to: "/collections", isShortcut: true })
  }

  const users: NavEntry[] = auth.length
    ? [
        {
          icon: UsersRound,
          label: t("Users"),
          to: auth[0].to,
          permission: "any-collection",
          items: auth.length > 1 ? auth : undefined,
        },
      ]
    : []

  return {
    id: "main",
    items: [
      { icon: House, label: t("Home"), to: "/" },
      { icon: Database, label: t("Collections"), to: "/collections", permission: "any-collection", items: visible },
      ...users,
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
    ],
  }
}
