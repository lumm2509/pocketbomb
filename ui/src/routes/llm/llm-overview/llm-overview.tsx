import { Sparkles } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { CardTitle, ChartState, formatNumber, MetricCard, TimeSeriesChart } from "@/components/charts"
import { DateDisplay } from "@/components/common/date-display"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { type LLMStat, type LLMTopUser, useLLMStats, useLLMTopUsers } from "@/hooks/api/llm"
import { fillBuckets, groupSeries } from "@/lib/time-buckets"

import { LLMActions, LLMDisabledNotice } from "../common/llm-actions"
import { formatDuration } from "../common/llm-status"
import { LLMFilters, useLLMFilters } from "../common/use-llm-filters"

type Metric = "requests" | "tokens" | "errors" | "duration"

const tokens = (s: LLMStat) => s.inputTokens + s.outputTokens
const add = (items: LLMStat[] | undefined, value: (s: LLMStat) => number) => items?.reduce((sum, item) => sum + value(item), 0)

export const LLMOverview = () => {
  const { t } = useTranslation()
  const filters = useLLMFilters()
  const { filter, interval, range } = filters
  const [metric, setMetric] = useState<Metric>("requests")
  const [groupBy, setGroupBy] = useState("model")

  const totals = useLLMStats({ filter, interval })
  const grouped = useLLMStats({ filter, interval, groupBy })
  const users = useLLMTopUsers({ filter, limit: 10 })

  const requests = add(totals.data, (s) => s.requests)
  const period = { from: range.from, to: range.to, interval }
  const values: Record<Exclude<Metric, "duration">, (s: LLMStat) => number> = { requests: (s) => s.requests, tokens, errors: (s) => s.errors + s.denied }
  const trend = (value: (s: LLMStat) => number) =>
    totals.data && fillBuckets(totals.data, range.from, range.to, interval).values.map((v) => add(v, value) ?? 0)

  const groups: Record<string, string> = { model: t("Model"), profile: t("Profile"), provider: t("Provider"), status: t("Status") }

  let chart = { buckets: [] as string[], series: [] as { key: string; label: string; data: number[] }[] }
  if (metric === "duration" && totals.data) {
    const { buckets, values: byBucket } = fillBuckets(totals.data, range.from, range.to, interval)
    chart = {
      buckets,
      series: [
        { key: "p50", label: "p50", data: byBucket.map((v) => v[0]?.p50DurationMs ?? 0) },
        { key: "p95", label: "p95", data: byBucket.map((v) => v[0]?.p95DurationMs ?? 0) },
      ],
    }
  } else if (metric !== "duration") {
    chart = groupSeries(grouped.data ?? [], period, values[metric], { otherLabel: t("Other") })
    chart.series = chart.series.map((s) => ({ ...s, label: s.label || t("(none)") }))
  }

  const table = [...new Set(grouped.data?.map((s) => s.group))]
    .map((group) => {
      const items = grouped.data!.filter((s) => s.group === group)
      const count = add(items, (s) => s.requests)!
      return {
        group,
        requests: count,
        input: add(items, (s) => s.inputTokens)!,
        output: add(items, (s) => s.outputTokens)!,
        errors: add(items, values.errors)!,
        duration: count ? add(items, (s) => s.avgDurationMs * s.requests)! / count : 0,
      }
    })
    .sort((a, b) => b.requests - a.requests)

  const metrics: { key: Metric; title: string; value?: number; trend?: number[]; format?: (v: number) => string }[] = [
    { key: "requests", title: t("Requests"), value: requests, trend: trend(values.requests) },
    { key: "tokens", title: t("Tokens"), value: add(totals.data, tokens), trend: trend(tokens) },
    { key: "errors", title: t("Errors and denied"), value: add(totals.data, values.errors), trend: trend(values.errors) },
    {
      key: "duration",
      title: t("Average duration"),
      value: totals.data && (requests ? add(totals.data, (s) => s.avgDurationMs * s.requests)! / requests : 0),
      trend: trend((s) => s.avgDurationMs),
      format: formatDuration,
    },
  ]

  return (
    <SingleColumnPage title="LLM" icon={Sparkles} actions={<LLMActions onRefresh={range.refresh} />}>
      <LLMDisabledNotice />
      <LLMFilters filters={filters} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ key, ...props }) => (
          <MetricCard key={key} {...props} isActive={metric === key} onClick={() => setMetric(key)} />
        ))}
      </div>
      <Section className="p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <CardTitle>{metrics.find((m) => m.key === metric)!.title}</CardTitle>
          {metric !== "duration" && (
            <Select value={groupBy} onValueChange={setGroupBy}>
              <SelectTrigger size="sm" aria-label={t("Group by")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(groups).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <ChartState query={metric === "duration" ? totals : grouped} isEmpty={!requests}>
          <TimeSeriesChart
            {...chart}
            interval={interval}
            variant={metric === "duration" ? "line" : "stacked"}
            formatValue={metric === "duration" ? formatDuration : undefined}
          />
        </ChartState>
      </Section>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section>
          <div className="p-4">
            <CardTitle>{t("Usage by {{group}}", { group: groups[groupBy].toLowerCase() })}</CardTitle>
          </div>
          <UsageTable
            isEmpty={!table.length}
            head={[groups[groupBy], t("Requests"), t("Input"), t("Output"), t("Errors"), t("Average")]}
            rows={table.map((row) => [row.group || t("(none)"), formatNumber(row.requests), formatNumber(row.input), formatNumber(row.output), formatNumber(row.errors), formatDuration(row.duration)])}
          />
        </Section>
        <Section>
          <div className="p-4">
            <CardTitle>{t("Top users")}</CardTitle>
          </div>
          <UsageTable
            isEmpty={!users.data?.length}
            head={[t("User"), t("Requests"), t("Tokens"), t("Last call")]}
            rows={(users.data ?? []).map((user) => [
              <TopUser key="user" user={user} />,
              formatNumber(user.requests),
              formatNumber(user.totalTokens),
              <DateDisplay key="date" value={user.lastCall} />,
            ])}
          />
        </Section>
      </div>
    </SingleColumnPage>
  )
}

const TopUser = ({ user }: { user: LLMTopUser }) => {
  const { t } = useTranslation()
  const query = user.authRecord ? `authRecord=${encodeURIComponent(user.authRecord)}` : `ip=${encodeURIComponent(user.ip)}`

  return (
    <Link to={`/llm/logs?${query}`} className="hover:underline">
      {user.authRecord ? `${user.authCollection}/${user.authRecord}` : user.ip || t("Guest")}
    </Link>
  )
}

const UsageTable = ({ head, rows, isEmpty }: { head: string[]; rows: React.ReactNode[][]; isEmpty: boolean }) => {
  const { t } = useTranslation()

  if (isEmpty) {
    return <p className="text-muted-foreground px-4 pt-6 pb-10 text-center">{t("No data for this date range")}</p>
  }

  return (
    <Table>
      <TableHeader className="bg-muted">
        <TableRow>
          {head.map((label, i) => (
            <TableHead key={label} className={i ? "h-8 text-right text-xs last:pr-4" : "h-8 pl-4 text-xs"}>
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, r) => (
          <TableRow key={r}>
            {row.map((cell, i) => (
              <TableCell key={i} className={i ? "text-right tabular-nums last:pr-4" : "max-w-60 truncate pl-4 font-medium"}>
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
