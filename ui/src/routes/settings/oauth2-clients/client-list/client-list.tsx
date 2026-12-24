import { KeyRound, Plus } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useCollections } from "@/hooks/api/collections"
import { useOAuth2Clients } from "@/hooks/api/oauth2-clients"
import { useQueryParams } from "@/hooks/use-query-params"
import { usePermissions } from "@/providers/permissions-provider"

const ALL = "all"

export const ClientList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { data, isPending, error } = useOAuth2Clients()
  const [params, setParams] = useQueryParams(["q", "collection"] as const)

  const term = (params.q ?? "").toLowerCase()
  const clients = data?.filter(
    (c) => (!params.collection || c.collectionRef === params.collection) && (!term || `${c.name} ${c.clientId}`.toLowerCase().includes(term))
  )
  const issuers = collections?.filter((c) => c.type === "auth") ?? []

  return (
    <SingleColumnPage
      narrow
      title={t("OAuth2 clients")}
      icon={KeyRound}
      actions={
        permissions.can("oauth2_clients", "write") && (
          <Button asChild>
            <Link to={`/settings/oauth2-clients/create${params.collection ? `?collection=${params.collection}` : ""}`}>
              <Plus /> {t("Create client")}
            </Link>
          </Button>
        )
      }
    >
      <Section>
        <DataTable
          data={clients}
          isLoading={isPending}
          error={error}
          getRowId={(c) => c.id}
          rowHref={(c) => `/settings/oauth2-clients/${c.id}`}
          search={<Input className="h-7 max-w-sm" placeholder={t("Search clients")} value={params.q ?? ""} onChange={(e) => setParams({ q: e.target.value })} />}
          toolbar={
            <Select value={params.collection ?? ALL} onValueChange={(v) => setParams({ collection: v === ALL ? null : v })}>
              <SelectTrigger size="sm" aria-label={t("Users of")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t("All issuers")}</SelectItem>
                {issuers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
          emptyState={<EmptyState icon={KeyRound} title={t("There are no clients")} description={t("The clients are the apps where your users can sign in.")} />}
          columns={[
            {
              id: "name",
              header: t("Name"),
              cell: ({ row: { original: c } }) => (
                <div>
                  <div className="font-medium">{c.name}</div>
                  <code className="text-muted-foreground text-xs">{c.clientId}</code>
                </div>
              ),
            },
            { id: "issuer", header: t("Users of"), cell: ({ row }) => collections?.find((c) => c.id === row.original.collectionRef)?.name },
            { id: "type", header: t("Type"), cell: ({ row }) => (row.original.type === "confidential" ? t("Confidential") : t("Public")) },
            {
              id: "status",
              header: t("Status"),
              cell: ({ row: { original: c } }) => (
                <div className="flex gap-1">
                  <StatusBadge color={c.disabled ? "neutral" : "success"}>{c.disabled ? t("Disabled") : t("Active")}</StatusBadge>
                  {c.firstParty && <StatusBadge>{t("First-party")}</StatusBadge>}
                  {c.applicationInstallationRef && <StatusBadge color="info">App</StatusBadge>}
                </div>
              ),
            },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
