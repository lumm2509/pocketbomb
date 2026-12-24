import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Navigate, useLocation } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { Section } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { DashboardApp } from "@/dashboard-app"
import { sdk } from "@/lib/client"

/** Redirects to the hosted login page of the superusers (or shows the error of the last attempt). */
export const Login = () => {
  const { t } = useTranslation()
  const { state } = useLocation()
  const [error, setError] = useState(DashboardApp.authError)
  const [isRedirecting, setIsRedirecting] = useState(false)

  const signIn = async () => {
    DashboardApp.authError = ""
    setError("")
    setIsRedirecting(true)
    try {
      const from = state?.from
      await sdk.auth.login(from ? `#${from.pathname}${from.search ?? ""}` : "")
    } catch (e) {
      setError((e as Error).message)
      setIsRedirecting(false)
    }
  }

  useEffect(() => {
    if (!DashboardApp.authError && !sdk.authStore.record && !sdk.auth.isLoggingOut) {
      void signIn()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (sdk.authStore.record) {
    return <Navigate to="/" replace />
  }

  return (
    <Section className="space-y-5 p-8 text-center">
      <img src="./images/logo.svg" alt="" className="mx-auto h-10 dark:invert" />
      <h1 className="text-lg font-semibold">{t("Sign in to the dashboard")}</h1>
      {error && (
        <Callout variant="critical" className="text-left">
          {error}
        </Callout>
      )}
      <Button size="lg" className="w-full" isLoading={isRedirecting} onClick={signIn}>
        {isRedirecting ? t("Redirecting...") : t("Sign in")}
      </Button>
    </Section>
  )
}
