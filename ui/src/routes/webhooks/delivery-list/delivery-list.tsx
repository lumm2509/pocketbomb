import { RefreshCw, Trash2, Truck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { CardTitle, ChartState, formatNumber, MetricCard, TimeSeriesChart } from "@/components/charts"
import { ActionMenu } from "@/components/common/action-menu"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { DateRangePicker, useDateRange } from "@/components/filtering/date-range"
import { Combobox } from "@/components/inputs/combobox"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useDeliveries, useDeliveriesStats, useTruncateDeliveries, useWebhooks } from "@/hooks/api/webhooks"
import { toApiDate } from "@/hooks/use-date"
import { useQueryParams } from "@/hooks/use-query-params"
import { searchFilter } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import { filterValue, joinFilters } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { groupSeries } from "@/lib/time-buckets"
import { usePermissions } from "@/providers/permissions-provider"

import { useTopics } from "../common/topics"
import { DELIVERY_STATUSES, DeliveryStatus, ResponseStatus } from "../common/webhook-status"

type Stat = { date: string; group: string; total: number; success: number; failed: number; retrying: number; pending: number; avgDurationMs: number }

const FIELDS = "id,created,webhook,eventId,topic,topicName,status,attempts,nextAttemptAt,responseStatus,error,durationMs,test"
// fixed color slot of each status
const STATUS_COLORS: Record<string, number | string> = { success: 6, failed: 8, retrying: 4, pending: 1, disabled: "var(--chart-axis)" }

export const DeliveryList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const range = useDateRange("7d")
  const [params, setParams] = useQueryParams(["webhook", "status", "topic"] as const)
  const query = useDataTableQuery({ defaultSort: "-created", pageSize: 50 })
  const { data: webhooks } = useWebhooks()
  const { options: topicOptions, topicLabel } = useTopics()
  const { mutateAsync: truncate } = useTruncateDeliveries()

  const filter = joinFilters(
    `created >= "${toApiDate(range.from)}"`,
    `created <= "${toApiDate(range.to)}"`,
    params.webhook && `webhook = ${filterValue(params.webhook)}`,
    params.status && `status = ${filterValue(params.status)}`,
    params.topic && `topic = ${filterValue(params.topic)}`,
    searchFilter(query.q, ["id", "eventId", "topic", "error"])
  )
  const interval = range.interval === "hour" ? "hour" : "day"
  const list = useDeliveries({ page: query.page, perPage: query.perPage, sort: query.sort, filter, fields: FIELDS })
  const stats = useDeliveriesStats({ filter, interval, groupBy: "status" })

  const items = stats.data as Stat[] | undefined
  const count = (...statuses: string[]) => items?.reduce((sum, s) => (statuses.includes(s.group) ? sum + s.total : sum), 0)
  const total = items?.reduce((sum, s) => sum + s.total, 0)
  const completed = count("success", "failed", "disabled")
  const chart = groupSeries(items ?? [], { from: range.from, to: range.to, interval }, (s) => s.total, { order: DELIVERY_STATUSES })

  return (
    <SingleColumnPage
      title={t("Deliveries")}
      icon={Truck}
      actions={
        <>
          <Button
            variant="outline"
            size="icon"
            aria-label={t("Refresh")}
            onClick={() => {
              range.refresh()
              void queryClient.invalidateQueries({ queryKey: ["webhooks"] })
            }}
          >
            <RefreshCw />
          </Button>
          <ActionMenu
            groups={[
              {
                actions: [
                  permissions.can("webhooks", "write") && {
                    icon: <Trash2 />,
                    label: t("Delete the completed deliveries"),
                    destructive: true,
                    onClick: async () => {
                      const confirmed = await prompt({
                        title: t("Delete the completed deliveries?"),
                        description: t("The queued deliveries are kept."),
                        confirmText: t("Delete"),
                        destructive: true,
                      })
                      if (confirmed) {
                        await truncate().then(() => toast.success(t("Deliveries deleted")), toastError)
                      }
                    },
                  },
                ],
              },
            ]}
          />
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <DateRangePicker range={range} comparable={false} />
        <div className="w-48">
          <Combobox
            placeholder="Webhook"
            options={(webhooks ?? []).map((w) => ({ value: w.id, label: w.name }))}
            value={params.webhook ?? ""}
            onChange={(webhook) => setParams({ webhook: webhook || null })}
          />
        </div>
        <div className="w-48">
          <Combobox placeholder={t("Topic")} options={topicOptions.filter((o) => !o.value.includes("*"))} value={params.topic ?? ""} onChange={(topic) => setParams({ topic: topic || null })} />
        </div>
        <div className="w-36">
          <Combobox
            placeholder={t("Status")}
            options={DELIVERY_STATUSES.map((value) => ({ value, label: value }))}
            value={params.status ?? ""}
            onChange={(status) => setParams({ status: status || null })}
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard title={t("Deliveries")} value={total} />
        <MetricCard
          title={t("Success rate")}
          value={completed && count("success") !== undefined ? count("success")! / completed : completed}
          format={(v) => (completed ? `${(v * 100).toFixed(1)}%` : "–")}
        />
        <MetricCard title={t("Failed")} value={count("failed")} />
        <MetricCard title={t("In the queue")} value={count("pending", "retrying")} />
      </div>
      <Section className="p-4">
        <CardTitle>{t("Deliveries over time")}</CardTitle>
        <ChartState query={stats} isEmpty={!total} height={180}>
          <TimeSeriesChart
            variant="stacked"
            height={180}
            buckets={chart.buckets}
            interval={interval}
            series={chart.series.map((s) => ({ ...s, color: STATUS_COLORS[s.label] }))}
          />
        </ChartState>
      </Section>
      <Section>
        <DataTable
          data={list.data?.items}
          count={list.data?.totalItems}
          isLoading={list.isPending}
          error={list.error}
          query={query}
          searchPlaceholder={t("Search or filter, e.g. attempts > 1")}
          getRowId={(d) => d.id}
          rowHref={(d) => `/webhooks/deliveries/${d.id}${window.location.hash.match(/\?.*$/)?.[0] ?? ""}`}
          emptyState={<EmptyState icon={Truck} title={t("No deliveries for this date range")} />}
          columns={[
            { id: "status", header: t("Status"), enableSorting: true, cell: ({ row }) => <DeliveryStatus status={row.original.status} /> },
            {
              id: "topic",
              header: t("Topic"),
              enableSorting: true,
              cell: ({ row: { original: d } }) => (
                <span className="flex items-center gap-2 font-medium">
                  {d.topicName || topicLabel(d.topic)} {d.test && <StatusBadge>test</StatusBadge>}
                </span>
              ),
            },
            {
              id: "webhook",
              header: "Webhook",
              cell: ({ row }) => webhooks?.find((w) => w.id === row.original.webhook)?.name ?? <span className="text-muted-foreground">{row.original.webhook}</span>,
            },
            { id: "responseStatus", header: t("Response"), enableSorting: true, cell: ({ row }) => <ResponseStatus code={row.original.responseStatus} /> },
            { id: "attempts", header: t("Attempts"), enableSorting: true, cell: ({ row }) => row.original.attempts },
            { id: "durationMs", header: t("Duration"), enableSorting: true, cell: ({ row }) => `${formatNumber(row.original.durationMs)} ms` },
            { id: "created", header: t("Date"), enableSorting: true, cell: ({ row }) => <DateDisplay value={row.original.created} /> },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
