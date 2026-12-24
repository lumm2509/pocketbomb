import { useEffect } from "react"

import { useSettings } from "@/hooks/api/settings"

export const useDocumentTitle = (title: string) => {
  const { settings } = useSettings()
  const appName = settings?.meta.appName || "PocketBomb"

  useEffect(() => {
    document.title = title ? `${title} · ${appName}` : appName
  }, [title, appName])
}
