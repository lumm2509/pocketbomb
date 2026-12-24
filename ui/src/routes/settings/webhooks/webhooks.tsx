import { Webhook } from "lucide-react"
import { useTranslation } from "react-i18next"

import { NumberField, SwitchField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { Settings } from "@/lib/js-sdk"

import { SettingsForm, SettingsPage } from "../common/settings-page"

export const WebhooksSettings = () => (
  <SettingsPage title="Webhooks" icon={Webhook}>
    {(settings) => <WebhooksForm settings={settings} />}
  </SettingsPage>
)

/** Delays between the attempts (without the jitter). */
const retryDelays = (attempts: number, base: number, max: number) =>
  Array.from({ length: Math.min(20, Math.max(0, attempts - 1)) }, (_, i) => Math.min(max, base * 2 ** i))

const formatSeconds = (seconds: number) => {
  if (seconds < 60) {
    return `${seconds}s`
  }
  return seconds < 3600 ? `${Math.round(seconds / 60)}m` : `${Number((seconds / 3600).toFixed(1))}h`
}

const WebhooksForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ webhooks }) => ({ webhooks }))
  const { maxAttempts, retryBaseInterval, retryMaxInterval } = form.form.watch("webhooks")
  const delays = retryDelays(maxAttempts, retryBaseInterval, retryMaxInterval)

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Deliveries")} />
        <SectionBody>
          <SwitchField name="webhooks.enabled" label={t("Enable webhooks")} hint={t("When they are disabled, the events are neither queued nor delivered.")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField name="webhooks.timeout" label={t("Response timeout")} suffix={t("seconds")} min={1} step={1} required />
            <NumberField name="webhooks.maxDays" label={t("Retention")} suffix={t("days")} min={0} step={1} hint={t("How long the completed deliveries are kept.")} />
          </div>
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Retries")} />
        <SectionBody>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField name="webhooks.maxAttempts" label={t("Max attempts")} min={1} step={1} required />
            <NumberField name="webhooks.retryBaseInterval" label={t("First delay")} suffix={t("seconds")} min={1} step={1} required />
            <NumberField name="webhooks.retryMaxInterval" label={t("Max delay")} suffix={t("seconds")} min={1} step={1} required />
          </div>
          {delays.length > 0 && (
            <p className="text-muted-foreground">
              {t("Delays between the attempts")}: {delays.map(formatSeconds).join(" → ")}
            </p>
          )}
          <NumberField
            name="webhooks.autoDisableAfter"
            label={t("Disable the webhook after")}
            suffix={t("consecutive failures")}
            min={0}
            step={1}
            hint={t("0 to never disable them.")}
            className="max-w-sm"
          />
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Security")} />
        <SectionBody>
          <SwitchField
            name="webhooks.allowPrivateTargets"
            label={t("Allow private network targets")}
            hint={t("Allows HTTP and private or loopback addresses. Enable it only for development or trusted internal networks.")}
          />
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
