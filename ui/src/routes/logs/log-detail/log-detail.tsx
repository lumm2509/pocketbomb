import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { DateDisplay } from "@/components/common/date-display"
import { JsonView } from "@/components/common/json-view-section"
import { SectionRow } from "@/components/common/section"
import { RouteDrawer } from "@/components/modals"
import { Skeleton } from "@/components/ui/skeleton"
import { useLog } from "@/hooks/api/logs"

import { LogLevel } from "../common/log-level"

export const LogDetail = () => {
  const { t } = useTranslation()
  const { id = "" } = useParams()
  const { data: log, error } = useLog(id)

  if (error) {
    throw error
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header title={log?.message ?? id} description={id} />
      <RouteDrawer.Body>
        {log ? (
          <>
            <div className="rounded-lg border">
              <SectionRow title={t("Level")} value={<LogLevel level={log.level} />} />
              <SectionRow title={t("Date")} value={<DateDisplay value={log.created} />} />
              {Object.entries(log.data ?? {})
                .filter(([, value]) => value !== null && value !== "" && typeof value !== "object")
                .map(([key, value]) => (
                  <SectionRow key={key} title={key} value={String(value)} />
                ))}
            </div>
            <JsonView data={log} maxHeight="none" />
          </>
        ) : (
          <Skeleton className="h-64" />
        )}
      </RouteDrawer.Body>
    </RouteDrawer>
  )
}
