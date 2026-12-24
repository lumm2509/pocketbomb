import { format } from "date-fns"
import { CalendarDays, CalendarSync, Check, ChevronDown, RefreshCw } from "lucide-react"
import { useState } from "react"
import type { DateRange as DayPickerRange } from "react-day-picker"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useDate } from "@/hooks/use-date"
import { cn } from "@/lib/utils"

import { type DateRange, PRESETS, usePresetLabels } from "./use-date-range"

export const DateRangePicker = ({ range, comparable = true }: { range: DateRange; comparable?: boolean }) => {
  const { t } = useTranslation()
  const labels = usePresetLabels()
  const { locale } = useDate()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<DayPickerRange | undefined>()

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setSelected({ from: range.from, to: range.to })
          setOpen(next)
        }}
      >
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <CalendarDays /> {range.label} <ChevronDown />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-auto flex-col p-0 sm:flex-row">
          <div className="flex flex-col gap-px border-b p-2 sm:w-40 sm:border-r sm:border-b-0">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={cn(
                  "hover:bg-accent flex h-7 items-center justify-between rounded-md px-2 text-left",
                  preset === range.preset && "bg-accent font-medium"
                )}
                onClick={() => {
                  range.setPreset(preset)
                  setOpen(false)
                }}
              >
                {labels[preset]} {preset === range.preset && <Check className="size-3.5" />}
              </button>
            ))}
          </div>
          <div>
            <Calendar
              mode="range"
              locale={locale}
              selected={selected}
              onSelect={setSelected}
              defaultMonth={range.from}
              disabled={{ after: new Date() }}
            />
            <div className="flex justify-end border-t p-2">
              <Button
                size="sm"
                disabled={!selected?.from}
                onClick={() => {
                  range.setCustom(format(selected!.from!, "yyyy-MM-dd"), format(selected!.to ?? selected!.from!, "yyyy-MM-dd"))
                  setOpen(false)
                }}
              >
                {t("Apply")}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {comparable && (
        <Button
          variant="outline"
          size="sm"
          aria-pressed={range.isComparing}
          className={cn(!range.isComparing && "text-muted-foreground")}
          onClick={() => range.setCompare(!range.isComparing)}
        >
          <CalendarSync /> {range.isComparing ? range.previousLabel : t("No comparison")}
        </Button>
      )}
      <Button variant="outline" size="icon-sm" aria-label={t("Refresh")} onClick={range.refresh}>
        <RefreshCw />
      </Button>
    </>
  )
}
