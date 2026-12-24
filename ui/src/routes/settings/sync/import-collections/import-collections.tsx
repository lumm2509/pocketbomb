import { useMutation } from "@tanstack/react-query"
import { Download, Upload } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { CodeEditor } from "@/components/common/code-editor"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { describeChanges } from "@/lib/collections"
import { errorText } from "@/lib/form-helpers"
import { queryClient } from "@/lib/query-client"

import { cleanCollection, compareSchemas, matchIds, parseSchema } from "../common/schema"

type Mode = "add" | "merge" | "replace"

export const ImportCollections = () => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const [text, setText] = useState("")
  const [mode, setMode] = useState<Mode>("add")
  const file = useRef<HTMLInputElement>(null)

  const current = useMemo(() => (collections ?? []).map(cleanCollection), [collections])
  const parsed = useMemo(() => parseSchema(text), [text])
  const matched = useMemo(() => parsed && matchIds(parsed, current), [parsed, current])
  const hasOtherIds = !!parsed && JSON.stringify(parsed) !== JSON.stringify(matched)

  const deleteMissing = mode !== "add"
  const target = useMemo(() => {
    if (!parsed) {
      return undefined
    }
    return mode === "merge" ? [...current.filter((c) => !parsed.some((n) => n.id === c.id)), ...parsed] : parsed
  }, [parsed, current, mode])
  const changes = useMemo(() => target && compareSchemas(current, target, deleteMissing), [target, current, deleteMissing])
  const hasChanges = !!changes && changes.added.length + changes.updated.length + changes.deleted.length > 0

  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: () => sdk.admin.collections.import(target!, deleteMissing),
    onSuccess: async () => {
      toast.success(t("Collections imported"))
      setText("")
      await queryClient.invalidateQueries()
    },
  })

  const onImport = async () => {
    const lostFields = changes!.updated.flatMap(({ before, after }) => describeChanges(t, before, after).map((line) => `• ${after.name}: ${line}`))
    const deleted = changes!.deleted.map((c) => `• ${t("Deleted collection {{name}} with all its records", { name: c.name })}`)
    const confirmed = await prompt({
      title: t("Import the collections?"),
      description: [...deleted, ...lostFields].join("\n"),
      confirmText: t("Import"),
      destructive: deleted.length + lostFields.length > 0,
      verificationText: deleted.length ? "import" : undefined,
    })
    if (confirmed) {
      mutate()
    }
  }

  const modes: Record<Mode, [string, string]> = {
    add: [t("Add and update"), t("Nothing is deleted.")],
    merge: [t("Replace the imported collections"), t("Deletes the fields that aren't in the import but keeps the rest of the collections.")],
    replace: [t("Replace everything"), t("Also deletes the collections that aren't in the import with all their records.")],
  }

  return (
    <SingleColumnPage
      narrow
      title={t("Import collections")}
      icon={Download}
      actions={
        <Button isLoading={isPending} disabled={!hasChanges} onClick={onImport}>
          {t("Review and import")}
        </Button>
      }
    >
      <Section>
        <SectionHeader title={t("Schema")} description={t("Paste or load the JSON of the exported collections.")}>
          <input
            ref={file}
            hidden
            type="file"
            accept=".json"
            onChange={async (e) => {
              const content = await e.target.files?.[0]?.text()
              e.target.value = ""
              if (content !== undefined) {
                reset()
                setText(content)
              }
            }}
          />
          <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
            <Upload /> {t("Load file")}
          </Button>
        </SectionHeader>
        <SectionBody>
          <CodeEditor
            language="json"
            value={text}
            onChange={(value) => {
              reset()
              setText(value)
            }}
            minHeight="260px"
            maxHeight="420px"
            aria-label={t("Schema")}
          />
          {text && !parsed && <Callout variant="critical">{t("The JSON isn't a valid list of collections.")}</Callout>}
          {error && <Callout variant="critical">{errorText(error)}</Callout>}
          {hasOtherIds && (
            <Callout variant="warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {t("Some collections or fields have the same name as the current ones but another id, so they would be replaced and lose their data.")}
                <Button size="sm" variant="outline" onClick={() => setText(JSON.stringify(matched, null, 2))}>
                  {t("Keep the current ids")}
                </Button>
              </div>
            </Callout>
          )}
          <RadioGroup value={mode} onValueChange={(v) => setMode(v as Mode)} className="gap-3">
            {Object.entries(modes).map(([value, [title, description]]) => (
              <Label key={value} className="flex items-start gap-2 font-normal">
                <RadioGroupItem value={value} className="mt-0.5" />
                <span className="space-y-0.5">
                  <span className="block font-medium">{title}</span>
                  <span className="text-muted-foreground block text-xs">{description}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </SectionBody>
      </Section>
      {changes && (
        <Section>
          <SectionHeader title={t("Changes")} />
          {!hasChanges && <p className="text-muted-foreground px-4 pb-4">{t("The collections are already up to date.")}</p>}
          <ul className="divide-y border-t empty:hidden">
            {changes.deleted.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-4 py-2">
                <StatusBadge color="critical">{t("Deleted")}</StatusBadge> {c.name}
              </li>
            ))}
            {changes.updated.map(({ before, after }) => (
              <li key={after.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <StatusBadge color="info">{t("Updated")}</StatusBadge>
                {before.name !== after.name ? `${before.name} → ${after.name}` : after.name}
                <span className="text-muted-foreground text-xs">{describeChanges(t, before, after).join(", ")}</span>
              </li>
            ))}
            {changes.added.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-4 py-2">
                <StatusBadge color="success">{t("Added")}</StatusBadge> {c.name}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </SingleColumnPage>
  )
}
