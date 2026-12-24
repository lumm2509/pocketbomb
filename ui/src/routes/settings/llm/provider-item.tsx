import { useMutation } from "@tanstack/react-query"
import { Trash2, Zap } from "lucide-react"
import { useRef } from "react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { ChipsField, NumberField, SecretField, SelectField, SwitchField, TextField } from "@/components/common/form"
import { StatusBadge } from "@/components/common/status-badge"
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { LLMProviderConfig } from "@/lib/js-sdk"

import type { LLMFormValues } from "./llm"

type TestResult = { model?: string; durationMs: number; text?: string }

const useTestProvider = () => useMutation({ mutationFn: (body: Record<string, unknown>) => sdk.admin.llm.test(body) as Promise<TestResult> })

const TestOutput = ({ test }: { test: ReturnType<typeof useTestProvider> }) => (
  <>
    {test.error && <Callout variant="critical">{errorText(test.error)}</Callout>}
    {test.data && (
      <Callout>
        {test.data.model} · {test.data.durationMs} ms
        {test.data.text && <div className="line-clamp-3">{test.data.text}</div>}
      </Callout>
    )}
  </>
)

export const ProviderItem = ({ index, drivers, onRemove }: { index: number; drivers: string[]; onRemove: () => void }) => {
  const { t } = useTranslation()
  const prefix = `llm.providers.${index}` as const
  const { watch, getValues, setValue, formState } = useFormContext<LLMFormValues>()
  const provider = watch(prefix)
  const previousName = useRef("")
  const test = useTestProvider()
  const isCompatible = provider.provider === "openai-compatible"
  const isRenamed = !!provider.savedName && provider.savedName !== provider.name

  // keep the references of the default provider and the profiles
  const onRename = (oldName: string, newName: string) => {
    if (!oldName || !newName || oldName === newName) {
      return
    }
    if (getValues("llm.defaultProvider") === oldName) {
      setValue("llm.defaultProvider", newName, { shouldDirty: true })
    }
    getValues("llm.profiles").forEach((profile, i) => {
      if (profile.provider === oldName) {
        setValue(`llm.profiles.${i}.provider`, newName, { shouldDirty: true })
      }
    })
  }

  return (
    <AccordionItem value={String(index)}>
      <AccordionTrigger className="items-center px-4 py-3">
        <span className="flex flex-1 items-center gap-2 text-[13px]">
          {provider.name || t("New provider")} <span className="text-muted-foreground font-normal">{provider.provider}</span>
          {!provider.enabled && <StatusBadge>{t("Disabled")}</StatusBadge>}
          {formState.errors.llm?.providers?.[index] && <StatusBadge color="critical">{t("Error")}</StatusBadge>}
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4 px-4">
        <SwitchField name={`${prefix}.enabled`} label={t("Enabled")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div
            onFocus={() => (previousName.current = getValues(`${prefix}.name`))}
            onBlur={() => onRename(previousName.current, getValues(`${prefix}.name`))}
          >
            <TextField name={`${prefix}.name`} label={t("Name")} required pattern="^[\w\-]+$" placeholder="openai" />
          </div>
          <SelectField name={`${prefix}.provider`} label={t("Service")} options={drivers.map((value) => ({ value, label: value }))} />
          <TextField
            name={`${prefix}.baseURL`}
            type="url"
            label={t("Base URL")}
            optional={!isCompatible}
            required={isCompatible}
            placeholder={isCompatible ? "http://localhost:8080/v1" : t("Default")}
          />
          <SecretField
            name={`${prefix}.apiKey`}
            label={t("API key")}
            optional
            isSet={!!provider.hasApiKey && !isRenamed}
            hint={isRenamed && provider.hasApiKey && !provider.apiKey ? t("Enter the API key again after renaming the provider.") : undefined}
          />
          <TextField name={`${prefix}.defaultModel`} label={t("Default model")} optional />
          <ChipsField name={`${prefix}.models`} label={t("Models")} optional hint={t("Suggestions of the dashboard.")} />
          <NumberField name={`${prefix}.timeout`} label={t("Timeout")} suffix={t("seconds")} min={0} step={1} hint={t("0 for no limit")} />
        </div>
        <TestOutput test={test} />
        <div className="flex justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={test.isPending}
            onClick={() =>
              test.mutate({
                provider: provider.provider,
                baseURL: provider.baseURL,
                defaultModel: provider.defaultModel,
                timeout: provider.timeout || 0,
                ...(provider.apiKey !== undefined ? { apiKey: provider.apiKey } : { name: provider.savedName }),
              })
            }
          >
            <Zap /> {t("Test")}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onRemove}>
            <Trash2 /> {t("Remove")}
          </Button>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}

/** Provider configured with the environment variables of the server. */
export const EnvProvider = ({ provider }: { provider: LLMProviderConfig }) => {
  const { t } = useTranslation()
  const test = useTestProvider()

  return (
    <div className="space-y-2 border-t px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium">
          {provider.name} <StatusBadge>{t("Environment variable")}</StatusBadge>
        </span>
        <Button type="button" variant="outline" size="sm" isLoading={test.isPending} onClick={() => test.mutate({ name: provider.name })}>
          <Zap /> {t("Test")}
        </Button>
      </div>
      <TestOutput test={test} />
    </div>
  )
}
