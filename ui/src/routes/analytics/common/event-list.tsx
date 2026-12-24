import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { DateDisplay } from "@/components/common/date-display"
import { JsonView } from "@/components/common/json-view-section"
import { SectionRow } from "@/components/common/section"
import { DataTable } from "@/components/data-table"
import { Drawer, RouteDrawer } from "@/components/modals"
import type { AnalyticsEvent } from "@/lib/js-sdk"

export const personHref = (id: string) => `/analytics/persons/${encodeURIComponent(id)}`

export const EventList = ({ events, isLoading, error }: { events?: AnalyticsEvent[]; isLoading: boolean; error: Error | null }) => {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<AnalyticsEvent | null>(null)

  return (
    <>
      <DataTable
        data={events}
        isLoading={isLoading}
        error={error}
        getRowId={(event) => event.uuid}
        onRowClick={setSelected}
        columns={[
          { id: "event", header: t("Event"), cell: ({ row }) => <span className="font-medium">{row.original.event}</span> },
          {
            id: "person",
            header: t("Person"),
            cell: ({ row }) => (
              <Link to={personHref(row.original.distinctId)} className="text-link hover:underline">
                {row.original.distinctId}
              </Link>
            ),
          },
          {
            id: "url",
            header: t("Page"),
            cell: ({ row }) => <span className="text-muted-foreground">{row.original.properties.$pathname ?? "–"}</span>,
          },
          { id: "lib", header: "SDK", cell: ({ row }) => <span className="text-muted-foreground">{row.original.properties.$lib ?? "–"}</span> },
          { id: "timestamp", header: t("Date"), cell: ({ row }) => <DateDisplay value={row.original.timestamp} /> },
        ]}
      />
      <Drawer open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        {selected && (
          <>
            <RouteDrawer.Header title={selected.event} description={selected.uuid} />
            <RouteDrawer.Body>
              <div className="rounded-lg border">
                <SectionRow title={t("Date")} value={<DateDisplay value={selected.timestamp} />} />
                <SectionRow title={t("Received")} value={<DateDisplay value={selected.receivedAt} />} />
                <SectionRow
                  title={t("Person")}
                  value={
                    <Link to={personHref(selected.distinctId)} className="text-link hover:underline">
                      {selected.distinctId}
                    </Link>
                  }
                />
                <SectionRow title={t("Session")} value={selected.sessionId || undefined} />
              </div>
              <h3 className="font-semibold">{t("Properties")}</h3>
              <JsonView data={selected.properties} maxHeight="none" />
            </RouteDrawer.Body>
          </>
        )}
      </Drawer>
    </>
  )
}
