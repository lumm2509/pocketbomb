import { RotateCw } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { DateDisplay } from "@/components/common/date-display"
import { JsonView } from "@/components/common/json-view-section"
import { SectionRow } from "@/components/common/section"
import { RouteDrawer } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDelivery, useRedeliver, useWebhooks } from "@/hooks/api/webhooks"
import { toastError } from "@/lib/form-helpers"
import { usePermissions } from "@/providers/permissions-provider"

import { DeliveryStatus, ResponseStatus } from "../common/webhook-status"

const pretty = (body: unknown) => {
  if (typeof body !== "string") {
    return body ?? ""
  }
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

export const DeliveryDetail = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const navigate = useNavigate()
  const { id = "" } = useParams()
  const { data: delivery, error } = useDelivery(id)
  const { data: webhooks } = useWebhooks()
  const { mutate, isPending } = useRedeliver()

  if (error) {
    throw error
  }

  const isCompleted = ["success", "failed", "disabled"].includes(delivery?.status)
  const blockReason = delivery?.test
    ? t("The test deliveries can't be sent again.")
    : isCompleted
      ? ""
      : t("The delivery is still in the queue.")

  return (
    <RouteDrawer className="max-w-3xl">
      <RouteDrawer.Header title={delivery?.topicName || delivery?.topic || t("Delivery")} description={id} />
      <RouteDrawer.Body className="space-y-4">
        {!delivery && <Skeleton className="h-64" />}
        {delivery && (
          <>
            {delivery.error && <Callout variant="critical">{delivery.error}</Callout>}
            <div className="rounded-lg border">
              <SectionRow title={t("Status")} value={<DeliveryStatus status={delivery.status} />} />
              <SectionRow title={t("Response")} value={<ResponseStatus code={delivery.responseStatus} />} />
              <SectionRow
                title="Webhook"
                value={
                  <Link className="hover:underline" to={`/webhooks/${delivery.webhook}/edit`}>
                    {webhooks?.find((w) => w.id === delivery.webhook)?.name ?? delivery.webhook}
                  </Link>
                }
              />
              <SectionRow title={t("Event id")} value={<code className="text-xs">{delivery.eventId}</code>} />
              <SectionRow title={t("Attempts")} value={delivery.attempts} />
              {delivery.nextAttemptAt && !isCompleted && <SectionRow title={t("Next attempt")} value={<DateDisplay value={delivery.nextAttemptAt} />} />}
              <SectionRow title={t("Duration")} value={`${delivery.durationMs} ms`} />
              <SectionRow title={t("Triggered")} value={<DateDisplay value={delivery.triggeredAt} />} />
              {delivery.redeliveryOf && (
                <SectionRow
                  title={t("Redelivery of")}
                  value={
                    <Link className="hover:underline" to={`/webhooks/deliveries/${delivery.redeliveryOf}`}>
                      {delivery.redeliveryOf}
                    </Link>
                  }
                />
              )}
            </div>
            <Tabs defaultValue="request">
              <TabsList>
                <TabsTrigger value="request">{t("Request")}</TabsTrigger>
                <TabsTrigger value="response">{t("Response")}</TabsTrigger>
              </TabsList>
              {(["request", "response"] as const).map((key) => (
                <TabsContent key={key} value={key} className="space-y-3">
                  <h3 className="text-xs font-semibold">Headers</h3>
                  <JsonView data={pretty(delivery[`${key}Headers`]) || {}} />
                  <h3 className="text-xs font-semibold">Body</h3>
                  <JsonView data={pretty(delivery[`${key}Body`] || (key === "request" ? delivery.payload : ""))} maxHeight="none" />
                </TabsContent>
              ))}
            </Tabs>
          </>
        )}
      </RouteDrawer.Body>
      {delivery && permissions.can("webhooks", "write") && (
        <RouteDrawer.Footer>
          <Button
            variant="outline"
            disabled={!!blockReason}
            title={blockReason}
            isLoading={isPending}
            onClick={() =>
              mutate(id, {
                onSuccess: (result) => {
                  toast.success(t("Delivery queued"))
                  if (result?.id) {
                    navigate(`/webhooks/deliveries/${result.id}`)
                  }
                },
                onError: toastError,
              })
            }
          >
            <RotateCw /> {t("Send again")}
          </Button>
        </RouteDrawer.Footer>
      )}
    </RouteDrawer>
  )
}
