import { format } from "date-fns"
import { useTranslation } from "react-i18next"
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { useDate } from "@/hooks/use-date"
import type { AnalyticsInterval } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

export type ChartSeries = {
  key: string
  label: string
  data: number[]
  /** Categorical color slot (1-8), assigned in fixed order by default, or CSS color of a series that represents a status. */
  color?: number | string
  /** Dashed and lighter comparison series. */
  previous?: boolean
}

export type TimeSeriesChartProps = {
  buckets: string[]
  interval: AnalyticsInterval
  series: ChartSeries[]
  variant?: "line" | "bar" | "stacked"
  height?: number
  formatValue?: (value: number) => string
  className?: string
}

export const MAX_SERIES = 8

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 })

export const formatNumber = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })

export const seriesColor = (series: Pick<ChartSeries, "color" | "previous">, index: number) =>
  series.previous
    ? "var(--chart-previous)"
    : typeof series.color === "string"
      ? series.color
      : `var(--chart-${series.color ?? Math.min(index + 1, MAX_SERIES)})`

const tickPattern: Record<AnalyticsInterval, string> = { minute: "HH:mm", hour: "HH:mm", day: "d MMM", week: "d MMM", month: "MMM yyyy" }
const labelPattern: Record<AnalyticsInterval, string> = {
  minute: "d MMM, HH:mm",
  hour: "EEE d MMM, HH:mm",
  day: "EEE d MMM yyyy",
  week: "d MMM yyyy",
  month: "MMMM yyyy",
}

export const TimeSeriesChart = ({
  buckets,
  interval,
  series,
  variant = "line",
  height = 260,
  formatValue = formatNumber,
  className,
}: TimeSeriesChartProps) => {
  const { t } = useTranslation()
  const { locale } = useDate()

  const data = buckets.map((bucket, i) => ({
    bucket,
    ...Object.fromEntries(series.map((s) => [s.key, s.data[i] ?? null])),
  }))
  const formatTick = (value: string) => format(new Date(value), tickPattern[interval], { locale })
  const isMultiDayHour = interval === "hour" && buckets.length > 24

  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
      <XAxis
        dataKey="bucket"
        tickFormatter={(v) => (isMultiDayHour ? format(new Date(v), "d MMM HH:mm", { locale }) : formatTick(v))}
        tickLine={false}
        axisLine={{ stroke: "var(--chart-grid)" }}
        tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
        minTickGap={32}
        tickMargin={8}
      />
      <YAxis
        width={44}
        allowDecimals={false}
        tickFormatter={(v) => compact.format(v)}
        tickLine={false}
        axisLine={false}
        tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
      />
      <Tooltip
        isAnimationActive={false}
        cursor={variant === "line" ? { stroke: "var(--chart-axis)", strokeWidth: 1 } : { fill: "var(--accent)" }}
        content={({ active, payload, label }) =>
          active && payload?.length ? (
            <div className="bg-popover min-w-36 rounded-lg border px-3 py-2 text-xs shadow-lg">
              <div className="text-muted-foreground mb-1">{format(new Date(String(label)), labelPattern[interval], { locale })}</div>
              {series.map((s, i) => (
                <div key={s.key} className="flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ background: seriesColor(s, i) }} />
                  <span className="max-w-48 truncate">{s.label}</span>
                  <span className="ml-auto pl-3 font-semibold tabular-nums">
                    {formatValue(Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0))}
                  </span>
                </div>
              ))}
            </div>
          ) : null
        }
      />
    </>
  )

  const margin = { top: 8, right: 8, bottom: 0, left: 0 }

  return (
    <figure className={className} aria-label={series.map((s) => s.label).join(", ") || t("No data")}>
      <ResponsiveContainer width="100%" height={height}>
        {variant === "line" ? (
          <LineChart data={data} margin={margin}>
            {axes}
            {/* the previous period stays behind the current one */}
            {series
              .map((s, i) => ({ s, i }))
              .sort((a, b) => Number(!!b.s.previous) - Number(!!a.s.previous))
              .map(({ s, i }) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  stroke={seriesColor(s, i)}
                  strokeWidth={2}
                  strokeDasharray={s.previous ? "3 4" : undefined}
                  strokeLinecap="round"
                  dot={buckets.length === 1}
                  activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
          </LineChart>
        ) : (
          <BarChart data={data} margin={margin} barCategoryGap="20%" barGap={2}>
            {axes}
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                fill={seriesColor(s, i)}
                stackId={variant === "stacked" ? "stack" : undefined}
                stroke={variant === "stacked" ? "var(--card)" : undefined}
                strokeWidth={variant === "stacked" ? 1 : undefined}
                radius={variant === "stacked" ? 0 : [4, 4, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
      {series.length > 1 && (
        <figcaption className={cn("mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs")}>
          {series.map((s, i) => (
            <span key={s.key} className="text-muted-foreground flex max-w-56 items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ background: seriesColor(s, i) }} />
              <span className="truncate">{s.label}</span>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  )
}
