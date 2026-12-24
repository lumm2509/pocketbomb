import { BrainCircuit, Plus } from "lucide-react"
import { useState } from "react"
import { useFieldArray } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { NumberField, SelectField, SwitchField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Accordion } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { useLLMProviders } from "@/hooks/api/llm"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { DeepPartial, LLMProfile, LLMProviderConfig, LLMQuota, Settings } from "@/lib/js-sdk"

import { SettingsForm, SettingsPage } from "../common/settings-page"
import { ProfileItem } from "./profile-item"
import { EnvProvider, ProviderItem } from "./provider-item"

/** Provider with its saved name (used to test it with the stored API key). */
export type ProviderValues = LLMProviderConfig & { savedName?: string }
export type LLMFormValues = {
  llm: Omit<Settings["llm"], "providers" | "envProviders"> & { providers: ProviderValues[] }
}

const quota = (value?: Partial<LLMQuota>): LLMQuota => ({ requests: value?.requests ?? 0, tokens: value?.tokens ?? 0, window: value?.window ?? "" })

const normalizeProfile = (profile: Partial<LLMProfile>): LLMProfile => ({
  name: "",
  provider: "",
  model: "",
  systemPrompt: "",
  maxTokens: 0,
  allowClientOverrides: false,
  ...profile,
  temperature: profile.temperature ?? null,
  rule: profile.rule ?? null,
  storeContent: profile.storeContent ?? null,
  allowedModels: profile.allowedModels ?? [],
  quotas: { perUser: quota(profile.quotas?.perUser), perGuestIP: quota(profile.quotas?.perGuestIP) },
})

const pick = ({ llm: { envProviders: _, ...llm } }: Settings): LLMFormValues => ({
  llm: {
    ...llm,
    providers: (llm.providers ?? []).map((p) => ({ ...p, apiKey: undefined, models: p.models ?? [], savedName: p.name })),
    profiles: (llm.profiles ?? []).map(normalizeProfile),
  },
})

const prepare = ({ llm }: LLMFormValues) =>
  ({
    llm: {
      ...llm,
      providers: llm.providers.map(({ savedName: _, hasApiKey: __, ...provider }) => provider),
      profiles: llm.profiles.map((profile) => ({
        ...profile,
        quotas: Object.fromEntries(
          Object.entries(profile.quotas).map(([key, q]) => [key, { ...q, window: q.requests || q.tokens ? q.window || "hour" : "" }])
        ),
      })),
    },
  }) as DeepPartial<Settings>

export const LLMSettings = () => (
  <SettingsPage title="LLM" icon={BrainCircuit}>
    {(settings) => <LLMForm settings={settings} />}
  </SettingsPage>
)

const LLMForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const { data } = useLLMProviders()
  const form = useSettingsForm<LLMFormValues>(settings, pick, { prepare })
  const { control, watch } = form.form
  const providers = useFieldArray({ control, name: "llm.providers" })
  const profiles = useFieldArray({ control, name: "llm.profiles" })
  const [openProvider, setOpenProvider] = useState("")
  const [openProfile, setOpenProfile] = useState("")

  const envProviders = settings.llm.envProviders ?? []
  const all = [...watch("llm.providers"), ...envProviders]
  const providerOptions = all.filter((p) => p.name).map((p) => ({ value: p.name, label: p.name }))
  const logsEnabled = watch("llm.logs.enabled")

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Providers")} description={t("Services that run the models. The API keys are never returned by the API.")}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setOpenProvider(String(providers.fields.length))
              providers.append({ name: "", provider: "openai", baseURL: "", apiKey: "", defaultModel: "", models: [], timeout: 0, enabled: true })
            }}
          >
            <Plus /> {t("Add provider")}
          </Button>
        </SectionHeader>
        <Accordion type="single" collapsible value={openProvider} onValueChange={setOpenProvider} className="border-t">
          {providers.fields.map((field, i) => (
            <ProviderItem key={field.id} index={i} drivers={data?.drivers ?? []} onRemove={() => providers.remove(i)} />
          ))}
        </Accordion>
        {envProviders.map((provider) => (
          <EnvProvider key={provider.name} provider={provider} />
        ))}
        {!all.length && <p className="text-muted-foreground px-4 py-6">{t("There are no providers yet.")}</p>}
        {providerOptions.length > 0 && (
          <div className="border-t p-4">
            <SelectField
              name="llm.defaultProvider"
              label={t("Default provider")}
              className="max-w-sm"
              options={[{ value: "", label: t("None") }, ...providerOptions]}
            />
          </div>
        )}
      </Section>
      <Section>
        <SectionHeader title={t("Profiles")} description={t("Configurations that the clients use through POST /api/llm/{profile}/chat.")}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setOpenProfile(String(profiles.fields.length))
              profiles.append(normalizeProfile({}))
            }}
          >
            <Plus /> {t("Add profile")}
          </Button>
        </SectionHeader>
        <Accordion type="single" collapsible value={openProfile} onValueChange={setOpenProfile} className="border-t">
          {profiles.fields.map((field, i) => (
            <ProfileItem key={field.id} index={i} providers={all} onRemove={() => profiles.remove(i)} />
          ))}
        </Accordion>
        {!profiles.fields.length && <p className="text-muted-foreground px-4 py-6">{t("There are no profiles yet.")}</p>}
      </Section>
      <Section>
        <SectionHeader title={t("Usage logs")} />
        <SectionBody>
          <SwitchField name="llm.logs.enabled" label={t("Log the calls")} hint={t("Required for the quotas and the usage statistics.")} />
          {logsEnabled && (
            <>
              <SwitchField name="llm.logs.storeContent" label={t("Store the content")} hint={t("Stores the messages and the responses, which could contain personal data.")} />
              <NumberField name="llm.logs.maxDays" label={t("Retention")} suffix={t("days")} min={0} step={1} className="max-w-60" />
            </>
          )}
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
