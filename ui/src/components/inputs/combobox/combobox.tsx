import { Check, ChevronsUpDown } from "lucide-react"
import { type ReactNode, useState } from "react"
import { useTranslation } from "react-i18next"

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export type ComboboxOption = { value: string; label: string; content?: ReactNode }

type ComboboxProps = {
  options: ComboboxOption[]
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
  "aria-invalid"?: boolean
} & (
  | { multiple: true; value: string[]; onChange: (value: string[]) => void }
  | { multiple?: false; value: string; onChange: (value: string) => void }
)

/** Searchable select. */
export const Combobox = ({ options, placeholder, disabled, className, multiple, value, onChange, ...props }: ComboboxProps) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const selected = multiple ? value : value ? [value] : []
  const labels = selected.map((v) => options.find((o) => o.value === v)?.label ?? v)

  const toggle = (item: string) => {
    if (multiple) {
      onChange(value.includes(item) ? value.filter((v) => v !== item) : [...value, item])
      return
    }
    onChange(item === value ? "" : item)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          {...props}
          className={cn(
            "border-input bg-card focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive flex min-h-8 w-full items-center justify-between gap-2 rounded-lg border px-3 py-1 text-left outline-none focus-visible:ring-[3px] disabled:opacity-50",
            className
          )}
        >
          <span className={cn("min-w-0 truncate", !labels.length && "text-muted-foreground")}>
            {labels.length ? labels.join(", ") : placeholder || t("Select...")}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-56 p-0" align="start">
        <Command>
          <CommandInput placeholder={t("Search...")} />
          <CommandList>
            <CommandEmpty>{t("No results")}</CommandEmpty>
            {options.map((option) => (
              <CommandItem key={option.value} value={`${option.label} ${option.value}`} onSelect={() => toggle(option.value)}>
                <Check className={cn(!selected.includes(option.value) && "opacity-0")} />
                <span className="truncate">{option.content ?? option.label}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
