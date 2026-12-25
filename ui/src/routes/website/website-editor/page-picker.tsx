import { Check, ChevronRight, File, FileStack, House, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useRecords } from "@/hooks/api/records"
import { cn } from "@/lib/utils"

import { type Page, recordPath, recordTitle, useEditor } from "./context"

export type PageChoice = { page: Page; record?: Record<string, any>; path: string }

type Props = { value?: { name: string; recordId?: string }; onSelect: (choice: PageChoice) => void; hideNotFound?: boolean }

const rowClass = "hover:bg-foreground/5 focus-visible:bg-foreground/5 flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] outline-none"

/** Searchable list with the pages and the records that have their own page. */
export const PageList = ({ value, onSelect, hideNotFound }: Props) => {
  const { t } = useTranslation()
  const { pages } = useEditor()
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState(() => (value?.recordId ? value.name : ""))

  const label = (page: Page) => (page.name === "index" ? t("Home page") : page.name === "404" ? t("Page not found") : page.name)
  const matches = (page: Page) => `${label(page)} ${page.route}`.toLowerCase().includes(search.toLowerCase())
  const single = pages.filter((p) => !p.collection && matches(p) && !(hideNotFound && p.name === "404"))
  const multiple = pages.filter((p) => p.collection)

  return (
    <div className="flex max-h-96 flex-col">
      <div className="p-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search pages")} aria-label={t("Search pages")} autoFocus />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {single.map((page) => {
          const Icon = page.name === "index" ? House : page.name === "404" ? TriangleAlert : File
          return (
            <button key={page.name} type="button" className={rowClass} onClick={() => onSelect({ page, path: page.route })}>
              <Icon className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{label(page)}</span>
              {value?.name === page.name ? <Check className="size-4" /> : <span className="text-muted-foreground max-w-32 truncate text-xs">{page.route}</span>}
            </button>
          )
        })}
        {multiple.map((page) => {
          const isOpen = open === page.name || !!search
          return (
            <div key={page.name}>
              {(matches(page) || isOpen) && (
                <button type="button" className={rowClass} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : page.name)}>
                  <FileStack className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label(page)}</span>
                  <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} />
                </button>
              )}
              {isOpen && <PageRecords page={page} search={search} value={value} onSelect={onSelect} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const PageRecords = ({ page, search, value, onSelect }: { page: Page; search: string } & Pick<Props, "value" | "onSelect">) => {
  const { t } = useTranslation()
  const { data, isPending, isError } = useRecords(page.collection!, { perPage: 200, skipTotal: true })

  if (isPending) {
    return <Skeleton className="mx-2 my-1 h-8" />
  }
  const records = (data?.items ?? []).filter((r: Record<string, any>) => recordTitle(r).toLowerCase().includes(search.toLowerCase()))
  if (isError || !records.length) {
    return <p className="text-muted-foreground px-9 py-1.5 text-xs">{t("No results")}</p>
  }

  return records.slice(0, 50).map((record: Record<string, any>) => (
    <button key={record.id} type="button" className={cn(rowClass, "pl-9")} onClick={() => onSelect({ page, record, path: recordPath(page.route, record) })}>
      <span className="min-w-0 flex-1 truncate">{recordTitle(record)}</span>
      {value?.name === page.name && value.recordId === record.id && <Check className="size-4" />}
    </button>
  ))
}
