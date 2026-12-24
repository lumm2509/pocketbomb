import { useTranslation } from "react-i18next"

import { DateRangePicker, useDateRange } from "@/components/filtering/date-range"
import { Combobox } from "@/components/inputs/combobox"
import { useLLMProviders } from "@/hooks/api/llm"
import { useSettings } from "@/hooks/api/settings"
import { toApiDate } from "@/hooks/use-date"
import { useQueryParams } from "@/hooks/use-query-params"
import { joinFilters, filterValue } from "@/lib/js-sdk"

const KEYS = ["profile", "model", "provider", "status", "authRecord", "ip"] as const

/** Filters shared by the LLM pages (stored in the url). */
export const useLLMFilters = () => {
  const range = useDateRange("7d")
  const [params, setParams] = useQueryParams(KEYS)

  const filter = joinFilters(
    `created >= "${toApiDate(range.from)}"`,
    `created <= "${toApiDate(range.to)}"`,
    ...KEYS.map((key) => params[key] && `${key} = ${filterValue(params[key])}`)
  )

  return { range, params, setParams, filter, interval: range.interval === "hour" ? ("hour" as const) : ("day" as const) }
}

export const LLMFilters = ({ filters: { range, params, setParams } }: { filters: ReturnType<typeof useLLMFilters> }) => {
  const { t } = useTranslation()
  const { settings } = useSettings()
  const { data } = useLLMProviders()

  const profiles: any[] = settings?.llm?.profiles ?? []
  const providers = data?.providers ?? []
  const models = [
    ...profiles.flatMap((p) => [p.model, ...(p.allowedModels ?? [])]),
    ...providers.flatMap((p) => [p.defaultModel, ...(p.models ?? [])]),
  ]
  const options = (values: string[], current?: string) =>
    [...new Set([...values, current])]
      .filter((v): v is string => !!v)
      .sort()
      .map((value) => ({ value, label: value }))

  const fields: { key: (typeof KEYS)[number]; label: string; values: string[] }[] = [
    { key: "profile", label: t("Profile"), values: profiles.map((p) => p.name) },
    { key: "model", label: t("Model"), values: models },
    { key: "provider", label: t("Provider"), values: providers.map((p) => p.name) },
    { key: "status", label: t("Status"), values: ["success", "error", "denied"] },
  ]

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateRangePicker range={range} comparable={false} />
      {fields.map(({ key, label, values }) => (
        <div key={key} className="w-40">
          <Combobox placeholder={label} options={options(values, params[key])} value={params[key] ?? ""} onChange={(value) => setParams({ [key]: value || null })} />
        </div>
      ))}
      {(params.authRecord || params.ip) && (
        <button type="button" className="bg-accent h-7 rounded-lg px-2.5 text-xs" onClick={() => setParams({ authRecord: null, ip: null })}>
          {t("User")}: {params.authRecord || params.ip} ×
        </button>
      )}
    </div>
  )
}
