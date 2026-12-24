import { useQuery } from "@tanstack/react-query"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CodeField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { sdk } from "@/lib/client"
import type { Collection } from "@/lib/js-sdk"

export const ViewQueryTab = () => {
  const { t } = useTranslation()
  const { control } = useFormContext<Collection>()
  const query = useDebouncedValue(useWatch({ control, name: "viewQuery" }) ?? "", 400)

  const { data, error, isFetching } = useQuery({
    queryKey: ["collections", "dry-run-view", query],
    queryFn: () => sdk.admin.collections.dryRunView(query),
    enabled: !!query.trim(),
    retry: false,
    placeholderData: (previous) => previous,
  })
  const names: string[] = data?.fields?.map((f: any) => f.name) ?? []

  return (
    <>
      <Section>
        <SectionHeader title={t("Select query")} description={t("The fields of the view are generated from this query.")} />
        <SectionBody>
          <CodeField name="viewQuery" language="sql" minHeight="140px" placeholder="SELECT id, name FROM posts" />
          <ul className="text-muted-foreground list-disc space-y-0.5 pl-4 text-xs">
            <li>{t("Wildcard columns (*) are not supported.")}</li>
            <li>
              {t("The query must have a unique id column. If there isn't one, use:")} <code>(ROW_NUMBER() OVER()) as id</code>
            </li>
            <li>
              {t("The expressions must have an alias, e.g.")} <code>MAX(balance) as maxBalance</code>
            </li>
            <li>{t("The UNION queries must be wrapped in a subquery.")}</li>
          </ul>
        </SectionBody>
      </Section>
      {error ? (
        <Callout variant="critical">{error.message}</Callout>
      ) : (
        names.length > 0 && (
          <Section className={isFetching ? "opacity-60" : undefined}>
            <SectionHeader title={t("Preview")} />
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  {names.map((name) => (
                    <TableHead key={name} className="h-8 text-xs first:pl-4">
                      {name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.sample?.map((row: any, i: number) => (
                  <TableRow key={i}>
                    {names.map((name) => (
                      <TableCell key={name} className="max-w-60 truncate first:pl-4">
                        {typeof row[name] === "object" ? JSON.stringify(row[name]) : String(row[name])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        )
      )}
    </>
  )
}
