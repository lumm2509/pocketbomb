import { ChartSpline } from "lucide-react"
import { useTranslation } from "react-i18next"

import { formatNumber, seriesColor, TimeSeriesChart } from "@/components/charts"
import { Section } from "@/components/common/section"
import { Combobox } from "@/components/inputs/combobox"
import { SingleColumnPage } from "@/components/layout/pages"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAnalyticsProperties, useAnalyticsTrends } from "@/hooks/api/analytics"
import { useQueryParams } from "@/hooks/use-query-params"
import type { AnalyticsInterval, AnalyticsMetric } from "@/lib/js-sdk"

import {
  AnalyticsFilters,
  AnalyticsGuard,
  ChartState,
  DateRangePicker,
  timezone,
  useAnalyticsFilters,
  useDateRange,
  useEventNames,
} from "../common"

type Variant = "line" | "bar" | "stacked"

/** Trends of any event, metric and breakdown (the exploration is stored in the url). */
export const AnalyticsExplore = () => {
  const { t } = useTranslation()

  return (
    <SingleColumnPage title={t("Explore")} icon={ChartSpline}>
      <AnalyticsGuard>
        <Explorer />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block space-y-1.5">
    <span className="font-medium">{label}</span>
    {children}
  </label>
)

const SelectInput = <T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: Record<T, string>; label: string }) => (
  <Select value={value} onValueChange={(v) => onChange(v as T)}>
    <SelectTrigger className="w-full" aria-label={label}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {Object.entries<string>(options).map(([key, text]) => (
        <SelectItem key={key} value={key}>
          {text}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
)

const Explorer = () => {
  const { t } = useTranslation()
  const range = useDateRange("30d")
  const { filters, setFilters } = useAnalyticsFilters()
  const eventNames = useEventNames()
  const { data: properties } = useAnalyticsProperties()
  const [params, setParams] = useQueryParams(["events", "metric", "property", "breakdown", "interval", "chart"] as const)

  const events = params.events?.split("|").filter(Boolean) ?? []
  const metric = (params.metric ?? "total") as AnalyticsMetric
  const interval = (params.interval ?? range.interval) as AnalyticsInterval
  const variant = (params.chart ?? "line") as Variant
  // split by event when more than one is selected
  const breakdown = params.breakdown ?? (events.length > 1 ? "event" : "")
  const needsProperty = metric === "sum" || metric === "avg"

  const trends = useAnalyticsTrends(
    { ...range.query, events, filters, metric, metricProperty: needsProperty ? params.property : undefined, breakdown, interval, timezone, limit: 7 },
    { enabled: !needsProperty || !!params.property }
  )

  const metrics: Record<AnalyticsMetric, string> = {
    total: t("Total count"),
    users: t("Unique visitors"),
    sessions: t("Sessions"),
    sum: t("Sum of a property"),
    avg: t("Average of a property"),
  }
  const series = (trends.data?.series ?? []).map((s, i) => ({
    key: `s${i}`,
    label: s.label || (breakdown ? t("(none)") : metrics[metric]),
    data: s.data,
    total: s.total,
  }))
  const total = series.reduce((sum, s) => sum + s.total, 0)
  const propertyOptions = (properties ?? []).map((p) => ({ value: p, label: p }))

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <Section className="space-y-4 p-4">
        <Field label={t("Events")}>
          <Combobox
            multiple
            placeholder={t("All events")}
            options={eventNames}
            value={events}
            onChange={(value) => setParams({ events: value.join("|") })}
          />
        </Field>
        <Field label={t("Metric")}>
          <SelectInput label={t("Metric")} value={metric} options={metrics} onChange={(v) => setParams({ metric: v === "total" ? null : v })} />
        </Field>
        {needsProperty && (
          <Field label={t("Numeric property")}>
            <Combobox options={propertyOptions} value={params.property ?? ""} onChange={(property) => setParams({ property })} />
          </Field>
        )}
        <Field label={t("Break down by")}>
          <Combobox
            placeholder={t("Nothing")}
            options={[{ value: "event", label: t("Event") }, ...propertyOptions]}
            value={breakdown}
            onChange={(value) => setParams({ breakdown: value })}
          />
        </Field>
        <Field label={t("Interval")}>
          <SelectInput<AnalyticsInterval | "auto">
            label={t("Interval")}
            value={(params.interval as AnalyticsInterval) ?? "auto"}
            options={{ auto: t("Automatic"), minute: t("Minute"), hour: t("Hour"), day: t("Day"), week: t("Week"), month: t("Month") }}
            onChange={(v) => setParams({ interval: v === "auto" ? null : v })}
          />
        </Field>
        <Field label={t("Chart")}>
          <SelectInput<Variant>
            label={t("Chart")}
            value={variant}
            options={{ line: t("Lines"), bar: t("Bars"), stacked: t("Stacked bars") }}
            onChange={(v) => setParams({ chart: v === "line" ? null : v })}
          />
        </Field>
      </Section>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2">
          <DateRangePicker range={range} comparable={false} />
          <AnalyticsFilters filters={filters} onChange={setFilters} />
        </div>
        <Section className="p-4">
          {needsProperty && !params.property ? (
            <p className="text-muted-foreground py-24 text-center">{t("Select the numeric property to aggregate.")}</p>
          ) : (
            <ChartState query={trends} isEmpty={!series.length} height={360}>
              <TimeSeriesChart buckets={trends.data?.buckets ?? []} interval={interval} series={series} variant={variant} height={340} />
            </ChartState>
          )}
        </Section>
        {series.length > 0 && (
          <Section>
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="h-8 pl-4 text-xs">{breakdown || t("Metric")}</TableHead>
                  <TableHead className="h-8 text-right text-xs">{metrics[metric]}</TableHead>
                  <TableHead className="h-8 w-24 pr-4 text-right text-xs">{metric === "avg" ? "" : "%"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {series.map((s, i) => (
                  <TableRow key={s.key}>
                    <TableCell className="pl-4">
                      <span className="mr-2 inline-block size-2 rounded-full" style={{ background: seriesColor({}, i) }} />
                      {s.label}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatNumber(s.total)}</TableCell>
                    <TableCell className="text-muted-foreground pr-4 text-right tabular-nums">
                      {metric !== "avg" && total > 0 && `${((s.total / total) * 100).toFixed(1)}%`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        )}
      </div>
    </div>
  )
}
