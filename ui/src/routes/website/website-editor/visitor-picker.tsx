import { Check, UserRound } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useRecords } from "@/hooks/api/records"

export type Visitor = { id: string; label: string }

const GUEST: Visitor = { id: "", label: "" }
const labelOf = (user: Record<string, any>): string => String(user.name || user.email || user.username || user.id)

type Props = { collection: string; value: Visitor | null; onChange: (value: Visitor | null) => void }

/** Selects who sees the previewed page: a guest or one of the users. */
export const VisitorPicker = ({ collection, value, onChange }: Props) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState("")
  const { data, isPending } = useRecords(collection, { perPage: 200, skipTotal: true, sort: "-@rowid" }, isOpen)

  const users = (data?.items ?? [])
    .map((user: Record<string, any>) => ({ id: user.id as string, label: labelOf(user), text: `${labelOf(user)} ${user.email ?? ""} ${user.id}`.toLowerCase() }))
    .filter((user) => user.text.includes(search.toLowerCase()))
    .slice(0, 50)

  const row = (visitor: Visitor) => (
    <button
      key={visitor.id}
      type="button"
      className="hover:bg-foreground/5 focus-visible:bg-foreground/5 flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] outline-none"
      onClick={() => {
        onChange(visitor.id ? { id: visitor.id, label: visitor.label } : null)
        setIsOpen(false)
      }}
    >
      <span className="min-w-0 flex-1 truncate">{visitor.id ? visitor.label : t("Guest")}</span>
      {(value?.id ?? "") === visitor.id && <Check className="size-4" />}
    </button>
  )

  const title = t("View as: {{name}}", { name: value?.label ?? t("Guest") })

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button variant={value ? "secondary" : "ghost"} size="icon" aria-label={title} title={title}>
          <UserRound />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="p-2">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search users")} aria-label={t("Search users")} autoFocus />
        </div>
        <div className="max-h-72 overflow-y-auto px-2 pb-2">
          {!search && row(GUEST)}
          {users.map(row)}
          {!isPending && !users.length && <p className="text-muted-foreground px-2 py-1.5 text-xs">{t("No results")}</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
