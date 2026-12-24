import { useMutation } from "@tanstack/react-query"
import { Play } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { CodeEditor } from "@/components/common/code-editor"
import { JsonView } from "@/components/common/json-view-section"
import { StatusBadge, type StatusColor } from "@/components/common/status-badge"
import { RouteDrawer } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useCollection } from "@/hooks/api/collections"
import { useGraphQLInfo } from "@/hooks/api/graphql"
import { backendUrl, sdk } from "@/lib/client"
import type { Collection } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { collectionEndpoints } from "./endpoints"

const methodColors: Record<string, StatusColor> = { GET: "info", POST: "success", PATCH: "warning", DELETE: "critical" }
const GRAPHQL = "graphql"

export const CollectionApi = () => {
  const { t } = useTranslation()
  const { collection: name } = useParams()
  const { collection } = useCollection(name)
  const [active, setActive] = useState("list")

  if (!collection) {
    return (
      <RouteDrawer>
        <RouteDrawer.Header title={t("API preview")} />
      </RouteDrawer>
    )
  }

  const endpoints = collectionEndpoints(t, collection, backendUrl)
  const endpoint = endpoints.find((e) => e.id === active)
  const groups = [...new Set(endpoints.map((e) => e.group))]
  const itemClass = (isActive: boolean) =>
    cn("hover:bg-muted h-7 w-full truncate rounded-lg px-2.5 text-left", isActive ? "bg-accent font-medium" : "text-muted-foreground")

  return (
    <RouteDrawer className="max-w-5xl">
      <RouteDrawer.Header title={`${t("API preview")} · ${collection.name}`} />
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav className="shrink-0 space-y-3 overflow-y-auto border-r p-3 max-md:max-h-40 max-md:border-b md:w-48">
          {groups.map((group) => (
            <div key={group}>
              <div className="text-muted-foreground mb-1 px-2.5 text-xs font-semibold">{group}</div>
              {endpoints
                .filter((e) => e.group === group)
                .map((e) => (
                  <button key={e.id} type="button" className={itemClass(active === e.id)} onClick={() => setActive(e.id)}>
                    {e.title}
                  </button>
                ))}
            </div>
          ))}
          {!collection.system && (
            <button type="button" className={itemClass(active === GRAPHQL)} onClick={() => setActive(GRAPHQL)}>
              GraphQL
            </button>
          )}
        </nav>
        <RouteDrawer.Body className="space-y-5">
          {active === GRAPHQL && <GraphQLPreview collection={collection} />}
          {endpoint && (
            <>
              <p>{endpoint.description}</p>
              <div className="bg-muted flex items-center gap-2 rounded-lg border px-3 py-2">
                <StatusBadge color={methodColors[endpoint.method]}>{endpoint.method}</StatusBadge>
                <code className="text-xs break-all">{endpoint.path}</code>
              </div>
              {endpoint.auth && <p className="text-muted-foreground text-xs">{endpoint.auth}</p>}
              <Tabs defaultValue="js">
                <TabsList>
                  <TabsTrigger value="js">JavaScript</TabsTrigger>
                  <TabsTrigger value="curl">cURL</TabsTrigger>
                </TabsList>
                <TabsContent value="js">
                  <JsonView data={endpoint.request.js} />
                </TabsContent>
                <TabsContent value="curl">
                  <JsonView data={endpoint.request.curl} />
                </TabsContent>
              </Tabs>
              {endpoint.params?.map((group) => (
                <div key={group.title} className="space-y-2">
                  <h3 className="font-semibold">{group.title}</h3>
                  <dl className="divide-y rounded-lg border">
                    {group.items.map((param) => (
                      <div key={param.name} className="grid grid-cols-[minmax(120px,1fr)_100px_2fr] gap-3 px-3 py-2">
                        <dt className="min-w-0">
                          <code className="text-xs break-all">{param.name}</code>
                          {param.required && <span className="text-destructive"> *</span>}
                        </dt>
                        <dd className="text-muted-foreground text-xs">{param.type}</dd>
                        <dd className="text-xs break-words">{param.description}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
              {endpoint.response && (
                <div className="space-y-2">
                  <h3 className="font-semibold">{t("Response")}</h3>
                  <JsonView data={JSON.parse(endpoint.response)} />
                </div>
              )}
            </>
          )}
        </RouteDrawer.Body>
      </div>
    </RouteDrawer>
  )
}

const GraphQLPreview = ({ collection }: { collection: Collection }) => {
  const { t } = useTranslation()
  const { data } = useGraphQLInfo()
  const mapping = data?.collections.find((c) => c.collectionId === collection.id)
  const [edited, setEdited] = useState<string>()

  const fields = mapping?.fields.filter((f) => f.name && f.type && /^\[?(ID|String|Float|Int|Boolean|DateTime|JSON)!?\]?!?$/.test(f.type)) ?? []
  const query =
    edited ??
    (mapping?.included
      ? `query {\n  ${mapping.pluralField}(first: 10) {\n    nodes {\n${fields.map((f) => `      ${f.name}`).join("\n")}\n    }\n  }\n}`
      : "")
  const run = useMutation({ mutationFn: () => sdk.admin.graphql.query(query) })

  if (data && !mapping?.included) {
    return <Callout variant="warning">{`${t("Not exposed")}: ${mapping?.reason ?? ""}`}</Callout>
  }

  return (
    <>
      <p>{t("Read-only GraphQL API protected by the same List and View rules.")}</p>
      <div className="bg-muted flex items-center gap-2 rounded-lg border px-3 py-2">
        <StatusBadge color="success">POST</StatusBadge>
        <code className="text-xs">/api/graphql</code>
      </div>
      {data?.enabled === false && <Callout>{t("The GraphQL API is disabled in the settings.")}</Callout>}
      <CodeEditor value={query} onChange={setEdited} minHeight="180px" aria-label={t("Query")} />
      <Button size="sm" isLoading={run.isPending} disabled={!query || !data?.enabled} onClick={() => run.mutate()}>
        <Play /> {t("Run query")}
      </Button>
      {run.error && <Callout variant="critical">{run.error.message}</Callout>}
      {run.data && <JsonView data={run.data} />}
    </>
  )
}
