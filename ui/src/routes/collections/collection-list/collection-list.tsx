import { Code, Copy, Database, Plus, Settings2, Table2, Trash2, Users } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { ActionMenu } from "@/components/common/action-menu"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, useDataTableQuery } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { useQueryParams } from "@/hooks/use-query-params"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { useDeleteCollectionAction } from "../common/use-delete-collection-action"

export const collectionIcons = { base: Database, auth: Users, view: Table2 }

export const CollectionList = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const permissions = usePermissions()
  const { collections, isPending, error } = useCollections()
  const query = useDataTableQuery({ pageSize: 1000 })
  const [{ view = "app" }, setParams] = useQueryParams(["view"] as const)
  const deleteCollection = useDeleteCollectionAction()
  const canWrite = permissions.can("collections", "write")

  const visible = useMemo(
    () =>
      collections?.filter(
        (c) =>
          (view === "system") === c.system &&
          (!query.q || [c.name, c.id].some((v) => v.toLowerCase().includes(query.q.toLowerCase())))
      ),
    [collections, view, query.q]
  )

  return (
    <SingleColumnPage
      title={t("Collections")}
      icon={Database}
      actions={
        canWrite && (
          <Button asChild>
            <Link to="/collections/create">
              <Plus /> {t("Create collection")}
            </Link>
          </Button>
        )
      }
    >
      <Section>
        <DataTable
          data={visible}
          count={visible?.length}
          isLoading={isPending}
          error={error}
          query={query}
          searchPlaceholder={t("Search collections")}
          toolbar={
            <div className="flex gap-1">
              {[
                { value: "app", label: t("App") },
                { value: "system", label: t("System") },
              ].map((tab) => (
                <Button
                  key={tab.value}
                  variant="ghost"
                  size="sm"
                  className={cn(view === tab.value && "bg-accent")}
                  aria-pressed={view === tab.value}
                  onClick={() => setParams({ view: tab.value === "app" ? null : tab.value })}
                >
                  {tab.label}
                </Button>
              ))}
            </div>
          }
          getRowId={(c) => c.id}
          rowHref={(c) => `/collections/${c.name}`}
          emptyState={
            <EmptyState
              icon={Database}
              title={t("Create your first collection")}
              description={t("Collections store the data of your app and generate its API automatically.")}
            >
              {canWrite && (
                <Button asChild>
                  <Link to="/collections/create">{t("Create collection")}</Link>
                </Button>
              )}
            </EmptyState>
          }
          columns={[
            {
              id: "name",
              header: t("Name"),
              cell: ({ row }) => {
                const Icon = collectionIcons[row.original.type]
                return (
                  <span className="flex items-center gap-2.5 font-medium">
                    <Icon className="text-muted-foreground size-4" /> {row.original.name}
                  </span>
                )
              },
            },
            { id: "type", header: t("Type"), cell: ({ row }) => <StatusBadge>{row.original.type}</StatusBadge> },
            { id: "fields", header: t("Fields"), cell: ({ row }) => row.original.fields.length },
            { id: "updated", header: t("Updated"), cell: ({ row }) => <DateDisplay value={row.original.updated} relative /> },
            {
              id: "actions",
              header: "",
              cell: ({ row: { original: c } }) => (
                <div className="text-right">
                  <ActionMenu
                    groups={[
                      {
                        actions: [
                          canWrite && { icon: <Settings2 />, label: t("Edit collection"), to: `/collections/${c.name}/schema` },
                          { icon: <Code />, label: t("API preview"), to: `/collections/${c.name}/api` },
                          canWrite &&
                            !c.system && {
                              icon: <Copy />,
                              label: t("Duplicate"),
                              onClick: () => navigate("/collections/create", { state: { duplicate: c.id } }),
                            },
                        ],
                      },
                      {
                        actions: [
                          canWrite &&
                            !c.system && {
                              icon: <Trash2 />,
                              label: t("Delete"),
                              destructive: true,
                              onClick: () => deleteCollection(c),
                            },
                        ],
                      },
                    ]}
                  />
                </div>
              ),
            },
          ]}
        />
      </Section>
    </SingleColumnPage>
  )
}
