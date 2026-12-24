import { Users } from "lucide-react"
import { useTranslation } from "react-i18next"

import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { useAnalyticsPersons } from "@/hooks/api/analytics"
import type { AnalyticsPerson } from "@/lib/js-sdk"
import { filterValue } from "@/lib/js-sdk/filter"

import { AnalyticsGuard, personHref } from "../common"

export const personName = (person?: AnalyticsPerson | null) =>
  person?.properties?.name || person?.properties?.email || person?.properties?.username || ""

export const AnalyticsPersonList = () => {
  const { t } = useTranslation()

  return (
    <SingleColumnPage title={t("People")} icon={Users}>
      <AnalyticsGuard>
        <Persons />
      </AnalyticsGuard>
    </SingleColumnPage>
  )
}

const Persons = () => {
  const { t } = useTranslation()
  const query = useDataTableQuery({ defaultSort: "-updated" })
  const { data, isPending, error } = useAnalyticsPersons({
    page: query.page,
    perPage: query.perPage,
    sort: query.sort,
    filter: query.q ? `id ~ ${filterValue(query.q)} || properties ~ ${filterValue(query.q)}` : "",
  })

  return (
    <Section>
      <DataTable
        data={data?.items}
        count={data?.totalItems}
        isLoading={isPending}
        error={error}
        query={query}
        searchPlaceholder={t("Search by id, name or email")}
        getRowId={(person) => person.id}
        rowHref={(person) => personHref(person.id)}
        emptyState={
          <EmptyState
            icon={Users}
            title={t("No identified people yet")}
            description={t("People appear here after calling posthog.identify() in your app.")}
          />
        }
        columns={[
          {
            id: "id",
            header: t("Person"),
            enableSorting: true,
            cell: ({ row }) => (
              <>
                <span className="font-medium">{personName(row.original) || row.original.id}</span>
                {personName(row.original) && <span className="text-muted-foreground ml-2 text-xs">{row.original.id}</span>}
              </>
            ),
          },
          {
            id: "identified",
            header: t("Status"),
            cell: ({ row }) =>
              row.original.identified ? <StatusBadge color="success">{t("Identified")}</StatusBadge> : <StatusBadge>{t("Anonymous")}</StatusBadge>,
          },
          { id: "created", header: t("First seen"), enableSorting: true, cell: ({ row }) => <DateDisplay value={row.original.created} /> },
          { id: "updated", header: t("Last update"), enableSorting: true, cell: ({ row }) => <DateDisplay value={row.original.updated} relative /> },
        ]}
      />
    </Section>
  )
}
