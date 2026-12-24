import { CircleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { isRouteErrorResponse, Link, Navigate, useLocation, useRouteError } from "react-router-dom"

import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { isFetchError } from "@/lib/js-sdk"

export const ErrorBoundary = () => {
  const { t } = useTranslation()
  const error = useRouteError()
  const location = useLocation()

  let status = 500
  if (isFetchError(error)) {
    if (error.status === 401) {
      return <Navigate to="/login" state={{ from: location }} replace />
    }
    status = error.status
  } else if (isRouteErrorResponse(error) || error instanceof Response) {
    status = error.status
  } else {
    console.error(error)
  }

  const title =
    status === 404 ? t("Page not found") : status === 403 ? t("You don't have access to this section") : t("Something went wrong")
  const description =
    status === 404
      ? t("The page or resource you are looking for doesn't exist.")
      : status === 403
        ? t("Ask an Owner to update your roles if you need access.")
        : (error as Error)?.message

  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <Section>
        <EmptyState icon={CircleAlert} title={title} description={description}>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => window.location.reload()}>
              {t("Reload")}
            </Button>
            <Button asChild>
              <Link to="/">{t("Home")}</Link>
            </Button>
          </div>
        </EmptyState>
      </Section>
    </div>
  )
}
