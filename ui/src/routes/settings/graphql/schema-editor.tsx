import { useMutation, useQuery } from "@tanstack/react-query"
import { Upload } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { CodeEditor } from "@/components/common/code-editor"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { StatusBadge, type StatusColor } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { sdk } from "@/lib/client"
import { errorText, toastError } from "@/lib/form-helpers"
import { queryClient } from "@/lib/query-client"

type Schema = { schema: string; source: string; canApply: boolean; drifted: boolean }
type Plan = {
  changes: { collection: string; action: "create" | "update" | "delete"; fields: { name: string; action: string }[] | null; details: string[] | null; destructive: boolean }[] | null
  warnings: string[] | null
  errors: { line: number; column: number; message: string }[] | null
  planHash: string
  canApply: boolean
}

const actionColors: Record<string, StatusColor> = { create: "success", update: "info", delete: "critical" }

/** Edits the collections as a GraphQL schema: the changes are previewed before generating the migration. */
export const SchemaEditor = () => {
  const { t } = useTranslation()
  const file = useRef<HTMLInputElement>(null)
  const [edited, setEdited] = useState<string>()
  const [planned, setPlanned] = useState<{ schema: string; plan: Plan }>()
  const [isConfirmed, setIsConfirmed] = useState(false)

  const { data, error, refetch } = useQuery({
    queryKey: ["graphql", "schema"],
    queryFn: () => sdk.admin.graphql.schema() as Promise<Schema>,
    refetchOnWindowFocus: false,
  })
  const schema = edited ?? data?.schema ?? ""
  const plan = planned?.schema === schema ? planned.plan : undefined
  const isDestructive = !!plan?.changes?.some((c) => c.destructive)

  const preview = useMutation({
    mutationFn: () => sdk.admin.graphql.plan({ schema }) as Promise<Plan>,
    onSuccess: (result) => {
      setPlanned({ schema, plan: result })
      setIsConfirmed(false)
    },
    onError: toastError,
  })
  const apply = useMutation({
    mutationFn: () => sdk.admin.graphql.apply({ schema, planHash: plan!.planHash, allowDestructive: isConfirmed }) as Promise<{ migrationFile?: string }>,
    onSuccess: async ({ migrationFile }) => {
      toast.success(migrationFile ? t("Schema applied ({{file}})", { file: migrationFile }) : t("Schema applied"))
      setEdited(undefined)
      setPlanned(undefined)
      await Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: ["collections"] })])
    },
    onError: (err) => {
      // e.g. the collections changed after the preview
      setPlanned(undefined)
      toastError(err)
    },
  })

  return (
    <Section>
      <SectionHeader
        title={t("Schema")}
        description={t("Describe the collections with a GraphQL schema. Applying it creates, changes or deletes the collections and generates a migration.")}
      >
        <input
          ref={file}
          hidden
          type="file"
          accept=".graphqls,.graphql,text/plain"
          onChange={async (e) => {
            const content = await e.target.files?.[0]?.text()
            if (content !== undefined) {
              setEdited(content)
            }
            e.target.value = ""
          }}
        />
        <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
          <Upload /> {t("Load file")}
        </Button>
      </SectionHeader>
      <SectionBody>
        {error && <Callout variant="critical">{errorText(error)}</Callout>}
        {!data && !error && <Skeleton className="h-64" />}
        {data && (
          <>
            {!data.canApply && (
              <Callout>{t("The schema is read-only because this server can't generate migrations (it requires the migratecmd plugin with automigrate).")}</Callout>
            )}
            {data.drifted && (
              <Callout variant="warning">{t("The collections were changed outside of this editor. Applying the stored schema would change them back.")}</Callout>
            )}
            <CodeEditor value={schema} onChange={setEdited} minHeight="260px" maxHeight="560px" aria-label={t("Schema")} />
            <div className="flex gap-2">
              <Button variant="outline" isLoading={preview.isPending} onClick={() => preview.mutate()}>
                {t("Preview changes")}
              </Button>
              {data.canApply && (
                <Button
                  isLoading={apply.isPending}
                  disabled={!plan?.planHash || !plan.changes?.length || !!plan.errors?.length || (isDestructive && !isConfirmed)}
                  onClick={() => apply.mutate()}
                >
                  {t("Apply")}
                </Button>
              )}
            </div>
            {plan?.errors?.map((e, i) => (
              <Callout key={i} variant="critical">
                {e.line > 0 && (
                  <code>
                    {e.line}:{e.column}
                  </code>
                )}{" "}
                {e.message}
              </Callout>
            ))}
            {plan?.warnings?.map((warning) => (
              <Callout key={warning} variant="warning">
                {warning}
              </Callout>
            ))}
            {plan && !plan.errors?.length && !plan.changes?.length && <p className="text-muted-foreground">{t("There are no changes.")}</p>}
            {!!plan?.changes?.length && (
              <ul className="divide-y rounded-lg border">
                {plan.changes.map((change) => (
                  <li key={change.collection} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <strong>{change.collection}</strong>
                    <StatusBadge color={actionColors[change.action]}>{change.action}</StatusBadge>
                    {change.destructive && <StatusBadge color="critical">{t("Deletes data")}</StatusBadge>}
                    <span className="text-muted-foreground text-xs">
                      {[...(change.details ?? []), ...(change.fields ?? []).map((f) => `${f.action} ${f.name}`)].join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {isDestructive && (
              <Label className="flex items-center gap-2">
                <Checkbox checked={isConfirmed} onCheckedChange={(v) => setIsConfirmed(v === true)} />
                {t("I understand that some data will be permanently deleted.")}
              </Label>
            )}
          </>
        )}
      </SectionBody>
    </Section>
  )
}
