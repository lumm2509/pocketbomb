import { useQuery } from "@tanstack/react-query"
import { AppWindow, Plus, Trash2 } from "lucide-react"
import { useFieldArray, useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { ChipsField, NumberField, SelectField, SwitchField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { useSettingsForm } from "@/hooks/use-setting-form"
import { sdk } from "@/lib/client"
import type { Settings } from "@/lib/js-sdk"

import { SettingsForm, SettingsPage } from "../common/settings-page"
import { rateLimitTags, sortRules } from "./rate-limits"

const pick = ({ meta, logs, batch, rateLimits, trustedProxy, superuserIPs }: Settings) => ({
  meta: { appName: meta.appName, appURL: meta.appURL, accentColor: meta.accentColor || "#1055c9", hideControls: meta.hideControls },
  logs,
  batch,
  rateLimits: { ...rateLimits, rules: sortRules(rateLimits.rules ?? []), excludedIPs: rateLimits.excludedIPs ?? [] },
  trustedProxy: { ...trustedProxy, headers: trustedProxy.headers ?? [] },
  superuserIPs: superuserIPs ?? [],
})

export const GeneralSettings = () => {
  const { t } = useTranslation()

  return (
    <SettingsPage title={t("General")} icon={AppWindow}>
      {(settings) => <GeneralForm settings={settings} />}
    </SettingsPage>
  )
}

const GeneralForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const hasNewIPs = (ips: string[]) => ips.join() !== (settings.superuserIPs ?? []).join()

  const form = useSettingsForm(settings, pick, {
    prepare: (values) => ({ ...values, rateLimits: { ...values.rateLimits, rules: sortRules(values.rateLimits.rules) } }),
    confirm: ({ superuserIPs }) =>
      !superuserIPs.length || !hasNewIPs(superuserIPs)
        ? true
        : prompt({
            title: t("Restrict the staff access?"),
            description: `${t("Only these IPs will be able to use the dashboard:")}\n${superuserIPs.join(", ")}\n\n${t(
              'Make sure that yours is in the list. If you lose access you can reset it with the "superuser ips" console command.'
            )}`,
            confirmText: t("Save"),
            destructive: true,
          }),
    // the current session could be no longer allowed
    onSaved: (_, { superuserIPs }) => hasNewIPs(superuserIPs) && sdk.auth.refresh(),
  })
  const rateLimitsEnabled = form.form.watch("rateLimits.enabled")
  const batchEnabled = form.form.watch("batch.enabled")

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("App details")} />
        <SectionBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="meta.appName" label={t("App name")} required />
            <TextField name="meta.appURL" label={t("App URL")} required placeholder="https://example.com" hint={t("Base of the links in the emails and of the OAuth2 issuers.")} />
            <TextField name="meta.accentColor" type="color" label={t("Accent color")} className="[&_input]:w-20 [&_input]:p-1" hint={t("Used in the hosted login pages.")} />
          </div>
          <SwitchField
            name="meta.hideControls"
            label={t("Hide the collection controls")}
            hint={t("Prevents accidental schema changes when the dashboard is used in production.")}
          />
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Rate limits")} />
        <SectionBody>
          <SwitchField name="rateLimits.enabled" label={t("Limit the number of requests")} />
          {rateLimitsEnabled && <RateLimitRules />}
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Batch API")} />
        <SectionBody>
          <SwitchField name="batch.enabled" label={t("Enable the batch API")} hint={t("Allows to send multiple changes in a single transactional request.")} />
          {batchEnabled && (
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField name="batch.maxRequests" label={t("Max requests in a batch")} min={1} step={1} required />
              <NumberField name="batch.timeout" label={t("Max processing time")} suffix={t("seconds")} min={1} step={1} required />
              <NumberField name="batch.maxBodySize" label={t("Max body size")} suffix="bytes" min={0} step={1} hint={t("0 for the default of 128MB")} />
            </div>
          )}
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Logs")} />
        <SectionBody>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField name="logs.maxDays" label={t("Retention")} suffix={t("days")} min={0} step={1} hint={t("0 disables the logs")} />
            <NumberField name="logs.minLevel" label={t("Min level")} step={1} hint="-4 DEBUG, 0 INFO, 4 WARN, 8 ERROR" />
            <NumberField name="logs.maxDataSize" label={t("Max data size")} suffix="bytes" min={0} step={1} hint={t("0 for the default of 16KB")} />
          </div>
          <SwitchField name="logs.logIP" label={t("Log the IP")} />
          <SwitchField name="logs.logAuthId" label={t("Log the id of the authenticated user")} />
        </SectionBody>
      </Section>
      <TrustedProxy settings={settings} />
    </SettingsForm>
  )
}

const RateLimitRules = () => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const { control } = useFormContext()
  const { fields, append, remove } = useFieldArray({ control, name: "rateLimits.rules" })

  return (
    <>
      <p className="text-muted-foreground">
        {t("The label can be a tag of a collection (e.g. users:create or *:list) or a path (e.g. POST /api/example or /api/ for all paths with that prefix). The most specific rule is applied.")}
      </p>
      <datalist id="rate-limit-tags">
        {rateLimitTags(collections).map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
      <div className="space-y-2">
        {fields.map((field, i) => (
          <div key={field.id} className="grid grid-cols-[1fr_auto] items-start gap-2 max-sm:border-b max-sm:pb-3 sm:grid-cols-[minmax(0,1fr)_110px_120px_130px_auto]">
            <TextField name={`rateLimits.rules.${i}.label`} aria-label={t("Label")} placeholder="users:create, /api/" list="rate-limit-tags" required className="max-sm:col-span-2" />
            <NumberField name={`rateLimits.rules.${i}.maxRequests`} aria-label={t("Max requests")} suffix="req" min={1} step={1} required className="max-sm:col-span-2" />
            <NumberField name={`rateLimits.rules.${i}.duration`} aria-label={t("Interval")} suffix="s" min={1} step={1} required className="max-sm:col-span-2" />
            <SelectField
              name={`rateLimits.rules.${i}.audience`}
              options={[
                { value: "", label: t("All") },
                { value: "@guest", label: t("Guests") },
                { value: "@auth", label: t("Authenticated") },
              ]}
            />
            <Button type="button" variant="ghost" size="icon" aria-label={t("Remove")} onClick={() => remove(i)}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => append({ label: "", maxRequests: 200, duration: 3, audience: "" })}>
        <Plus /> {t("Add rule")}
      </Button>
      <ChipsField name="rateLimits.excludedIPs" label={t("Excluded IPs")} optional placeholder="10.0.0.0/8" hint={t("IPs and subnets without limits.")} />
    </>
  )
}

const TrustedProxy = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const { watch, setValue } = useFormContext()
  const headers: string[] = watch("trustedProxy.headers") ?? []
  const superuserIPs: string[] = watch("superuserIPs") ?? []
  const { data } = useQuery({
    queryKey: ["health", settings.trustedProxy],
    queryFn: () => sdk.admin.health(),
  })
  const realIP = data?.data.realIP
  const detected = data?.data.possibleProxyHeader

  return (
    <>
      <Section>
        <SectionHeader title={t("Trusted proxy")} description={t("Headers used to get the real IP of the users when the app is behind a proxy.")} />
        <SectionBody>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span>
              {t("Your IP")}: <strong>{realIP || "–"}</strong>
            </span>
            <span>
              {t("Detected header")}: <strong>{detected || "–"}</strong>
            </span>
          </div>
          {detected && !headers.includes(detected) && (
            <Callout variant="warning">
              {t("The requests come from a proxy whose header isn't trusted, so all the users could have the same IP.")}{" "}
              <button type="button" className="underline" onClick={() => setValue("trustedProxy.headers", [detected], { shouldDirty: true })}>
                {t("Trust {{header}}", { header: detected })}
              </button>
            </Callout>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <ChipsField
              name="trustedProxy.headers"
              label={t("Trusted headers")}
              optional
              suggestions={["X-Forwarded-For", "Fly-Client-IP", "CF-Connecting-IP"]}
              hint={t("Use only headers that are always set by the proxy.")}
            />
            {headers.length > 0 && <SwitchField name="trustedProxy.useLeftmostIP" label={t("Use the leftmost IP")} hint={t("When the header has more than one IP. The rightmost one is usually more trustworthy.")} />}
          </div>
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Staff allowed IPs")} description={t("The staff tokens can be used only from these IPs and subnets.")} />
        <SectionBody>
          <ChipsField name="superuserIPs" placeholder={t("Without restrictions")} />
          {realIP && superuserIPs.length > 0 && !superuserIPs.includes(realIP) && (
            <Button type="button" variant="outline" size="sm" onClick={() => setValue("superuserIPs", [...superuserIPs, realIP], { shouldDirty: true })}>
              <Plus /> {realIP} ({t("you")})
            </Button>
          )}
        </SectionBody>
      </Section>
    </>
  )
}
