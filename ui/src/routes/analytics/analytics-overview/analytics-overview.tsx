import { ChartNoAxesColumn } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { formatNumber, TimeSeriesChart } from "@/components/charts"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useAnalyticsOverview, useAnalyticsTrends } from "@/hooks/api/analytics"
import { useDate } from "@/hooks/use-date"
import type { AnalyticsQuery } from "@/lib/js-sdk"

import {
  AnalyticsFilters,
  AnalyticsGuard,
  BreakdownCard,
  CardTitle,
  ChartState,
  DateRangePicker,
  Delta,
  MetricCard,
  timezone,
  useAnalyticsFilters,
  useDateRange,
  WaitingForEvents,
} from "../common"

export const formatPercent = (value: number) => `${(value * 100).toFixed(1)}%`

export const formatDuration = (seconds: number) => {
  const s = Math.round(seconds)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export const AnalyticsOverviewPage = () => {
  const { t } = useTranslation()
  const { formatDate } = useDate()
  const range = useDateRange()
  const { filters, setFilters } = useAnalyticsFilters()

  return (
    <SingleColumnPage
      title={t("Analytics")}
      icon={ChartNoAxesColumn}
      subtitle={`${t("Last updated")}: ${formatDate(range.refreshedAt, "HH:mm")}`}
      actions={
        <Button asChild>
          <Link to="/analytics/explore">{t("New exploration")}</Link>
        </Button>
      }
    >
      <AnalyticsGuard>
        <div className="flex flex-wrap gap-2">
          <DateRangePicker range={range} />
          <AnalyticsFilters filters={filters} onChange={setFilters} />
        </div>
        <OverviewDashboard range={range} filters={filters} />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

type MetricKey = "users" | "pageviews" | "sessions"

const PAGEVIEW = ["$pageview"]

const OverviewDashboard = ({ range, filters }: { range: ReturnType<typeof useDateRange>; filters: AnalyticsQuery["filters"] }) => {
  const { t } = useTranslation()
  const { addFilter } = useAnalyticsFilters()
  const [metric, setMetric] = useState<MetricKey>("users")

  const query = { ...range.query, filters }
  const overview = useAnalyticsOverview(query)
  const previous = useAnalyticsOverview({ ...range.previousElapsedQuery, filters }, { enabled: range.isComparing })
  const compared = range.isComparing ? previous.data : undefined

  const trendQueries: Record<MetricKey, { metric: "users" | "total" | "sessions"; events?: string[] }> = {
    users: { metric: "users" },
    pageviews: { metric: "total", events: PAGEVIEW },
    sessions: { metric: "sessions" },
  }
  const base = { interval: range.interval, timezone }
  const users = useAnalyticsTrends({ ...query, ...base, ...trendQueries.users })
  const pageviews = useAnalyticsTrends({ ...query, ...base, ...trendQueries.pageviews })
  const sessions = useAnalyticsTrends({ ...query, ...base, ...trendQueries.sessions })
  const current = { users, pageviews, sessions }[metric]
  const previousTrend = useAnalyticsTrends(
    { ...range.previousQuery, filters, ...base, ...trendQueries[metric] },
    { enabled: range.isComparing }
  )

  const labels: Record<MetricKey, string> = {
    users: t("Unique visitors"),
    pageviews: t("Page views"),
    sessions: t("Sessions"),
  }

  // don't draw the not started intervals
  const now = Date.now()
  const data = (current.data?.series[0]?.data ?? []).filter((_, i) => new Date(current.data!.buckets[i]).getTime() <= now)
  const series = [
    { key: "current", label: range.periodLabel, data, color: 1 },
    ...(range.isComparing
      ? [{ key: "previous", label: range.previousLabel, data: previousTrend.data?.series[0]?.data ?? [], previous: true }]
      : []),
  ]

  const isEmpty = overview.data?.events === 0
  if (isEmpty && !filters?.length) {
    return <WaitingForEvents />
  }

  const breakdown: { label: string; value?: number; previous?: number; format?: (v: number) => string; inverted?: boolean }[] = [
    { label: t("Unique visitors"), value: overview.data?.users, previous: compared?.users },
    { label: t("Sessions"), value: overview.data?.sessions, previous: compared?.sessions },
    { label: t("Page views"), value: overview.data?.pageviews, previous: compared?.pageviews },
    { label: t("All events"), value: overview.data?.events, previous: compared?.events },
    {
      label: t("Views per session"),
      value: overview.data && (overview.data.sessions ? overview.data.pageviews / overview.data.sessions : 0),
      previous: compared && (compared.sessions ? compared.pageviews / compared.sessions : 0),
      format: (v) => v.toFixed(2),
    },
    { label: t("Bounce rate"), value: overview.data?.bounceRate, previous: compared?.bounceRate, format: formatPercent, inverted: true },
    { label: t("Session duration"), value: overview.data?.avgSessionDuration, previous: compared?.avgSessionDuration, format: formatDuration },
  ]

  const onSelect = (property: string, value: string) =>
    addFilter(value ? { property, operator: "eq", value } : { property, operator: "not_set" })

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(["users", "pageviews", "sessions"] as const).map((key) => (
          <MetricCard
            key={key}
            title={labels[key]}
            value={overview.data?.[key]}
            previous={compared?.[key]}
            trend={{ users, pageviews, sessions }[key].data?.series[0]?.data ?? []}
            isActive={metric === key}
            onClick={() => setMetric(key)}
          />
        ))}
        <MetricCard
          title={t("Bounce rate")}
          hint={t("Sessions with a single page view")}
          value={overview.data?.bounceRate}
          previous={compared?.bounceRate}
          format={formatPercent}
          inverted
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section className="p-4 lg:col-span-2">
          <CardTitle>{t("{{metric}} over time", { metric: labels[metric] })}</CardTitle>
          <div className="mt-1 mb-3 flex items-baseline gap-2">
            <span className="text-xl font-semibold">{formatNumber(overview.data?.[metric] ?? 0)}</span>
            {range.isComparing && <Delta value={overview.data?.[metric]} previous={compared?.[metric]} />}
          </div>
          <ChartState query={current} isEmpty={isEmpty}>
            <TimeSeriesChart buckets={current.data?.buckets ?? []} interval={range.interval} series={series} />
          </ChartState>
        </Section>
        <Section className="p-4">
          <CardTitle>{t("Traffic summary")}</CardTitle>
          <dl className="mt-3">
            {breakdown.map(({ label, value, previous: prev, format = formatNumber, inverted }) => (
              <div key={label} className="odd:bg-muted flex h-10 items-center gap-3 rounded-lg px-2">
                <dt className="flex-1 truncate">{label}</dt>
                <dd className="font-semibold tabular-nums">{value === undefined ? "—" : format(value)}</dd>
                <dd className="w-14 text-right">
                  <Delta value={value} previous={prev} inverted={inverted} />
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <BreakdownCard title={t("Top pages")} query={query} onSelect={onSelect} tabs={[{ label: t("Path"), property: "$pathname", events: PAGEVIEW }]} />
        <BreakdownCard
          title={t("Traffic sources")}
          query={query}
          onSelect={onSelect}
          tabs={[
            { label: t("Referrer"), property: "$referring_domain" },
            { label: "UTM", property: "utm_source" },
          ]}
        />
        <BreakdownCard title={t("Top events")} query={query} tabs={[{ label: t("Event"), property: "event" }]} />
        <BreakdownCard
          title={t("Technology")}
          query={query}
          onSelect={onSelect}
          tabs={[
            { label: t("Browser"), property: "$browser" },
            { label: t("OS"), property: "$os" },
          ]}
        />
        <BreakdownCard title={t("Devices")} query={query} onSelect={onSelect} tabs={[{ label: t("Type"), property: "$device_type" }]} />
        <BreakdownCard title={t("SDKs")} query={query} onSelect={onSelect} tabs={[{ label: t("Library"), property: "$lib" }]} />
      </div>
    </>
  )
}
