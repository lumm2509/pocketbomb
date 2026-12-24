import type { ComponentProps } from "react"

import { Input } from "@/components/ui/input"

const pad = (n: number, length = 2) => String(n).padStart(length, "0")

/** Local datetime input of an UTC value ("2022-01-01 00:00:00.000Z"). */
export const DateTimeInput = ({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & { value: string; onChange: (value: string) => void }) => {
  const date = value ? new Date(value.replace(" ", "T")) : null
  const local =
    date && !isNaN(date.getTime())
      ? `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
      : ""

  return (
    <Input
      {...props}
      type="datetime-local"
      step={1}
      value={local}
      onChange={(e) => {
        const next = e.target.value ? new Date(e.target.value) : null
        onChange(next && !isNaN(next.getTime()) ? next.toISOString().replace("T", " ") : "")
      }}
    />
  )
}
