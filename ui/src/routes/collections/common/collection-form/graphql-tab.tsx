import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { Section, SectionBody, SectionHeader, SectionRow } from "@/components/common/section"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useGraphQLInfo } from "@/hooks/api/graphql"
import type { Collection } from "@/lib/js-sdk"

/** GraphQL mapping of the saved collection. */
export const GraphQLTab = ({ collection }: { collection: Collection }) => {
  const { t } = useTranslation()
  const { data, error } = useGraphQLInfo()
  const mapping = data?.collections.find((c) => c.collectionId === collection.id)

  return (
    <Section>
      <SectionHeader
        title="GraphQL"
        description={t("The collections with a List or View rule are exposed in the read-only GraphQL API. The mapping doesn't include unsaved changes.")}
      />
      {(error || data?.enabled === false || (data && !mapping?.included)) && (
        <SectionBody>
          {error && <Callout variant="critical">{error.message}</Callout>}
          {data?.enabled === false && <Callout>{t("The GraphQL API is disabled in the settings.")}</Callout>}
          {data && !mapping?.included && (
            <Callout variant="warning">
              {collection.system ? t("The system collections are not exposed in GraphQL.") : `${t("Not exposed")}: ${mapping?.reason ?? ""}`}
            </Callout>
          )}
        </SectionBody>
      )}
      {mapping?.included && (
        <>
          <div className="border-t">
            <SectionRow title={t("Type")} value={<code>{mapping.typeName}</code>} />
            <SectionRow title={t("Single record")} value={<code>{mapping.singularField}</code>} />
            <SectionRow title={t("List")} value={<code>{mapping.pluralField}</code>} />
            <SectionRow title={t("Sortable fields")} value={<code>{mapping.sortFields.join(", ")}</code>} />
          </div>
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead className="h-8 pl-4 text-xs">{t("Field")}</TableHead>
                <TableHead className="h-8 text-xs">GraphQL</TableHead>
                <TableHead className="h-8 text-xs">{t("Type")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mapping.fields.map((f) => (
                <TableRow key={f.field}>
                  <TableCell className="pl-4">{f.field}</TableCell>
                  <TableCell>{f.name || <span className="text-muted-foreground">{f.reason}</span>}</TableCell>
                  <TableCell>
                    <code>{f.type}</code>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </Section>
  )
}
