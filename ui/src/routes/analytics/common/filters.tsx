import { ListFilter, X } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { Combobox } from "@/components/inputs/combobox"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAnalyticsProperties } from "@/hooks/api/analytics"
import { useQueryParams } from "@/hooks/use-query-params"
import type { AnalyticsFilter } from "@/lib/js-sdk"

/** Property filters stored in the url. */
export const useAnalyticsFilters = () => {
  const [{ filters: raw }, setParams] = useQueryParams(["filters"] as const)

  const filters = useMemo<AnalyticsFilter[]>(() => {
    try {
      const parsed = JSON.parse(raw || "[]")
      return Array.isArray(parsed) ? parsed.filter((f) => f?.property && f?.operator) : []
    } catch {
      return []
    }
  }, [raw])

  const setFilters = (next: AnalyticsFilter[]) => setParams({ filters: next.length ? JSON.stringify(next) : null })

  return {
    filters,
    setFilters,
    addFilter: (filter: AnalyticsFilter) =>
      setFilters([...filters.filter((f) => f.property !== filter.property || f.operator !== filter.operator), filter]),
  }
}

export const useOperators = (): Record<AnalyticsFilter["operator"], string> => {
  const { t } = useTranslation()

  return {
    eq: "=",
    neq: "≠",
    contains: t("contains"),
    not_contains: t("doesn't contain"),
    gt: ">",
    lt: "<",
    set: t("is set"),
    not_set: t("is not set"),
  }
}

type FiltersProps = { filters: AnalyticsFilter[]; onChange: (filters: AnalyticsFilter[]) => void }

export const AnalyticsFilters = ({ filters, onChange }: FiltersProps) => {
  const { t } = useTranslation()
  const operators = useOperators()
  const { data: properties } = useAnalyticsProperties()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<AnalyticsFilter>({ property: "", operator: "eq", value: "" })
  const needsValue = draft.operator !== "set" && draft.operator !== "not_set"

  return (
    <>
      {filters.map((filter, i) => (
        <span key={i} className="bg-card shadow-card flex h-7 max-w-80 items-center gap-1 rounded-lg pr-1 pl-2.5 text-xs">
          <span className="truncate">
            <span className="font-medium">{filter.property}</span> {operators[filter.operator]} {filter.value}
          </span>
          <button
            type="button"
            className="hover:bg-accent rounded p-0.5"
            aria-label={t("Remove filter")}
            onClick={() => onChange(filters.filter((_, j) => j !== i))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <ListFilter /> {t("Filter")}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              onChange([...filters, needsValue ? draft : { ...draft, value: "" }])
              setDraft({ property: "", operator: "eq", value: "" })
              setOpen(false)
            }}
          >
            <Combobox
              placeholder={t("Property")}
              value={draft.property}
              onChange={(property) => setDraft({ ...draft, property })}
              options={(properties ?? []).map((p) => ({ value: p, label: p }))}
            />
            <Select value={draft.operator} onValueChange={(v) => setDraft({ ...draft, operator: v as AnalyticsFilter["operator"] })}>
              <SelectTrigger className="w-full" aria-label={t("Operator")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(operators).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {needsValue && (
              <Input placeholder={t("Value")} value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
            )}
            <Button type="submit" size="sm" className="w-full" disabled={!draft.property}>
              {t("Add filter")}
            </Button>
          </form>
        </PopoverContent>
      </Popover>
    </>
  )
}
