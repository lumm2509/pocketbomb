import { ScrollText } from "lucide-react"
import { useTranslation } from "react-i18next"

import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { useLLMLogs } from "@/hooks/api/llm"
import { searchFilter } from "@/lib/collections"
import { joinFilters } from "@/lib/js-sdk"

import { LLMActions, LLMDisabledNotice } from "../common/llm-actions"
import { formatDuration, LLMStatus } from "../common/llm-status"
import { LLMFilters, useLLMFilters } from "../common/use-llm-filters"

export const LLMLogList = () => {
  const { t } = useTranslation()
  const filters = useLLMFilters()
  const query = useDataTableQuery({ defaultSort: "-created", pageSize: 50 })
  const { data, isPending, error } = useLLMLogs({
    page: query.page,
    perPage: query.perPage,
    sort: query.sort,
    filter: joinFilters(filters.filter, searchFilter(query.q, ["id", "profile", "model", "provider", "error", "authRecord", "ip"])),
  })

  return (
    <SingleColumnPage title={t("LLM calls")} icon={ScrollText} actions={<LLMActions onRefresh={filters.range.refresh} />}>
      <LLMDisabledNotice />
      <LLMFilters filters={filters} />
      <Section>
        <DataTable
          data={data?.items}
          count={data?.totalItems}
          isLoading={isPending}
          error={error}
          query={query}
          searchPlaceholder={t("Search or filter, e.g. inputTokens > 1000")}
          getRowId={(log) => log.id}
          rowHref={(log) => `/llm/logs/${log.id}${window.location.hash.match(/\?.*$/)?.[0] ?? ""}`}
          emptyState={<EmptyState icon={ScrollText} title={t("No LLM calls for this date range")} />}
          columns={[
            { id: "status", header: t("Status"), enableSorting: true, cell: ({ row }) => <LLMStatus status={row.original.status} /> },
            { id: "profile", header: t("Profile"), enableSorting: true, cell: ({ row }) => <span className="font-medium">{row.original.profile}</span> },
            { id: "model", header: t("Model"), enableSorting: true, cell: ({ row }) => row.original.model },
            {
              id: "authRecord",
              header: t("User"),
              cell: ({ row }) => <span className="text-muted-foreground">{row.original.authRecord || row.original.ip}</span>,
            },
            { id: "inputTokens", header: t("Input"), enableSorting: true, cell: ({ row }) => row.original.inputTokens.toLocaleString() },
            { id: "outputTokens", header: t("Output"), enableSorting: true, cell: ({ row }) => row.original.outputTokens.toLocaleString() },
            { id: "durationMs", header: t("Duration"), enableSorting: true, cell: ({ row }) => formatDuration(row.original.durationMs) },
            { id: "created", header: t("Date"), enableSorting: true, cell: ({ row }) => <DateDisplay value={row.original.created} /> },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
