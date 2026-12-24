import { Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { buildIndex, parseIndex, randomId, updateIndex } from "@/lib/collections"
import type { Collection } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

export const IndexesSection = () => {
  const { t } = useTranslation()
  const { control, setValue, formState } = useFormContext<Collection>()
  const indexes = useWatch({ control, name: "indexes" }) ?? []
  const name = useWatch({ control, name: "name" })
  const [editing, setEditing] = useState<{ index: number; value: string } | null>(null)

  const update = (next: string[]) => setValue("indexes", next, { shouldDirty: true })

  return (
    <Section>
      <SectionHeader title={t("Unique constraints and indexes")} description={t("Speed up the most common filters and sorts.")}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setEditing({
              index: indexes.length,
              value: buildIndex({ unique: false, optional: false, schemaName: "", indexName: `idx_${randomId()}`, tableName: name, columns: [], where: "" }),
            })
          }
        >
          <Plus /> {t("New index")}
        </Button>
      </SectionHeader>
      {indexes.map((raw, i) => {
        const parsed = parseIndex(raw)
        const error = (formState.errors.indexes as any)?.[i]?.message
        return (
          <div key={raw} className="flex items-center gap-2 border-t px-4 py-2">
            {parsed?.unique && <StatusBadge color="info">{t("Unique")}</StatusBadge>}
            <div className="min-w-0 flex-1">
              <code className="block truncate text-xs">{parsed?.columns.map((c) => c.name).join(", ") || raw}</code>
              {error && <p className="text-destructive text-xs">{error}</p>}
            </div>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Edit index")} onClick={() => setEditing({ index: i, value: raw })}>
              <Pencil />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Delete index")} onClick={() => update(indexes.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        )
      })}
      {editing && (
        <IndexDialog
          value={editing.value}
          onClose={() => setEditing(null)}
          onSave={(value) => {
            const next = [...indexes]
            next[editing.index] = value
            update(next)
            setEditing(null)
          }}
        />
      )}
    </Section>
  )
}

const IndexDialog = ({ value: initial, onSave, onClose }: { value: string; onSave: (value: string) => void; onClose: () => void }) => {
  const { t } = useTranslation()
  const { getValues } = useFormContext<Collection>()
  const [value, setValue] = useState(initial)
  const parsed = parseIndex(value)
  const selected = parsed?.columns.map((c) => c.name) ?? []

  const toggle = (name: string) =>
    setValue(
      updateIndex(value, (index) => ({
        columns: selected.includes(name) ? index.columns.filter((c) => c.name !== name) : [...index.columns, { name }],
      }))
    )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Index")}</DialogTitle>
          <DialogDescription>{t("Select the fields or edit the SQL expression.")}</DialogDescription>
        </DialogHeader>
        <Label className="flex items-center gap-2">
          <Switch checked={!!parsed?.unique} disabled={!parsed} onCheckedChange={(unique) => setValue(updateIndex(value, () => ({ unique })))} />
          {t("Unique")}
        </Label>
        <CodeEditor language="sql" value={value} onChange={setValue} minHeight="96px" />
        <div className="flex flex-wrap gap-1.5">
          {getValues("fields")
            .filter((f) => f.name && f.name !== "id")
            .map((f) => (
              <Button
                key={f.name}
                type="button"
                variant="outline"
                size="xs"
                disabled={!parsed}
                aria-pressed={selected.includes(f.name)}
                className={cn(selected.includes(f.name) && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}
                onClick={() => toggle(f.name)}
              >
                {f.name}
              </Button>
            ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="button" disabled={!selected.length} onClick={() => onSave(value)}>
            {t("Apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
