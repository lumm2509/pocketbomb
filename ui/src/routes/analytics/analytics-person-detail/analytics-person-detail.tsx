import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { CopyField } from "@/components/common/copy-button"
import { DateDisplay } from "@/components/common/date-display"
import { Section, SectionBody, SectionHeader, SectionRow } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { TwoColumnPage } from "@/components/layout/pages"
import { useAnalyticsEvents, useAnalyticsPerson } from "@/hooks/api/analytics"

import { personName } from "../analytics-person-list/analytics-person-list"
import { EventList } from "../common"

export const AnalyticsPersonDetail = () => {
  const { t } = useTranslation()
  const { id = "" } = useParams()
  const [now] = useState(() => new Date())
  const { data, error, isPending } = useAnalyticsPerson(id)
  const events = useAnalyticsEvents(
    {
      from: new Date(now.getTime() - 365 * 86_400_000).toISOString(),
      to: now.toISOString(),
      distinctIds: data?.distinctIds,
      limit: 100,
    },
    { enabled: !!data }
  )

  if (error) {
    throw error
  }

  const properties = Object.entries(data?.person?.properties ?? {}).filter(([key, value]) => value !== null && !key.startsWith("$initial_"))

  return (
    <TwoColumnPage
      title={personName(data?.person) || data?.id || id}
      breadcrumbs={[{ label: t("People"), to: "/analytics/persons" }]}
      subtitle={
        data?.person?.identified ? <StatusBadge color="success">{t("Identified")}</StatusBadge> : <StatusBadge>{t("Anonymous")}</StatusBadge>
      }
      sidebar={
        <>
          <Section>
            <SectionHeader title={t("Properties")} />
            {properties.length ? (
              properties.map(([key, value]) => (
                <SectionRow key={key} title={key} value={typeof value === "object" ? JSON.stringify(value) : String(value)} />
              ))
            ) : (
              <SectionBody className="text-muted-foreground">{isPending ? "…" : t("This person doesn't have properties.")}</SectionBody>
            )}
          </Section>
          <Section>
            <SectionHeader title={t("Identifiers")} description={t("Distinct ids merged in this person.")} />
            <SectionBody className="space-y-2">{data?.distinctIds.map((distinctId) => <CopyField key={distinctId} value={distinctId} />)}</SectionBody>
            {data?.person && <SectionRow title={t("First seen")} value={<DateDisplay value={data.person.created} />} />}
          </Section>
        </>
      }
    >
      <Section>
        <SectionHeader title={t("Activity")} description={t("Latest 100 events of the last year")} />
        <EventList events={events.data} isLoading={events.isPending} error={events.error} />
      </Section>
    </TwoColumnPage>
  )
}
