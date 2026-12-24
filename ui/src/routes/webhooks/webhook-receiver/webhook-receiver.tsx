import { useTranslation } from "react-i18next"

import { JsonView } from "@/components/common/json-view-section"
import { RouteDrawer } from "@/components/modals"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { receiverSnippets } from "./snippets"

/** Guide to receive and verify the webhooks. */
export const WebhookReceiver = () => {
  const { t } = useTranslation()

  const headers = {
    "X-PB-Hmac-Sha256": t("Base64 HMAC-SHA256 signature of the raw request body."),
    "X-PB-Event-Id": t("Event id, the same across the retries and redeliveries (use it to discard the duplicates)."),
    "X-PB-Webhook-Id": t("Delivery id."),
    "X-PB-Topic": t("Topic of the event, e.g. posts.create."),
    "X-PB-Triggered-At": t("Date of the event."),
    "X-PB-Api-Version": t("Version of the payload."),
    "X-PB-Test": t('"true" for the test deliveries.'),
  }

  return (
    <RouteDrawer className="max-w-3xl">
      <RouteDrawer.Header title={t("Receive webhooks")} />
      <RouteDrawer.Body className="space-y-4">
        <p>
          {t(
            "Respond with any 2xx status within the configured timeout. Any other response is retried with an exponential backoff. An event could be delivered more than once."
          )}
        </p>
        <dl className="divide-y rounded-lg border">
          {Object.entries(headers).map(([name, description]) => (
            <div key={name} className="grid grid-cols-[160px_1fr] gap-3 px-3 py-2">
              <dt>
                <code className="text-xs">{name}</code>
              </dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
        <Tabs defaultValue={receiverSnippets[0].title}>
          <TabsList>
            {receiverSnippets.map(({ title }) => (
              <TabsTrigger key={title} value={title}>
                {title}
              </TabsTrigger>
            ))}
          </TabsList>
          {receiverSnippets.map(({ title, code }) => (
            <TabsContent key={title} value={title}>
              <JsonView data={code} maxHeight="none" />
            </TabsContent>
          ))}
        </Tabs>
      </RouteDrawer.Body>
    </RouteDrawer>
  )
}
