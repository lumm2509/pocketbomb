import { ArrowDown, Filter, Plus, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { formatNumber } from "@/components/charts"
import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { Combobox } from "@/components/inputs/combobox"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAnalyticsFunnel } from "@/hooks/api/analytics"
import { useQueryParams } from "@/hooks/use-query-params"

import { AnalyticsFilters, AnalyticsGuard, CardTitle, ChartState, DateRangePicker, useAnalyticsFilters, useDateRange, useEventNames } from "../common"

const MAX_STEPS = 10

export const AnalyticsFunnels = () => {
  const { t } = useTranslation()

  return (
    <SingleColumnPage title={t("Funnels")} icon={Filter}>
      <AnalyticsGuard>
        <Funnel />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

const Funnel = () => {
  const { t } = useTranslation()
  const range = useDateRange("30d")
  const { filters, setFilters } = useAnalyticsFilters()
  const eventNames = useEventNames()
  const [params, setParams] = useQueryParams(["steps", "window"] as const)

  const steps = params.steps !== undefined ? params.steps.split("|") : ["", ""]
  const days = Math.max(1, Number(params.window) || 14)
  const setSteps = (next: string[]) => setParams({ steps: next.join("|") || "|" })

  const isReady = steps.length > 1 && steps.every(Boolean)
  const funnel = useAnalyticsFunnel(
    { ...range.query, filters, steps: steps.map((event) => ({ event })), window: days * 86400 },
    { enabled: isReady }
  )
  const first = funnel.data?.[0]?.users ?? 0
  const last = funnel.data?.at(-1)?.users ?? 0

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <Section className="space-y-3 p-4">
        <CardTitle>{t("Steps")}</CardTitle>
        {steps.map((step, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="bg-secondary flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">{i + 1}</span>
            <Combobox
              className="min-w-0 flex-1"
              placeholder={t("Select an event")}
              options={eventNames}
              value={step}
              onChange={(value) => setSteps(steps.map((s, j) => (j === i ? value : s)))}
            />
            {steps.length > 2 && (
              <Button variant="ghost" size="icon-xs" aria-label={t("Remove step")} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
                <X />
              </Button>
            )}
          </div>
        ))}
        {steps.length < MAX_STEPS && (
          <Button variant="outline" size="sm" onClick={() => setSteps([...steps, ""])}>
            <Plus /> {t("Add step")}
          </Button>
        )}
        <label className="block space-y-1.5 border-t pt-3">
          <span className="font-medium">{t("Conversion window (days)")}</span>
          <Input type="number" min={1} value={days} onChange={(e) => setParams({ window: e.target.value })} />
        </label>
      </Section>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2">
          <DateRangePicker range={range} comparable={false} />
          <AnalyticsFilters filters={filters} onChange={setFilters} />
        </div>
        <Section className="p-4">
          {!isReady ? (
            <EmptyState
              icon={Filter}
              title={t("Measure a conversion")}
              description={t("Select at least 2 events to see how many people complete them in order.")}
            />
          ) : (
            <ChartState query={funnel} isEmpty={!first}>
              <div className="mb-4 flex items-baseline gap-2">
                <span className="text-xl font-semibold">{((last / first) * 100).toFixed(1)}%</span>
                <span className="text-muted-foreground">{t("total conversion")}</span>
              </div>
              <ol>
                {funnel.data?.map((step, i) => {
                  const previous = funnel.data[i - 1]?.users ?? step.users
                  const lost = previous - step.users
                  return (
                    <li key={i}>
                      {i > 0 && (
                        <div className="text-muted-foreground flex items-center gap-1.5 py-2 pl-2 text-xs">
                          <ArrowDown className="size-3.5" />
                          {t("{{percent}}% continued, {{lost}} dropped off", {
                            percent: previous ? ((step.users / previous) * 100).toFixed(1) : 0,
                            lost: formatNumber(lost),
                          })}
                        </div>
                      )}
                      <div className="mb-1 flex justify-between gap-3">
                        <span className="truncate font-medium">
                          {i + 1}. {step.event}
                        </span>
                        <span className="tabular-nums">
                          <strong>{formatNumber(step.users)}</strong>{" "}
                          <span className="text-muted-foreground">({((step.users / first) * 100).toFixed(1)}%)</span>
                        </span>
                      </div>
                      <div className="bg-muted h-7 overflow-hidden rounded">
                        <div className="h-full rounded-r" style={{ width: `${(step.users / first) * 100}%`, background: "var(--chart-1)" }} />
                      </div>
                    </li>
                  )
                })}
              </ol>
            </ChartState>
          )}
        </Section>
      </div>
    </div>
  )
}
