import { BookOpen, Pencil, Plus, Settings2, Trash2, Truck, Webhook } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSettings } from "@/hooks/api/settings"
import { useDeleteWebhook, useWebhooks } from "@/hooks/api/webhooks"
import { toastError } from "@/lib/form-helpers"
import type { RecordModel } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { useTopics } from "../common/topics"

export const WebhookList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { settings } = useSettings()
  const { data, isPending, error } = useWebhooks()
  const { topicLabel } = useTopics()
  const { mutateAsync: remove } = useDeleteWebhook()
  const [search, setSearch] = useState("")

  const canWrite = permissions.can("webhooks", "write")
  const term = search.trim().toLowerCase()
  const webhooks = data?.filter((w) => !term || [w.name, w.uri, w.id, ...(w.topics ?? []).map(topicLabel)].some((v) => v.toLowerCase().includes(term)))

  const onDelete = async (webhook: RecordModel) => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: webhook.name }),
      description: t("The queued deliveries won't be sent."),
      confirmText: t("Delete"),
      destructive: true,
    })
    if (confirmed) {
      await remove(webhook.id).then(() => toast.success(t("Webhook deleted")), toastError)
    }
  }

  const createButton = canWrite && (
    <Button asChild>
      <Link to="/webhooks/create">
        <Plus /> {t("Create webhook")}
      </Link>
    </Button>
  )

  return (
    <SingleColumnPage
      title="Webhooks"
      icon={Webhook}
      actions={
        <>
          <ActionMenu
            groups={[
              {
                actions: [
                  { icon: <BookOpen />, label: t("How to verify the requests"), to: "/webhooks/receiver" },
                  permissions.can("settings") && { icon: <Settings2 />, label: t("Webhooks settings"), to: "/settings/webhooks" },
                ],
              },
            ]}
          />
          {createButton}
        </>
      }
    >
      {settings && !settings.webhooks?.enabled && (
        <Callout variant="warning">
          {t("The webhooks are globally disabled, nothing is delivered.")}{" "}
          <Link to="/settings/webhooks" className="underline">
            {t("Webhooks settings")}
          </Link>
        </Callout>
      )}
      <Section>
        <DataTable
          data={webhooks}
          isLoading={isPending}
          error={error}
          getRowId={(w) => w.id}
          rowHref={(w) => `/webhooks/${w.id}/edit`}
          search={data?.length ? <Input className="h-7 max-w-sm" placeholder={t("Search webhooks")} value={search} onChange={(e) => setSearch(e.target.value)} /> : undefined}
          emptyState={
            <EmptyState
              icon={Webhook}
              title={term ? t("No results") : t("Notify your server about the changes")}
              description={term ? undefined : t("The webhooks send a signed HTTP request when a record is created, updated or deleted.")}
            >
              {!term && createButton}
            </EmptyState>
          }
          columns={[
            {
              id: "name",
              header: t("Name"),
              cell: ({ row: { original: w } }) => (
                <div className="max-w-80">
                  <div className="truncate font-medium">{w.name}</div>
                  <div className="text-muted-foreground truncate text-xs">{w.uri}</div>
                </div>
              ),
            },
            {
              id: "status",
              header: t("Status"),
              cell: ({ row: { original: w } }) => (
                <span title={w.disabledReason}>
                  <StatusBadge color={w.disabledReason ? "critical" : w.active ? "success" : "neutral"}>
                    {w.disabledReason ? t("Disabled") : w.active ? t("Active") : t("Inactive")}
                  </StatusBadge>
                </span>
              ),
            },
            {
              id: "topics",
              header: t("Topics"),
              cell: ({ row: { original: w } }) => (
                <div className="flex flex-wrap gap-1">
                  {(w.topics ?? []).slice(0, 3).map((topic: string) => (
                    <Badge key={topic} variant="secondary">
                      {topicLabel(topic)}
                    </Badge>
                  ))}
                  {w.topics?.length > 3 && <Badge variant="outline">+{w.topics.length - 3}</Badge>}
                </div>
              ),
            },
            {
              id: "lastDelivery",
              header: t("Last success"),
              cell: ({ row }) => (row.original.lastSuccessAt ? <DateDisplay value={row.original.lastSuccessAt} /> : <span className="text-muted-foreground">–</span>),
            },
            {
              id: "failures",
              header: t("Failures"),
              cell: ({ row }) => row.original.failureCount || <span className="text-muted-foreground">0</span>,
            },
            {
              id: "actions",
              header: "",
              cell: ({ row: { original: w } }) => (
                <div className="text-right" onClick={(e) => e.stopPropagation()}>
                  <ActionMenu
                    groups={[
                      {
                        actions: [
                          { icon: <Pencil />, label: t("Edit"), to: `/webhooks/${w.id}/edit` },
                          { icon: <Truck />, label: t("View deliveries"), to: `/webhooks/deliveries?webhook=${w.id}` },
                        ],
                      },
                      {
                        actions: [
                          canWrite && !w.applicationInstallationRef && { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => onDelete(w) },
                        ],
                      },
                    ]}
                  />
                </div>
              ),
            },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
