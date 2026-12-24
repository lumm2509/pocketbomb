import { addDays, addHours, addMinutes, addMonths, addWeeks, startOfHour, startOfMinute } from "date-fns"

import type { AnalyticsInterval } from "@/lib/js-sdk"

const steps = { minute: addMinutes, hour: addHours, day: addDays, week: addWeeks, month: addMonths }

/** Start of the UTC bucket used by the logs stats endpoints. */
const startOf = (date: Date, interval: AnalyticsInterval) => {
  if (interval === "minute") {
    return startOfMinute(date)
  }
  if (interval === "hour") {
    return startOfHour(date)
  }
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

/** Fills the missing dates of a sparse series. */
export const fillBuckets = <T extends { date: string }>(items: T[], from: Date, to: Date, interval: AnalyticsInterval) => {
  const end = Math.min(to.getTime(), Date.now())
  const byTime = new Map<number, T[]>()
  for (const item of items) {
    const time = startOf(new Date(item.date.replace(" ", "T")), interval).getTime()
    byTime.set(time, [...(byTime.get(time) ?? []), item])
  }

  const buckets: string[] = []
  const values: T[][] = []
  for (let date = startOf(from, interval); date.getTime() <= end && buckets.length < 5000; date = steps[interval](date, 1)) {
    buckets.push(date.toISOString())
    values.push(byTime.get(date.getTime()) ?? [])
  }

  return { buckets, values }
}

/** Splits the stats items into chart series by their group (the smallest ones are merged into a single "other" series). */
export const groupSeries = <T extends { date: string; group: string }>(
  items: T[],
  range: { from: Date; to: Date; interval: AnalyticsInterval },
  value: (item: T) => number,
  { limit = 7, otherLabel = "Other", order }: { limit?: number; otherLabel?: string; order?: string[] } = {}
) => {
  const totals = new Map<string, number>()
  for (const item of items) {
    totals.set(item.group, (totals.get(item.group) ?? 0) + value(item))
  }

  const groups = order ? order.filter((g) => totals.has(g)) : [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)!)
  const visible = groups.slice(0, groups.length > limit ? limit - 1 : limit)
  const { buckets, values } = fillBuckets(items, range.from, range.to, range.interval)
  const sum = (list: T[], match: (group: string) => boolean) => list.reduce((acc, i) => (match(i.group) ? acc + value(i) : acc), 0)

  const series = visible.map((group) => ({ key: group || "none", label: group, data: values.map((v) => sum(v, (g) => g === group)), total: totals.get(group)! }))
  if (groups.length > visible.length) {
    const isOther = (g: string) => !visible.includes(g)
    series.push({ key: "__other", label: otherLabel, data: values.map((v) => sum(v, isOther)), total: sum(items, isOther) })
  }

  return { buckets, series }
}
