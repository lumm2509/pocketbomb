import {
  AppWindow,
  Archive,
  AtSign,
  Bot,
  BrainCircuit,
  Braces,
  ChartNoAxesColumn,
  Clock,
  Download,
  Fingerprint,
  HardDrive,
  KeyRound,
  LayoutGrid,
  type LucideIcon,
  ShieldCheck,
  SquareTerminal,
  Upload,
  Webhook,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { usePermissions } from "@/providers/permissions-provider"

export type SettingsRoute = { label: string; to: string; icon: LucideIcon; permission?: string }

/** Settings menu groups accessible by the current staff member. */
export const useSettingsRoutes = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()

  const groups: { label: string; items: SettingsRoute[] }[] = [
    {
      label: t("General"),
      items: [
        { label: t("General"), to: "/settings/general", icon: AppWindow, permission: "settings" },
        { label: t("Mail"), to: "/settings/mail", icon: AtSign, permission: "settings" },
        { label: t("App catalogs"), to: "/settings/catalogs", icon: LayoutGrid, permission: "owner" },
      ],
    },
    {
      label: t("Services"),
      items: [
        { label: t("Analytics"), to: "/settings/analytics", icon: ChartNoAxesColumn, permission: "settings" },
        { label: "LLM", to: "/settings/llm", icon: BrainCircuit, permission: "settings" },
        { label: "Webhooks", to: "/settings/webhooks", icon: Webhook, permission: "settings" },
        { label: "GraphQL", to: "/settings/graphql", icon: Braces, permission: "owner" },
      ],
    },
    {
      label: t("Infrastructure"),
      items: [
        { label: t("Files storage"), to: "/settings/storage", icon: HardDrive, permission: "settings" },
        { label: t("Backups"), to: "/settings/backups", icon: Archive, permission: "backups" },
        { label: t("Crons"), to: "/settings/crons", icon: Clock, permission: "crons" },
      ],
    },
    {
      label: t("Identity"),
      items: [
        { label: t("OAuth2 server"), to: "/settings/oauth2", icon: Fingerprint, permission: "collections" },
        { label: t("OAuth2 clients"), to: "/settings/oauth2-clients", icon: KeyRound, permission: "oauth2_clients" },
        { label: t("Agents (MCP)"), to: "/settings/agents", icon: Bot },
        { label: t("Roles"), to: "/settings/roles", icon: ShieldCheck, permission: "roles" },
      ],
    },
    {
      label: t("Tools"),
      items: [
        { label: t("Export collections"), to: "/settings/export-collections", icon: Upload, permission: "collections" },
        { label: t("Import collections"), to: "/settings/import-collections", icon: Download, permission: "collections:write" },
        { label: t("SQL console"), to: "/settings/sql", icon: SquareTerminal, permission: "owner" },
      ],
    },
  ]

  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => permissions.check(item.permission)) }))
    .filter((group) => group.items.length > 0)
}
