import { useMutation } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, Download, History, Play, SquareTerminal } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CodeEditor } from "@/components/common/code-editor"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { downloadFile } from "@/lib/download"
import { errorText } from "@/lib/form-helpers"
import { queryClient } from "@/lib/query-client"

type SQLResult = { execTime: number; affectedRows: number; columns: { name: string; type: string }[] | null; rows: unknown[][] | null }

const HISTORY_KEY = "pbSQLHistory"
const MAX_ROWS = 1000

const readHistory = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]")
  } catch {
    return []
  }
}

const cellText = (value: unknown) => (value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value))
const toCSV = (rows: unknown[][]) => rows.map((row) => row.map((v) => `"${cellText(v).replace(/"/g, '""')}"`).join(",")).join("\n")

const compare = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number" ? a - b : cellText(a).localeCompare(cellText(b), undefined, { numeric: true })

export const SQLConsole = () => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const [query, setQuery] = useState("")
  const [history, setHistory] = useState(readHistory)
  const [sort, setSort] = useState<{ column: number; isDescending: boolean }>()

  const { mutate, data, error, isPending } = useMutation({
    mutationFn: (sql: string) => sdk.admin.sql(sql) as Promise<SQLResult>,
    onSuccess: (result, sql) => {
      setSort(undefined)
      const next = [sql, ...history.filter((h) => h !== sql)].slice(0, 30)
      setHistory(next)
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
      // the statement could have changed any data
      if (!result.columns?.length) {
        void queryClient.invalidateQueries()
      }
    },
  })

  const run = () => {
    if (query.trim() && !isPending) {
      mutate(query.trim())
    }
  }

  const completions = useMemo(
    () => [...new Set((collections ?? []).flatMap((c) => [c.name, ...c.fields.map((f) => f.name)]))],
    [collections]
  )
  const columns = data?.columns ?? []
  const rows = useMemo(() => {
    const result = data?.rows ?? []
    return sort ? [...result].sort((a, b) => compare(a[sort.column], b[sort.column]) * (sort.isDescending ? -1 : 1)) : result
  }, [data, sort])

  return (
    <SingleColumnPage
      title={t("SQL console")}
      icon={SquareTerminal}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={!history.length}>
                <History /> {t("History")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-96">
              {history.map((sql) => (
                <DropdownMenuItem key={sql} onSelect={() => setQuery(sql)}>
                  <code className="truncate text-xs">{sql}</code>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button isLoading={isPending} disabled={!query.trim()} onClick={run}>
            <Play /> {t("Run")}
          </Button>
        </>
      }
    >
      <Callout variant="warning">{t("The statements run directly in the database, without API rules, validations or hooks. The changes can't be undone.")}</Callout>
      <CodeEditor language="sql" value={query} onChange={setQuery} onSubmit={run} completions={completions} minHeight="160px" maxHeight="360px" placeholder="SELECT * FROM users LIMIT 100" aria-label="SQL" />
      {error && <Callout variant="critical">{errorText(error)}</Callout>}
      {data && (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted-foreground">
              {columns.length ? t("{{count}} rows", { count: rows.length }) : t("{{count}} affected rows", { count: data.affectedRows })} · {data.execTime} ms
              {rows.length > MAX_ROWS && ` · ${t("only the first {{count}} are shown", { count: MAX_ROWS })}`}
            </p>
            {rows.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => downloadFile(toCSV([columns.map((c) => c.name), ...rows]), "sql_result.csv", "text/csv")}>
                <Download /> CSV
              </Button>
            )}
          </div>
          {columns.length > 0 && (
            <Section>
              <Table>
                <TableHeader className="bg-muted">
                  <TableRow>
                    {columns.map((column, i) => (
                      <TableHead key={i} className="h-8 text-xs" title={column.type}>
                        <button
                          type="button"
                          className="flex items-center gap-1"
                          onClick={() => setSort({ column: i, isDescending: sort?.column === i && !sort.isDescending })}
                        >
                          {column.name}
                          {sort?.column === i && (sort.isDescending ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                        </button>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, MAX_ROWS).map((row, r) => (
                    <TableRow key={r}>
                      {row.map((value, i) => (
                        <TableCell key={i} className="max-w-80 truncate font-mono text-xs" title={cellText(value)}>
                          {value === null ? <span className="text-muted-foreground">NULL</span> : cellText(value)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
          )}
        </>
      )}
    </SingleColumnPage>
  )
}
