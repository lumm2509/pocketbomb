import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { ArrowUp, Check, Plus, Search, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Drawer, RouteDrawer } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useCollections } from "@/hooks/api/collections"
import { recordsQueryKeys } from "@/hooks/api/records"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { sdk } from "@/lib/client"
import { isMultiple, recordSummary, searchableFields, searchFilter } from "@/lib/collections"
import type { Collection, CollectionField, RecordModel } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { RecordForm } from "./record-form"

type RelationInputProps = {
  value: string | string[]
  onChange: (value: string | string[]) => void
  field: CollectionField
  id?: string
  "aria-invalid"?: boolean
}

const BATCH = 100
const PAGE = 50

const presentableRelations = (collection?: Collection) =>
  collection?.fields
    .filter((f) => f.type === "relation" && f.presentable)
    .map((f) => f.name)
    .join(",")

export const RelationInput = ({ value, onChange, field, id, ...props }: RelationInputProps) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const [isPicking, setIsPicking] = useState(false)
  const collection = collections?.find((c) => c.id === field.collectionId)
  const ids = [value ?? []].flat().filter(Boolean)
  const multiple = isMultiple(field)
  const set = (next: string[]) => onChange(multiple ? next : (next[0] ?? ""))

  const { data: records } = useQuery({
    queryKey: [...recordsQueryKeys.all(collection?.name ?? ""), "relation", ids],
    queryFn: async () => {
      const result: RecordModel[] = []
      // in batches to prevent reaching the filter limits
      for (let i = 0; i < ids.length; i += BATCH) {
        const filter = ids
          .slice(i, i + BATCH)
          .map((v) => `id = ${JSON.stringify(v)}`)
          .join(" || ")
        const page = await sdk.admin
          .records(collection!.name)
          .list({ filter, perPage: BATCH, skipTotal: true, expand: presentableRelations(collection) })
        result.push(...page.items)
      }
      return result
    },
    enabled: !!collection && ids.length > 0,
    placeholderData: (previous) => previous,
  })

  return (
    <div className={cn("rounded-lg border", props["aria-invalid"] && "border-destructive")}>
      {ids.map((recordId, i) => {
        const record = records?.find((r) => r.id === recordId)
        return (
          <div key={recordId} className="flex items-center gap-2 border-b py-1 pr-2 pl-3">
            <span className="min-w-0 flex-1 truncate">{record ? recordSummary(record, collection, collections) : recordId}</span>
            {record && <code className="text-muted-foreground text-xs">{recordId}</code>}
            {i > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("Move up")}
                onClick={() => set(ids.map((v, j) => (j === i ? ids[i - 1] : j === i - 1 ? recordId : v)))}
              >
                <ArrowUp />
              </Button>
            )}
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("Remove")} onClick={() => set(ids.filter((_, j) => j !== i))}>
              <X />
            </Button>
          </div>
        )
      })}
      <Button id={id} type="button" variant="ghost" className="text-muted-foreground w-full" disabled={!collection} onClick={() => setIsPicking(true)}>
        <Search /> {t("Select records")}
      </Button>
      {isPicking && collection && (
        <RecordPicker
          collection={collection}
          max={multiple ? field.maxSelect : 1}
          selected={ids}
          onClose={() => setIsPicking(false)}
          onSelect={(next) => {
            set(next)
            setIsPicking(false)
          }}
        />
      )}
    </div>
  )
}

type RecordPickerProps = { collection: Collection; max: number; selected: string[]; onSelect: (ids: string[]) => void; onClose: () => void }

export const RecordPicker = ({ collection, max, selected: initial, onSelect, onClose }: RecordPickerProps) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const permissions = usePermissions()
  const [selected, setSelected] = useState(initial)
  const [term, setTerm] = useState("")
  const [isCreating, setIsCreating] = useState(false)
  const filter = searchFilter(useDebouncedValue(term), searchableFields(collection))

  const { data, error, isPending, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: [...recordsQueryKeys.all(collection.name), "picker", filter],
    queryFn: ({ pageParam }) =>
      sdk.admin.records(collection.name).list({
        page: pageParam,
        perPage: PAGE,
        filter,
        skipTotal: true,
        sort: collection.type === "view" ? "" : "-@rowid",
        expand: presentableRelations(collection),
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.items.length === PAGE ? last.page + 1 : undefined),
    placeholderData: (previous) => previous,
  })
  const records = data?.pages.flatMap((p) => p.items) ?? []

  const toggle = (id: string) => {
    if (max === 1) {
      onSelect([id])
    } else if (selected.includes(id)) {
      setSelected(selected.filter((v) => v !== id))
    } else if (selected.length < max) {
      setSelected([...selected, id])
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col">
        <DialogHeader>
          <DialogTitle>{t("Select {{name}} records", { name: collection.name })}</DialogTitle>
          <DialogDescription>{max > 1 ? t("{{count}} of max {{max}} selected", { count: selected.length, max }) : t("Select a record")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input autoFocus placeholder={t("Search or filter")} value={term} onChange={(e) => setTerm(e.target.value)} />
          {collection.type !== "view" && permissions.canCollection(collection, "create") && (
            <Button type="button" variant="outline" onClick={() => setIsCreating(true)}>
              <Plus /> {t("New")}
            </Button>
          )}
        </div>
        <ul className="min-h-60 flex-1 overflow-y-auto rounded-lg border">
          {isPending && <Skeleton className="m-2 h-40" />}
          {error && <li className="text-destructive p-4">{error.message}</li>}
          {data && !records.length && <li className="text-muted-foreground p-8 text-center">{t("No results")}</li>}
          {records.map((record) => (
            <li key={record.id} className="border-b last:border-b-0">
              <button
                type="button"
                aria-pressed={selected.includes(record.id)}
                className="hover:bg-muted flex w-full items-center gap-2 px-3 py-2 text-left"
                onClick={() => toggle(record.id)}
              >
                <Check className={cn("size-4 shrink-0", !selected.includes(record.id) && "opacity-0")} />
                <span className="min-w-0 flex-1 truncate">{recordSummary(record, collection, collections)}</span>
                <code className="text-muted-foreground text-xs">{record.id}</code>
              </button>
            </li>
          ))}
          {hasNextPage && (
            <li className="p-2 text-center">
              <Button type="button" variant="ghost" size="sm" isLoading={isFetchingNextPage} onClick={() => fetchNextPage()}>
                {t("Load more")}
              </Button>
            </li>
          )}
        </ul>
        {max > 1 && (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => onSelect(selected)}>
              {t("Set selection")}
            </Button>
          </DialogFooter>
        )}
        <Drawer open={isCreating} onOpenChange={setIsCreating} className="z-60">
          <RouteDrawer.Header title={t("New {{name}} record", { name: collection.name })} />
          <RecordForm
            nested
            collection={collection}
            onSaved={(record) => {
              setIsCreating(false)
              toggle(record.id)
            }}
          />
        </Drawer>
      </DialogContent>
    </Dialog>
  )
}
