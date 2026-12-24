import { type ColumnDef, flexRender, getCoreRowModel, type RowSelectionState, useReactTable } from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { EmptyState } from "@/components/common/empty-state"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useQueryParams } from "@/hooks/use-query-params"
import { cn } from "@/lib/utils"

export const PAGE_SIZE = 30

/** Search, sort and page state stored in the url. */
export const useDataTableQuery = (options: { prefix?: string; defaultSort?: string; pageSize?: number } = {}) => {
  const [params, setParams] = useQueryParams(["q", "sort", "page"] as const, options.prefix)

  return {
    q: params.q ?? "",
    sort: params.sort ?? options.defaultSort,
    page: Math.max(1, Number(params.page) || 1),
    perPage: options.pageSize ?? PAGE_SIZE,
    setQuery: (q: string) => setParams({ q, page: null }),
    setSort: (sort?: string) => setParams({ sort: sort === options.defaultSort ? null : sort, page: null }),
    setPage: (page: number) => setParams({ page: page > 1 ? page : null }),
  }
}

export type DataTableQuery = ReturnType<typeof useDataTableQuery>

export type DataTableProps<T> = {
  data?: T[]
  columns: ColumnDef<T, any>[]
  getRowId: (row: T) => string
  isLoading?: boolean
  /** Total number of items (-1 or undefined if unknown). */
  count?: number
  query?: DataTableQuery
  searchPlaceholder?: string
  /** Replaces the default search input. */
  search?: ReactNode
  toolbar?: ReactNode
  rowHref?: (row: T) => string
  onRowClick?: (row: T) => void
  /** Actions of the selected rows (enables the selection). */
  bulkActions?: (ids: string[], clear: () => void) => ReactNode
  emptyState?: ReactNode
  isError?: boolean
  error?: Error | null
}

/**
 * Table with server-side search, sort and pagination.
 *
 * The sortable columns must have `enableSorting: true` and their id must be a valid sort field.
 */
export const DataTable = <T,>({
  data,
  columns,
  getRowId,
  isLoading,
  count,
  query,
  searchPlaceholder,
  search,
  toolbar,
  rowHref,
  onRowClick,
  bulkActions,
  emptyState,
  error,
}: DataTableProps<T>) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})

  const allColumns = useMemo<ColumnDef<T, any>[]>(
    () => [
      ...(bulkActions
        ? [
            {
              id: "__select",
              enableSorting: false,
              header: ({ table }) => (
                <Checkbox
                  aria-label={t("Select all")}
                  checked={table.getIsAllRowsSelected() || (table.getIsSomeRowsSelected() && "indeterminate")}
                  onCheckedChange={(v) => table.toggleAllRowsSelected(!!v)}
                />
              ),
              cell: ({ row }) => (
                <Checkbox
                  aria-label={t("Select row")}
                  checked={row.getIsSelected()}
                  onCheckedChange={(v) => row.toggleSelected(!!v)}
                  onClick={(e) => e.stopPropagation()}
                />
              ),
            } satisfies ColumnDef<T>,
          ]
        : []),
      ...columns,
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, !!bulkActions, t]
  )

  const table = useReactTable({
    data: data ?? [],
    columns: allColumns,
    getRowId,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    defaultColumn: { enableSorting: false },
  })

  // drop the selection of no longer visible rows
  useEffect(() => {
    setRowSelection((prev) => {
      const ids = new Set(data?.map(getRowId))
      const next = Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id)))
      return Object.keys(next).length === Object.keys(prev).length ? prev : next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const selectedIds = Object.keys(rowSelection)
  const sortField = query?.sort?.replace(/^[-+]/, "")
  const isDescending = query?.sort?.startsWith("-")
  const isEmpty = !isLoading && !data?.length
  const isFiltered = !!query?.q

  const toggleSort = (id: string) => {
    if (sortField !== id) {
      query?.setSort(id)
    } else {
      query?.setSort(isDescending ? undefined : `-${id}`)
    }
  }

  const hasToolbar = !!search || !!searchPlaceholder || !!toolbar

  return (
    <div className="relative">
      {hasToolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b p-2">
          {search ?? (searchPlaceholder && query && <DataTableSearch query={query} placeholder={searchPlaceholder} />)}
          {toolbar}
        </div>
      )}
      {isEmpty ? (
        error ? (
          <EmptyState title={t("Failed to load the data")} description={error.message} />
        ) : isFiltered ? (
          <EmptyState icon={Search} title={t("No results")} description={t("Try changing the search or the filters.")} />
        ) : (
          (emptyState ?? <EmptyState title={t("No data yet")} />)
        )
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const content = flexRender(header.column.columnDef.header, header.getContext())
                  const isSorted = sortField === header.column.id
                  const SortIcon = !isSorted ? ArrowUpDown : isDescending ? ArrowDown : ArrowUp

                  return (
                    <TableHead
                      key={header.id}
                      className={cn("text-muted-foreground h-8 text-xs first:pl-4 last:pr-4", header.id === "__select" && "w-10")}
                      aria-sort={isSorted ? (isDescending ? "descending" : "ascending") : undefined}
                    >
                      {header.column.getCanSort() && query ? (
                        <button
                          type="button"
                          className="group hover:text-foreground flex items-center gap-1"
                          onClick={() => toggleSort(header.column.id)}
                        >
                          {content}
                          <SortIcon className={cn("size-3", !isSorted && "opacity-0 group-hover:opacity-60")} />
                        </button>
                      ) : (
                        content
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 8 }, (_, i) => (
                  <TableRow key={i}>
                    {allColumns.map((_, j) => (
                      <TableCell key={j} className="h-10 first:pl-4 last:pr-4">
                        <Skeleton className="h-4 w-full max-w-32" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              : table.getRowModel().rows.map((row) => {
                  const href = rowHref?.(row.original)
                  const isClickable = !!href || !!onRowClick
                  const open = () => (href ? navigate(href) : onRowClick?.(row.original))

                  return (
                    <TableRow
                      key={row.id}
                      data-state={row.getIsSelected() && "selected"}
                      className={cn(isClickable && "cursor-pointer")}
                      tabIndex={isClickable ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (isClickable && e.key === "Enter" && e.target === e.currentTarget) {
                          open()
                        }
                      }}
                      onClick={(e) => {
                        // ignore the portals, links and text selections
                        const target = e.target as HTMLElement
                        if (
                          !isClickable ||
                          !e.currentTarget.contains(target) ||
                          target.closest("a,button,[role=checkbox]") ||
                          window.getSelection()?.toString()
                        ) {
                          return
                        }
                        open()
                      }}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id} className="h-10 max-w-80 truncate first:pl-4 last:pr-4">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  )
                })}
          </TableBody>
        </Table>
      )}
      {query && !isEmpty && <DataTablePagination query={query} count={count} pageItems={data?.length ?? 0} />}
      {bulkActions && selectedIds.length > 0 && (
        <div className="fixed inset-x-0 bottom-6 z-20 mx-auto flex w-fit items-center gap-3 rounded-xl bg-neutral-900 py-2 pr-2 pl-4 text-white shadow-xl">
          <span>{t("{{count}} selected", { count: selectedIds.length })}</span>
          {bulkActions(selectedIds, () => setRowSelection({}))}
          <Button variant="ghost" size="sm" className="text-white hover:bg-white/10" onClick={() => setRowSelection({})}>
            {t("Clear")}
          </Button>
        </div>
      )}
    </div>
  )
}

const DataTableSearch = ({ query, placeholder }: { query: DataTableQuery; placeholder: string }) => {
  const [value, setValue] = useState(query.q)
  const debounced = useDebouncedValue(value)

  useEffect(() => {
    if (debounced !== query.q) {
      query.setQuery(debounced)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  return (
    <div className="relative min-w-48 flex-1">
      <Search className="text-muted-foreground absolute top-2 left-2.5 size-4" />
      <Input className="border-transparent pl-8" placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
    </div>
  )
}

const DataTablePagination = ({ query, count, pageItems }: { query: DataTableQuery; count?: number; pageItems: number }) => {
  const { t } = useTranslation()
  const start = (query.page - 1) * query.perPage
  const hasNext = count === undefined || count < 0 ? pageItems >= query.perPage : start + pageItems < count

  return (
    <div className="bg-muted flex items-center gap-2 border-t px-4 py-2 text-xs">
      <Button variant="outline" size="icon-xs" aria-label={t("Previous page")} disabled={query.page <= 1} onClick={() => query.setPage(query.page - 1)}>
        <ChevronLeft />
      </Button>
      <Button variant="outline" size="icon-xs" aria-label={t("Next page")} disabled={!hasNext} onClick={() => query.setPage(query.page + 1)}>
        <ChevronRight />
      </Button>
      <span className="text-muted-foreground tabular-nums">
        {pageItems ? `${start + 1}–${start + pageItems}` : 0}
        {count !== undefined && count >= 0 && ` ${t("of")} ${count.toLocaleString()}`}
      </span>
    </div>
  )
}
