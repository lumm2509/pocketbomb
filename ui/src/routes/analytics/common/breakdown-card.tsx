import { useState } from "react"
import { useTranslation } from "react-i18next"

import { CardTitle, ChartState, formatNumber } from "@/components/charts"
import { Section } from "@/components/common/section"
import { useAnalyticsTop } from "@/hooks/api/analytics"
import type { AnalyticsQuery } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

export type BreakdownTab = { label: string; property: string; events?: string[] }

/** Ranking of the most common values of a property. */
export const BreakdownCard = ({
  title,
  tabs,
  query,
  onSelect,
  refetchInterval,
  emptyLabel,
}: {
  title: string
  tabs: BreakdownTab[]
  query: AnalyticsQuery
  onSelect?: (property: string, value: string) => void
  refetchInterval?: number
  emptyLabel?: string
}) => {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const tab = tabs[index]
  const result = useAnalyticsTop(
    { ...query, events: tab.events ?? query.events, property: tab.property, limit: 8 },
    { refetchInterval }
  )
  const max = Math.max(1, ...(result.data?.map((i) => i.events) ?? []))

  return (
    <Section className="p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        {tabs.length > 1 && (
          <div className="flex gap-1 text-xs">
            {tabs.map((item, i) => (
              <button
                key={item.property}
                type="button"
                className={cn("rounded-md px-2 py-0.5", i === index ? "bg-accent font-medium" : "text-muted-foreground hover:bg-muted")}
                onClick={() => setIndex(i)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <ChartState query={result} isEmpty={!result.data?.length} height={240}>
        <table className="w-full table-fixed">
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th className="pb-1 text-left font-normal">{tab.label}</th>
              <th className="w-20 pb-1 text-right font-normal">{t("Visitors")}</th>
              <th className="w-20 pr-2 pb-1 text-right font-normal">{t("Events")}</th>
            </tr>
          </thead>
          <tbody>
            {result.data?.map((item) => (
              <tr key={item.value} className="group">
                <td className="py-px">
                  <button
                    type="button"
                    disabled={!onSelect}
                    className="relative flex h-7 w-full items-center rounded-md px-2 text-left"
                    title={onSelect ? t("Filter by {{value}}", { value: item.value }) : item.value}
                    onClick={() => onSelect?.(tab.property, item.value)}
                  >
                    <span
                      className="bg-info-surface group-hover:bg-info-surface/70 absolute inset-y-0 left-0 rounded-md"
                      style={{ width: `${(item.events / max) * 100}%` }}
                    />
                    <span className="relative truncate">{item.value || emptyLabel || t("(none)")}</span>
                  </button>
                </td>
                <td className="text-right font-semibold tabular-nums">{formatNumber(item.users)}</td>
                <td className="text-muted-foreground pr-2 text-right tabular-nums">{formatNumber(item.events)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ChartState>
    </Section>
  )
}
