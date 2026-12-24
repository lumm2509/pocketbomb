import { Search, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import type { DataTableQuery } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { filterCompletions } from "@/lib/collections"
import type { Collection } from "@/lib/js-sdk"

/** Search term or filter expression (submitted with Enter). */
export const RecordSearch = ({ collection, query }: { collection: Collection; query: DataTableQuery }) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const [value, setValue] = useState(query.q)
  const completions = useMemo(() => filterCompletions(collection, collections), [collection, collections])

  useEffect(() => setValue(query.q), [query.q])

  // stable callback to not recreate the editor extensions
  const submitRef = useRef(() => {})
  submitRef.current = () => query.setQuery(value.trim())
  const submit = useCallback(() => submitRef.current(), [])

  return (
    <div className="flex min-w-60 flex-1 items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="text-muted-foreground absolute top-2 left-2.5 z-1 size-4" />
        <CodeEditor
          singleLine
          language="filter"
          aria-label={t("Search")}
          className="pl-7"
          placeholder={t('Search or filter, e.g. created > "2026-01-01"')}
          value={value}
          onChange={setValue}
          onSubmit={submit}
          completions={completions}
        />
      </div>
      {value !== query.q && (
        <Button size="sm" onClick={submit}>
          {t("Search")}
        </Button>
      )}
      {(value || query.q) && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("Clear")}
          onClick={() => {
            setValue("")
            query.setQuery("")
          }}
        >
          <X />
        </Button>
      )}
    </div>
  )
}
