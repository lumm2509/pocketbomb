import { KeyRound, RotateCw, Send } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { prompt } from "@/components/common/prompt"
import { RouteDrawer, useRouteModal } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useTestWebhook, useWebhooks } from "@/hooks/api/webhooks"
import { sdk } from "@/lib/client"
import { errorText, toastError } from "@/lib/form-helpers"
import type { RecordModel } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { WebhookSecretDialog } from "../common/secret-dialog"
import { useTopics } from "../common/topics"
import { WebhookForm } from "../common/webhook-form"
import { DeliveryStatus, ResponseStatus } from "../common/webhook-status"

export const WebhookEdit = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const { data, error } = useWebhooks()
  const webhook = data?.find((w) => w.id === id)

  if (error) {
    throw error
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header title={webhook?.name ?? t("Webhook")} description={id} />
      {webhook ? (
        <EditForm webhook={webhook} />
      ) : (
        <RouteDrawer.Body>{data ? <Callout variant="critical">{t("The webhook doesn't exist.")}</Callout> : <Skeleton className="h-64" />}</RouteDrawer.Body>
      )}
    </RouteDrawer>
  )
}

const EditForm = ({ webhook }: { webhook: RecordModel }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { handleSuccess } = useRouteModal()
  const [secret, setSecret] = useState<string>()

  return (
    <WebhookForm webhook={webhook} onSaved={() => handleSuccess()}>
      {permissions.can("webhooks", "write") && (
        <>
          <div className="space-y-2 border-t pt-4">
            <h3 className="font-semibold">{t("Signing secret")}</h3>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => sdk.admin.webhooks.revealSecret(webhook.id).then((r) => setSecret(r.secret), toastError)}
              >
                <KeyRound /> {t("Reveal")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const confirmed = await prompt({
                    title: t("Rotate the signing secret?"),
                    description: t("The current secret stops working immediately, the receiver must be updated with the new one."),
                    confirmText: t("Rotate"),
                    destructive: true,
                  })
                  if (confirmed) {
                    await sdk.admin.webhooks.rotateSecret(webhook.id).then((r) => setSecret(r.secret), toastError)
                  }
                }}
              >
                <RotateCw /> {t("Rotate")}
              </Button>
            </div>
          </div>
          <TestSection webhook={webhook} />
        </>
      )}
      {secret && <WebhookSecretDialog secret={secret} onClose={() => setSecret(undefined)} />}
    </WebhookForm>
  )
}

const TestSection = ({ webhook }: { webhook: RecordModel }) => {
  const { t } = useTranslation()
  const { testTopics } = useTopics()
  const { mutate, data, error, isPending } = useTestWebhook(webhook.id)
  const options = testTopics(webhook.topics ?? [])
  const [topic, setTopic] = useState("")

  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="font-semibold">{t("Send a test")}</h3>
      <div className="flex gap-2">
        <Select value={topic || options[0]?.value || ""} onValueChange={setTopic}>
          <SelectTrigger className="min-w-0 flex-1" aria-label={t("Topic")}>
            <SelectValue placeholder={t("Topic")} />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" isLoading={isPending} onClick={() => mutate(topic || options[0]?.value)}>
          <Send /> {t("Send")}
        </Button>
      </div>
      {error && <Callout variant="critical">{errorText(error)}</Callout>}
      {data && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
          <DeliveryStatus status={data.status} />
          <ResponseStatus code={data.responseStatus} />
          <span className="min-w-0 flex-1 break-words">{data.error}</span>
          <Link to={`/webhooks/deliveries/${data.id}`} className="text-info hover:underline">
            {t("View delivery")}
          </Link>
        </div>
      )}
    </div>
  )
}
