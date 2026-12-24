import { ChartNoAxesColumn, RefreshCw, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { CopyButton } from "@/components/common/copy-button"
import { NumberField, SwitchField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { useAnalyticsInfo } from "@/hooks/api/analytics"
import { useSettingsForm } from "@/hooks/use-setting-form"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import type { AnalyticsProvider, Settings } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"
import { SetupSnippets } from "@/routes/analytics/common"

import { S3Fields } from "../common/s3-fields"
import { SettingsForm, SettingsPage } from "../common/settings-page"

const generateToken = () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  return `phc_${[...crypto.getRandomValues(new Uint8Array(40))].map((n) => chars[n % chars.length]).join("")}`
}

export const AnalyticsSettings = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()

  const onTruncate = async () => {
    const confirmed = await prompt({
      title: t("Delete all the analytics?"),
      description: t("All the events and persons are permanently deleted."),
      confirmText: t("Delete"),
      destructive: true,
      verificationText: "analytics",
    })
    if (confirmed) {
      await sdk.admin.analytics.truncate().then(() => toast.success(t("Analytics deleted")), toastError)
      void queryClient.invalidateQueries({ queryKey: ["analytics"] })
    }
  }

  return (
    <SettingsPage
      title={t("Analytics")}
      icon={ChartNoAxesColumn}
      actions={
        permissions.can("analytics", "write") && (
          <ActionMenu groups={[{ actions: [{ icon: <Trash2 />, label: t("Delete all the analytics"), destructive: true, onClick: onTruncate }] }]} />
        )
      }
    >
      {(settings) => <AnalyticsForm settings={settings} />}
    </SettingsPage>
  )
}

const AnalyticsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const { data: info } = useAnalyticsInfo()
  const form = useSettingsForm(settings, ({ analytics }) => ({ analytics: { ...analytics, provider: analytics.provider || "parquet" } }))
  const { enabled, provider, projectToken } = form.form.watch("analytics")
  const saved = settings.analytics

  const providers: { value: AnalyticsProvider; title: string; description: string; disabled?: boolean }[] = [
    {
      value: "parquet",
      title: "Parquet",
      description: t("Compressed columnar files in the server or in an S3 compatible storage. Portable and without dependencies."),
    },
    {
      value: "duckdb",
      title: "DuckDB",
      description:
        info && !info.duckdbAvailable
          ? t("This executable was built without DuckDB support (requires the duckdb build tag and CGO).")
          : t("Embedded analytical database, faster with large volumes of events. Stored only in the server."),
      disabled: info && !info.duckdbAvailable,
    },
  ]

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Product analytics")} description={t("Receives the events of the official PostHog SDKs and stores them in your own server.")} />
        <SectionBody>
          <SwitchField name="analytics.enabled" label={t("Enable analytics")} />
          {enabled && (
            <>
              <div className="flex items-end gap-2">
                <TextField
                  name="analytics.projectToken"
                  label={t("Project token")}
                  required
                  className="min-w-0 flex-1"
                  placeholder="phc_..."
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => form.form.setValue("analytics.projectToken", generateToken(), { shouldDirty: true, shouldValidate: true })}
                >
                  <RefreshCw /> {t("Generate")}
                </Button>
                {projectToken && <CopyButton content={projectToken} className="mb-1" />}
              </div>
              <p className="text-muted-foreground text-xs">{t("Public token used by the SDKs. After changing it, the apps with the previous one can't send events.")}</p>
              <NumberField name="analytics.maxDays" label={t("Retention")} suffix={t("days")} min={0} step={1} hint={t("0 to keep the events forever")} className="max-w-60" />
              <SwitchField name="analytics.captureIP" label={t("Store the IP of the visitors")} />
              <SwitchField name="analytics.allowHistorical" label={t("Accept events with old dates")} hint={t("Required to import events from another tool.")} />
            </>
          )}
        </SectionBody>
      </Section>
      {enabled && (
        <Section>
          <SectionHeader title={t("Storage provider")} />
          <SectionBody>
            <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
              {providers.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  role="radio"
                  aria-checked={provider === p.value}
                  disabled={p.disabled && provider !== p.value}
                  className={cn("rounded-xl border p-4 text-left disabled:opacity-60", provider === p.value && "border-foreground ring-foreground ring-1")}
                  onClick={() => form.form.setValue("analytics.provider", p.value, { shouldDirty: true })}
                >
                  <div className="font-semibold">{p.title}</div>
                  <div className="text-muted-foreground mt-1 text-xs">{p.description}</div>
                </button>
              ))}
            </div>
            {saved.enabled && provider !== saved.provider && (
              <Callout variant="warning">{t("The existing events aren't moved to the new provider. They are available again if you go back to the previous one.")}</Callout>
            )}
            {provider === "parquet" && (
              <S3Fields name="analytics.s3" filesystem="analytics" saved={saved.s3} label={t("Store the Parquet files in an S3 compatible storage")} />
            )}
          </SectionBody>
        </Section>
      )}
      {saved.enabled && saved.projectToken && (
        <Section>
          <SectionHeader title={t("Installation")} />
          <SectionBody>
            <SetupSnippets token={saved.projectToken} />
          </SectionBody>
        </Section>
      )}
    </SettingsForm>
  )
}
