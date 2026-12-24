import { addMilliseconds, differenceInDays, endOfDay, startOfDay, subDays, subMilliseconds } from "date-fns"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { useDate } from "@/hooks/use-date"
import { useQueryParams } from "@/hooks/use-query-params"
import type { AnalyticsInterval } from "@/lib/js-sdk"

export const PRESETS = ["today", "yesterday", "7d", "30d", "90d", "365d"] as const
export type Preset = (typeof PRESETS)[number]

export const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone

export const autoInterval = (from: Date, to: Date): AnalyticsInterval => {
  const days = differenceInDays(to, from)
  return days < 2 ? "hour" : days <= 92 ? "day" : days <= 400 ? "week" : "month"
}

export const usePresetLabels = (): Record<Preset, string> => {
  const { t } = useTranslation()

  return {
    today: t("Today"),
    yesterday: t("Yesterday"),
    "7d": t("Last 7 days"),
    "30d": t("Last 30 days"),
    "90d": t("Last 90 days"),
    "365d": t("Last 365 days"),
  }
}

/** Date range (and its comparison with the previous period) stored in the url. */
export const useDateRange = (defaultPreset: Preset = "7d") => {
  const [params, setParams] = useQueryParams(["range", "from", "to", "compare"] as const)
  const [refreshedAt, setRefreshedAt] = useState(() => new Date())
  const labels = usePresetLabels()
  const { formatDate } = useDate()

  const isCustom = !!params.from && !!params.to
  const preset = (PRESETS as readonly string[]).includes(params.range ?? "") ? (params.range as Preset) : defaultPreset
  const isComparing = params.compare !== "0"

  const range = useMemo(() => {
    let from: Date
    let to: Date

    if (isCustom) {
      from = startOfDay(new Date(`${params.from}T00:00:00`))
      to = endOfDay(new Date(`${params.to}T00:00:00`))
    } else if (preset === "yesterday") {
      from = startOfDay(subDays(refreshedAt, 1))
      to = endOfDay(from)
    } else {
      to = endOfDay(refreshedAt)
      from = startOfDay(subDays(refreshedAt, preset === "today" ? 0 : parseInt(preset) - 1))
    }

    const duration = to.getTime() - from.getTime() + 1

    return {
      from,
      to,
      previousFrom: subMilliseconds(from, duration),
      previousTo: subMilliseconds(from, 1),
      // the days in progress are compared only with the same elapsed time
      previousElapsedTo: addMilliseconds(subMilliseconds(from, duration), Math.min(duration, refreshedAt.getTime() - from.getTime())),
      interval: autoInterval(from, to),
    }
  }, [isCustom, params.from, params.to, preset, refreshedAt])

  const formatPeriod = (from: Date, to: Date) =>
    differenceInDays(to, from) === 0 ? formatDate(from) : `${formatDate(from, "d MMM")} – ${formatDate(to)}`

  return {
    ...range,
    query: { from: range.from.toISOString(), to: range.to.toISOString() },
    previousQuery: { from: range.previousFrom.toISOString(), to: range.previousTo.toISOString() },
    previousElapsedQuery: { from: range.previousFrom.toISOString(), to: range.previousElapsedTo.toISOString() },
    preset: isCustom ? undefined : preset,
    label: isCustom ? formatPeriod(range.from, range.to) : labels[preset],
    periodLabel: formatPeriod(range.from, range.to),
    previousLabel: formatPeriod(range.previousFrom, range.previousTo),
    isComparing,
    refreshedAt,
    refresh: () => setRefreshedAt(new Date()),
    setPreset: (value: Preset) => setParams({ range: value === defaultPreset ? null : value, from: null, to: null }),
    setCustom: (from: string, to: string) => setParams({ range: null, from, to }),
    setCompare: (value: boolean) => setParams({ compare: value ? null : "0" }),
  }
}

export type DateRange = ReturnType<typeof useDateRange>
