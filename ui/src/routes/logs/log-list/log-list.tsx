import { RefreshCw, ScrollText, Settings2, Trash2 } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { CardTitle, ChartState, formatNumber, TimeSeriesChart } from "@/components/charts"
import { ActionMenu } from "@/components/common/action-menu"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { DateRangePicker, useDateRange } from "@/components/filtering/date-range"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useLogs, useLogStats, useTruncateLogs } from "@/hooks/api/logs"
import { toApiDate } from "@/hooks/use-date"
import { useQueryParams } from "@/hooks/use-query-params"
import { searchFilter } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import { joinFilters } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { fillBuckets } from "@/lib/time-buckets"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { LogLevel, logLevels } from "../common/log-level"

export const LogList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const range = useDateRange("7d")
  const query = useDataTableQuery({ defaultSort: "-@rowid", pageSize: 50 })
  const [params, setParams] = useQueryParams(["level", "staff"] as const)
  const { mutateAsync: truncate } = useTruncateLogs()

  const filter = joinFilters(
    `created >= "${toApiDate(range.from)}"`,
    `created <= "${toApiDate(range.to)}"`,
    params.level && `level = ${Number(params.level)}`,
    params.staff !== "1" && 'data.auth != "_superusers"',
    searchFilter(query.q, ["message", "data"])
  )
  const logs = useLogs({ page: query.page, perPage: query.perPage, sort: query.sort, filter, skipTotal: true })
  const stats = useLogStats(filter)
  const interval = range.interval === "hour" ? "hour" : "day"

  const chart = useMemo(() => fillBuckets(stats.data ?? [], range.from, range.to, interval), [stats.data, range.from, range.to, interval])
  const total = stats.data?.reduce((sum, item) => sum + item.total, 0) ?? 0

  return (
    <SingleColumnPage
      title={t("Logs")}
      icon={ScrollText}
      actions={
        <>
          <Button variant="outline" size="icon" aria-label={t("Refresh")} onClick={() => {
            range.refresh()
            void queryClient.invalidateQueries({ queryKey: ["logs"] })
          }}>
            <RefreshCw className={cn(logs.isFetching && "animate-spin")} />
          </Button>
          <ActionMenu
            groups={[
              { actions: [permissions.can("settings") && { icon: <Settings2 />, label: t("Logs settings"), to: "/settings/general" }] },
              {
                actions: [
                  permissions.can("logs", "write") && {
                    icon: <Trash2 />,
                    label: t("Delete all logs"),
                    destructive: true,
                    onClick: async () => {
                      if (await prompt({ title: t("Delete all logs?"), description: t("This action can't be undone."), confirmText: t("Delete"), destructive: true })) {
                        await truncate().then(() => toast.success(t("Logs deleted")), toastError)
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
        <div className="bg-card shadow-card flex rounded-lg p-0.5">
          {[{ value: "", label: t("All") }, ...logLevels.map((l) => ({ value: String(l.value), label: l.label }))].map(({ value, label }) => (
            <button
              key={label}
              type="button"
              aria-pressed={(params.level ?? "") === value}
              className={cn("h-6 rounded-md px-2 text-xs font-medium", (params.level ?? "") === value ? "bg-accent" : "text-muted-foreground")}
              onClick={() => setParams({ level: value || null })}
            >
              {label}
            </button>
          ))}
        </div>
        <Label className="flex items-center gap-2 text-xs">
          <Switch checked={params.staff === "1"} onCheckedChange={(v) => setParams({ staff: v ? "1" : null })} />
          {t("Include the staff requests")}
        </Label>
      </div>
      <Section className="p-4">
        <CardTitle>{t("Logs over time")}</CardTitle>
        <p className="mb-2 text-lg font-semibold">{formatNumber(total)}</p>
        <ChartState query={stats} isEmpty={!total} height={160}>
          <TimeSeriesChart variant="bar" height={160} buckets={chart.buckets} interval={interval} series={[{ key: "total", label: t("Logs"), data: chart.values.map((v) => v.reduce((sum, item) => sum + item.total, 0)) }]} />
        </ChartState>
      </Section>
      <Section>
        <DataTable
          data={logs.data?.items}
          count={query.q || params.level || total ? total : undefined}
          isLoading={logs.isPending}
          error={logs.error}
          query={query}
          searchPlaceholder={t("Search or filter, e.g. data.status >= 400")}
          getRowId={(log) => log.id}
          rowHref={(log) => `/logs/${log.id}${window.location.hash.match(/\?.*$/)?.[0] ?? ""}`}
          emptyState={<EmptyState icon={ScrollText} title={t("No logs for this date range")} />}
          columns={[
            { id: "level", header: t("Level"), enableSorting: true, cell: ({ row }) => <LogLevel level={row.original.level} /> },
            {
              id: "message",
              header: t("Message"),
              enableSorting: true,
              cell: ({ row }) => (
                <span className="font-medium">
                  {row.original.message}
                </span>
              ),
            },
            {
              id: "data.status",
              header: t("Status"),
              cell: ({ row: { original: { data } } }) =>
                data.status ? <StatusBadge color={data.status >= 500 ? "critical" : data.status >= 400 ? "warning" : "neutral"}>{data.status}</StatusBadge> : "",
            },
            { id: "data.execTime", header: t("Duration"), cell: ({ row }) => (row.original.data.execTime ? `${row.original.data.execTime.toFixed(1)} ms` : "") },
            { id: "data.userIP", header: "IP", cell: ({ row }) => <span className="text-muted-foreground">{row.original.data.userIP}</span> },
            { id: "created", header: t("Date"), enableSorting: true, cell: ({ row }) => <DateDisplay value={row.original.created} /> },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
