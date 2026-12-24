import { startOfDay, subMinutes } from "date-fns"
import { Radio } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { formatNumber, TimeSeriesChart } from "@/components/charts"
import { DateDisplay } from "@/components/common/date-display"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { useAnalyticsEvents, useAnalyticsOverview, useAnalyticsTrends } from "@/hooks/api/analytics"

import { AnalyticsGuard, BreakdownCard, CardTitle, ChartState, MetricCard, timezone } from "../common"

const REFRESH = 10_000

export const AnalyticsLive = () => {
  const { t } = useTranslation()

  return (
    <SingleColumnPage
      title={t("Live view")}
      icon={Radio}
      subtitle={
        <span className="flex items-center gap-1.5">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-600" />
          </span>
          {t("Just now")}
        </span>
      }
    >
      <AnalyticsGuard>
        <LiveDashboard />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

const LiveDashboard = () => {
  const { t } = useTranslation()
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => !document.hidden && setNow(new Date()), REFRESH)
    return () => clearInterval(timer)
  }, [])

  const to = now.toISOString()
  const recent = { from: subMinutes(now, 5).toISOString(), to }
  const halfHour = { from: subMinutes(now, 29).toISOString(), to }
  const today = { from: startOfDay(now).toISOString(), to }

  const active = useAnalyticsOverview(recent)
  const overview = useAnalyticsOverview(today)
  const trend = useAnalyticsTrends({ ...halfHour, interval: "minute", metric: "users", timezone })
  const events = useAnalyticsEvents({ ...halfHour, limit: 25 })

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <MetricCard title={t("Visitors right now")} hint={t("Active in the last 5 minutes")} value={active.data?.users} />
          <MetricCard title={t("Visitors today")} value={overview.data?.users} />
          <MetricCard title={t("Sessions today")} value={overview.data?.sessions} />
          <MetricCard title={t("Page views today")} value={overview.data?.pageviews} />
        </div>
        <Section className="p-4">
          <CardTitle>{t("Visitors per minute")}</CardTitle>
          <p className="text-muted-foreground mb-3 text-xs">{t("Last 30 minutes")}</p>
          <ChartState query={trend}>
            <TimeSeriesChart
              variant="bar"
              interval="minute"
              buckets={trend.data?.buckets ?? []}
              series={[{ key: "users", label: t("Visitors"), data: trend.data?.series[0]?.data ?? [] }]}
            />
          </ChartState>
        </Section>
        <div className="grid gap-4 md:grid-cols-2">
          <BreakdownCard title={t("Active pages")} query={halfHour} tabs={[{ label: t("Path"), property: "$pathname" }]} />
          <BreakdownCard
            title={t("Traffic sources")}
            query={halfHour}
            tabs={[
              { label: t("Referrer"), property: "$referring_domain" },
              { label: "UTM", property: "utm_source" },
            ]}
          />
        </div>
      </div>
      <Section className="h-fit">
        <div className="p-4 pb-2">
          <CardTitle>{t("Latest events")}</CardTitle>
        </div>
        <ChartState query={events} isEmpty={!events.data?.length}>
          <ul className="pb-2">
            {events.data?.map((event) => (
              <li key={event.uuid} className="odd:bg-muted mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{event.event}</div>
                  <div className="text-muted-foreground truncate text-xs">
                    {event.properties.$pathname ?? event.distinctId}
                  </div>
                </div>
                <span className="text-muted-foreground text-xs">
                  <DateDisplay value={event.timestamp} relative />
                </span>
              </li>
            ))}
          </ul>
        </ChartState>
        {!!events.data?.length && (
          <p className="text-muted-foreground border-t px-4 py-2 text-xs">
            {t("Showing the latest {{count}} events", { count: Number(formatNumber(events.data.length)) })}
          </p>
        )}
      </Section>
    </div>
  )
}
