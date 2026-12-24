import { useQuery } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { ChevronsUpDown, CodeXml, Columns3, Eraser, Plus, RefreshCw, Settings2, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { CopyButton } from "@/components/common/copy-button"
import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { useCollection } from "@/hooks/api/collections"
import { recordsQueryKeys, useDeleteRecords, useRecords } from "@/hooks/api/records"
import { sdk } from "@/lib/client"
import { fieldTypes, searchableFields, searchFilter } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"
import { collectionIcons } from "@/routes/collections/collection-list/collection-list"
import { useDeleteCollectionAction, useTruncateCollectionAction } from "@/routes/collections/common/use-delete-collection-action"

import { FieldValue } from "../common/field-value"
import { RecordSearch } from "./record-search"

export const RecordList = () => {
  const { collection: name } = useParams()
  const { collection, isPending, error } = useCollection(name)

  if (error) {
    throw error
  }
  if (isPending) {
    return <Skeleton className="h-96 rounded-xl" />
  }
  if (!collection) {
    throw new Response("Not found", { status: 404 })
  }

  return <CollectionRecords key={collection.id} collection={collection} />
}

const hiddenColumnsKey = (id: string) => `pb_hidden_columns_${id}`

const useHiddenColumns = (collection: Collection) => {
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(hiddenColumnsKey(collection.id)) || "[]")
    } catch {
      return []
    }
  })

  const toggle = (name: string) => {
    const next = hidden.includes(name) ? hidden.filter((n) => n !== name) : [...hidden, name]
    setHidden(next)
    localStorage.setItem(hiddenColumnsKey(collection.id), JSON.stringify(next))
  }

  return { hidden, toggle }
}

const CollectionRecords = ({ collection }: { collection: Collection }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const permissions = usePermissions()
  const deleteCollection = useDeleteCollectionAction()
  const truncateCollection = useTruncateCollectionAction()
  const { hidden, toggle } = useHiddenColumns(collection)
  const isView = collection.type === "view"
  const query = useDataTableQuery({ defaultSort: isView ? undefined : "-@rowid" })
  const canWriteSchema = permissions.can("collections", "write")
  const canCreate = !isView && permissions.canCollection(collection, "create")
  const canDelete = !isView && permissions.canCollection(collection, "delete")

  const fields = useMemo(() => collection.fields.filter((f) => f.type !== "password" && f.name !== "tokenKey"), [collection])
  const filter = searchFilter(query.q, searchableFields(collection))
  const expand = fields
    .filter((f) => f.type === "relation")
    .map((f) => f.name)
    .join(",")

  const { data, isPending, isFetching, error } = useRecords(collection.name, {
    page: query.page,
    perPage: query.perPage,
    sort: query.sort,
    filter,
    expand,
    skipTotal: true,
  })
  // counted apart because it can be slow in big collections
  const { data: count } = useQuery({
    queryKey: [...recordsQueryKeys.all(collection.name), "count", filter],
    queryFn: () => sdk.admin.records(collection.name).list({ perPage: 1, fields: "id", filter }).then((r) => r.totalItems),
    retry: false,
  })
  const { mutateAsync: deleteRecords, isPending: isDeleting } = useDeleteRecords(collection.name)

  const columns = useMemo<ColumnDef<RecordModel>[]>(
    () =>
      fields
        .filter((field) => !hidden.includes(field.name))
        .map((field) => {
          const Icon = fieldTypes[field.type]?.icon
          return {
            id: field.name,
            enableSorting: true,
            header: () => (
              <span className="flex items-center gap-1.5">
                {Icon && <Icon className="size-3.5" />} {field.name}
              </span>
            ),
            cell: ({ row: { original: record } }) =>
              field.name === "id" ? (
                <span className="flex items-center gap-1">
                  <code className="text-xs">{record.id}</code>
                  <CopyButton content={record.id} />
                </span>
              ) : (
                <FieldValue record={record} field={field} />
              ),
          }
        }),
    [fields, hidden]
  )

  const removeSelected = async (ids: string[], clear: () => void) => {
    if (
      await prompt({
        title: t("Delete {{count}} records?", { count: ids.length }),
        description: t("This action can't be undone."),
        confirmText: t("Delete"),
        destructive: true,
      })
    ) {
      try {
        await deleteRecords(ids)
        toast.success(t("Records deleted"))
        clear()
      } catch (e) {
        toastError(e)
      }
    }
  }

  return (
    <SingleColumnPage
      title={collection.name}
      icon={collectionIcons[collection.type]}
      breadcrumbs={[{ label: t("Collections"), to: "/collections" }]}
      subtitle={
        <>
          <CollectionSwitcher current={collection} />
          {collection.type !== "base" && <StatusBadge>{collection.type}</StatusBadge>}
        </>
      }
      actions={
        <>
          <Button variant="outline" size="icon" aria-label={t("Refresh")} onClick={() => queryClient.invalidateQueries({ queryKey: recordsQueryKeys.all(collection.name) })}>
            <RefreshCw className={isFetching ? "animate-spin" : undefined} />
          </Button>
          <Button asChild variant="outline">
            <Link to="api">
              <CodeXml /> {t("API preview")}
            </Link>
          </Button>
          {canWriteSchema && (
            <Button asChild variant="outline">
              <Link to="schema">
                <Settings2 /> {t("Edit collection")}
              </Link>
            </Button>
          )}
          {canCreate && (
            <Button asChild>
              <Link to="create">
                <Plus /> {t("New record")}
              </Link>
            </Button>
          )}
          {canWriteSchema && (
            <ActionMenu
              groups={[
                {
                  actions: [
                    !isView && {
                      icon: <Eraser />,
                      label: t("Delete all records"),
                      destructive: true,
                      onClick: () => truncateCollection(collection),
                    },
                    !collection.system && {
                      icon: <Trash2 />,
                      label: t("Delete collection"),
                      destructive: true,
                      onClick: async () => (await deleteCollection(collection)) && navigate("/collections"),
                    },
                  ],
                },
              ]}
            />
          )}
        </>
      }
    >
      <Section>
        <DataTable
          data={data?.items}
          columns={columns}
          count={count}
          isLoading={isPending}
          error={error}
          query={query}
          getRowId={(record) => record.id}
          rowHref={(record) => `/collections/${collection.name}/${record.id}/edit${window.location.hash.match(/\?.*$/)?.[0] ?? ""}`}
          search={<RecordSearch collection={collection} query={query} />}
          toolbar={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label={t("Columns")}>
                  <Columns3 />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-96">
                {fields.map((field) => (
                  <DropdownMenuCheckboxItem
                    key={field.name}
                    checked={!hidden.includes(field.name)}
                    onCheckedChange={() => toggle(field.name)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {field.name}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          }
          bulkActions={
            canDelete
              ? (ids, clear) => (
                  <Button variant="destructive" size="sm" isLoading={isDeleting} onClick={() => removeSelected(ids, clear)}>
                    {t("Delete")}
                  </Button>
                )
              : undefined
          }
          emptyState={
            <EmptyState icon={collectionIcons[collection.type]} title={t("No records yet")}>
              {canCreate && (
                <Button asChild>
                  <Link to="create">{t("New record")}</Link>
                </Button>
              )}
            </EmptyState>
          }
        />
      </Section>
    </SingleColumnPage>
  )
}

/** Quick jump to another collection. */
const CollectionSwitcher = ({ current }: { current: Collection }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { collections } = useCollection()
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={t("Switch collection")}>
          <ChevronsUpDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <Command>
          <CommandInput placeholder={t("Search collections")} />
          <CommandList>
            <CommandEmpty>{t("No results")}</CommandEmpty>
            {collections
              ?.filter((c) => c.id !== current.id)
              .sort((a, b) => Number(a.system) - Number(b.system))
              .map((c) => {
                const Icon = collectionIcons[c.type]
                return (
                  <CommandItem
                    key={c.id}
                    value={c.name}
                    onSelect={() => {
                      setOpen(false)
                      void navigate(`/collections/${c.name}`)
                    }}
                  >
                    <Icon /> {c.name}
                  </CommandItem>
                )
              })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
