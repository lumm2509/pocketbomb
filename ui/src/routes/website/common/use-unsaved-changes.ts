import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useBlocker } from "react-router-dom"

import { prompt } from "@/components/common/prompt"

/** Asks before leaving the page with unsaved changes. */
export const useUnsavedChanges = (isDirty: boolean) => {
  const { t } = useTranslation()

  useEffect(() => {
    if (!isDirty) {
      return
    }
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", onUnload)
    return () => window.removeEventListener("beforeunload", onUnload)
  }, [isDirty])

  const blocker = useBlocker(isDirty)
  useEffect(() => {
    if (blocker.state === "blocked") {
      void prompt({ title: t("Discard the unsaved changes?"), confirmText: t("Discard"), destructive: true }).then((ok) => (ok ? blocker.proceed() : blocker.reset()))
    }
  }, [blocker.state])
}
