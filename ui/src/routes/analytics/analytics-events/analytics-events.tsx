import { Zap } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Section } from "@/components/common/section"
import { Combobox } from "@/components/inputs/combobox"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useAnalyticsEvents } from "@/hooks/api/analytics"
import { useQueryParams } from "@/hooks/use-query-params"

import { AnalyticsFilters, AnalyticsGuard, DateRangePicker, EventList, useAnalyticsFilters, useDateRange, useEventNames } from "../common"

const STEP = 100
const MAX = 1000

export const AnalyticsEvents = () => {
  const { t } = useTranslation()

  return (
    <SingleColumnPage title={t("Events")} icon={Zap}>
      <AnalyticsGuard>
        <Events />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

const Events = () => {
  const { t } = useTranslation()
  const range = useDateRange()
  const { filters, setFilters } = useAnalyticsFilters()
  const eventNames = useEventNames()
  const [params, setParams] = useQueryParams(["events"] as const)
  const [limit, setLimit] = useState(STEP)
  const events = params.events?.split("|").filter(Boolean) ?? []
  const { data, isPending, isFetching, error } = useAnalyticsEvents({ ...range.query, events, filters, limit })

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <DateRangePicker range={range} comparable={false} />
        <Combobox
          multiple
          className="min-h-7 w-48 text-xs"
          placeholder={t("All events")}
          options={eventNames}
          value={events}
          onChange={(value) => setParams({ events: value.join("|") })}
        />
        <AnalyticsFilters filters={filters} onChange={setFilters} />
      </div>
      <Section>
        <EventList events={data} isLoading={isPending} error={error} />
        {!!data && data.length >= limit && limit < MAX && (
          <div className="border-t p-2 text-center">
            <Button variant="ghost" size="sm" isLoading={isFetching} onClick={() => setLimit(limit + STEP)}>
              {t("Load more")}
            </Button>
          </div>
        )}
      </Section>
    </>
  )
}
