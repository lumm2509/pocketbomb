import { X } from "lucide-react"
import { type ComponentProps, useId, useState } from "react"

import { cn } from "@/lib/utils"

type ChipInputProps = Omit<ComponentProps<"input">, "value" | "onChange"> & {
  value: string[]
  onChange: (value: string[]) => void
  suggestions?: string[]
}

/** Input for a list of unique strings (added with Enter, comma or on blur). */
export const ChipInput = ({ value, onChange, onBlur, className, disabled, suggestions, placeholder, ...props }: ChipInputProps) => {
  const [text, setText] = useState("")
  const listId = useId()

  const add = (raw: string) => {
    const items = raw
      .split(/[,\n]/)
      .map((v) => v.trim())
      .filter(Boolean)
    if (items.length) {
      onChange([...new Set([...value, ...items])])
    }
    setText("")
  }

  return (
    <div
      className={cn(
        "border-input bg-card focus-within:border-ring focus-within:ring-ring/50 flex min-h-8 flex-wrap items-center gap-1 rounded-lg border px-1.5 py-1 focus-within:ring-[3px]",
        props["aria-invalid"] && "border-destructive",
        disabled && "opacity-50",
        className
      )}
    >
      {value.map((item) => (
        <span key={item} className="bg-secondary flex max-w-full items-center gap-1 rounded-md py-0.5 pr-1 pl-2 text-xs">
          <span className="truncate">{item}</span>
          {!disabled && (
            <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(value.filter((v) => v !== item))}>
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      <input
        {...props}
        disabled={disabled}
        list={suggestions ? listId : undefined}
        className="h-5 min-w-24 flex-1 bg-transparent px-1 outline-none"
        value={text}
        placeholder={value.length ? "" : placeholder}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            add(text)
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1))
          }
        }}
        onBlur={(e) => {
          add(text)
          onBlur?.(e)
        }}
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions
            .filter((s) => !value.includes(s))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      )}
    </div>
  )
}
