import type { UseQueryResult } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { Sparkline } from "./sparkline"
import { formatNumber } from "./time-series-chart"

/** Card title with an optional explanation. */
export const CardTitle = ({ children, hint }: { children: ReactNode; hint?: string }) => (
  <h2 className={cn("w-fit text-[13px] font-semibold", hint && "cursor-help border-b-2 border-dotted")} title={hint}>
    {children}
  </h2>
)

/** Relative change against the previous period. */
export const Delta = ({ value, previous, inverted }: { value?: number; previous?: number; inverted?: boolean }) => {
  if (value === undefined || previous === undefined || !previous) {
    return <span className="text-muted-foreground">—</span>
  }

  const change = (value - previous) / previous
  const percent = Math.abs(change) < 0.0005 ? 0 : change
  const isGood = inverted ? percent < 0 : percent > 0

  return (
    <span className={cn("text-xs font-medium tabular-nums", !percent ? "text-muted-foreground" : isGood ? "text-success" : "text-critical")}>
      {percent > 0 ? "↗" : percent < 0 ? "↘" : ""} {Math.abs(percent * 100).toFixed(Math.abs(percent) < 0.1 ? 1 : 0)}%
    </span>
  )
}

type MetricCardProps = {
  title: string
  hint?: string
  value?: number
  previous?: number
  format?: (value: number) => string
  inverted?: boolean
  trend?: number[]
  isActive?: boolean
  onClick?: () => void
}

export const MetricCard = ({ title, hint, value, previous, format = formatNumber, inverted, trend, isActive, onClick }: MetricCardProps) => {
  const Comp = onClick ? "button" : "div"

  return (
    <Comp
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": isActive } : {})}
      className={cn(
        "bg-card shadow-card flex items-end justify-between gap-3 rounded-xl p-4 text-left outline-none focus-visible:ring-2",
        isActive && "ring-foreground/70 ring-2"
      )}
    >
      <div className="min-w-0">
        <CardTitle hint={hint}>{title}</CardTitle>
        <div className="mt-1 flex items-baseline gap-2">
          {value === undefined ? <Skeleton className="h-5 w-16" /> : <span className="text-base font-semibold">{format(value)}</span>}
          {previous !== undefined && <Delta value={value} previous={previous} inverted={inverted} />}
        </div>
      </div>
      {trend && <Sparkline data={trend} />}
    </Comp>
  )
}

/** Wrapper of the query states of a chart. */
export const ChartState = ({ query, isEmpty, height = 260, children }: { query: UseQueryResult; isEmpty?: boolean; height?: number; children: ReactNode }) => {
  const { t } = useTranslation()

  if (query.isPending) {
    return <Skeleton style={{ height }} />
  }
  if (query.isError || isEmpty) {
    return (
      <div className="text-muted-foreground flex items-center justify-center px-6 text-center" style={{ height }}>
        {query.isError ? (query.error as Error).message : t("No data for this date range")}
      </div>
    )
  }

  return <div className={cn("transition-opacity", query.isPlaceholderData && "opacity-50")}>{children}</div>
}
