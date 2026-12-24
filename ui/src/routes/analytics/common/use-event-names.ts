import { subDays } from "date-fns"
import { useState } from "react"

import { useAnalyticsTop } from "@/hooks/api/analytics"

/** Names of the events received in the last 90 days. */
export const useEventNames = () => {
  const [now] = useState(() => new Date())
  const { data } = useAnalyticsTop({
    from: subDays(now, 90).toISOString(),
    to: now.toISOString(),
    property: "event",
    limit: 200,
  })

  return (data ?? []).map((item) => ({ value: item.value, label: item.value }))
}
