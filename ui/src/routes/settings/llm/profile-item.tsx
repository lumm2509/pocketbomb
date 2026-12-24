import { Trash2 } from "lucide-react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { ChipsField, NumberField, SelectField, SwitchField, TextareaField, TextField } from "@/components/common/form"
import { RuleField } from "@/components/common/rule-field"
import { StatusBadge } from "@/components/common/status-badge"
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { LLMProviderConfig } from "@/lib/js-sdk"

import type { LLMFormValues } from "./llm"

type Props = { index: number; providers: LLMProviderConfig[]; onRemove: () => void }

export const ProfileItem = ({ index, providers, onRemove }: Props) => {
  const { t } = useTranslation()
  const prefix = `llm.profiles.${index}` as const
  const { watch, setValue, formState } = useFormContext<LLMFormValues>()
  const profile = watch(prefix)
  const defaultProvider = watch("llm.defaultProvider")
  const provider = providers.find((p) => p.name === (profile.provider || defaultProvider))
  const models = [provider?.defaultModel, ...(provider?.models ?? [])].filter((m): m is string => !!m)

  const access = profile.rule === null ? t("Superusers only") : profile.rule === "" ? t("Public") : t("With rule")

  return (
    <AccordionItem value={String(index)}>
      <AccordionTrigger className="items-center px-4 py-3">
        <span className="flex flex-1 items-center gap-2 text-[13px]">
          {profile.name || t("New profile")}
          <span className="text-muted-foreground font-normal">{[profile.provider || defaultProvider, profile.model].filter(Boolean).join(" · ")}</span>
          <StatusBadge color={profile.rule === "" ? "warning" : "neutral"}>{access}</StatusBadge>
          {formState.errors.llm?.profiles?.[index] && <StatusBadge color="critical">{t("Error")}</StatusBadge>}
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4 px-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField name={`${prefix}.name`} label={t("Name")} required pattern="^[\w\-]+$" placeholder="support-bot" />
          <SelectField
            name={`${prefix}.provider`}
            label={t("Provider")}
            options={[{ value: "", label: t("Default provider") }, ...providers.filter((p) => p.name).map((p) => ({ value: p.name, label: p.name }))]}
          />
          <TextField name={`${prefix}.model`} label={t("Model")} optional placeholder={provider?.defaultModel || t("Provider default")} list={`models-${index}`} />
          <datalist id={`models-${index}`}>
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
        <TextareaField name={`${prefix}.systemPrompt`} label={t("System prompt")} optional rows={4} />
        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField name={`${prefix}.maxTokens`} label={t("Max tokens")} min={0} step={1} hint={t("Limit of each response, 0 for no limit.")} />
          <NumberField name={`${prefix}.temperature`} label={t("Temperature")} nullable min={0} max={2} step={0.1} placeholder={t("Provider default")} />
          <div className="space-y-1.5">
            <Label className="leading-5">{t("Store the content")}</Label>
            <Select
              value={String(profile.storeContent)}
              onValueChange={(v) => setValue(`${prefix}.storeContent`, v === "null" ? null : v === "true", { shouldDirty: true })}
            >
              <SelectTrigger className="w-full" aria-label={t("Store the content")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="null">{t("Same as the logs setting")}</SelectItem>
                <SelectItem value="true">{t("Always")}</SelectItem>
                <SelectItem value="false">{t("Never")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <SwitchField
          name={`${prefix}.allowClientOverrides`}
          label={t("Allow overrides")}
          hint={t("The clients can change the model, temperature, max tokens (within the limit) and tools.")}
        />
        {profile.allowClientOverrides && (
          <ChipsField name={`${prefix}.allowedModels`} label={t("Allowed models")} optional suggestions={models} hint={t("Leave it empty to allow any model.")} />
        )}
        <RuleField name={`${prefix}.rule`} label={t("Access rule")} superuserText={t("Only superusers can use this profile")} />
        <div className="space-y-2">
          <h3 className="font-medium">{t("Quotas")}</h3>
          <p className="text-muted-foreground text-xs">{t("0 for no limit. The superusers don't have limits.")}</p>
          {(["perUser", "perGuestIP"] as const).map((key) => (
            <div key={key} className="grid items-start gap-3 sm:grid-cols-[110px_1fr_1fr_1fr]">
              <span className="pt-1.5">{key === "perUser" ? t("Per user") : t("Per guest IP")}</span>
              <NumberField name={`${prefix}.quotas.${key}.requests`} aria-label={t("Max requests")} suffix={t("requests")} min={0} step={1} />
              <NumberField name={`${prefix}.quotas.${key}.tokens`} aria-label={t("Max tokens")} suffix="tokens" min={0} step={1} />
              <SelectField
                name={`${prefix}.quotas.${key}.window`}
                placeholder={t("Interval")}
                options={[
                  { value: "", label: t("Interval") },
                  { value: "minute", label: t("per minute") },
                  { value: "hour", label: t("per hour") },
                  { value: "day", label: t("per day") },
                ]}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onRemove}>
            <Trash2 /> {t("Remove")}
          </Button>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}
