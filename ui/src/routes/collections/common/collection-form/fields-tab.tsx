import { ChevronDown, GripVertical, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "@/components/common/form"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { fieldTypes, renameIndexColumn, parseIndex } from "@/lib/collections"
import type { Collection, CollectionField, FieldType } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { FieldSettings } from "./field-settings"
import { IndexesSection } from "./indexes-section"

export const FieldsTab = ({ collection }: { collection?: Collection }) => {
  const { t } = useTranslation()
  const form = useFormContext<Collection>()
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: "fields", keyName: "_key" })
  const [expanded, setExpanded] = useState<string | null>(null)
  const [dragged, setDragged] = useState<number | null>(null)
  const [focusLast, setFocusLast] = useState(false)

  const add = (type: FieldType) => {
    const names = new Set(form.getValues("fields").map((f) => f.name))
    let name = "field"
    for (let i = 2; names.has(name); i++) {
      name = `field${i}`
    }
    setFocusLast(true)
    append({ id: "", name, type, system: false, hidden: false, presentable: false, required: false, ...fieldTypes[type].defaults } as CollectionField, {
      shouldFocus: false,
    })
  }

  const removeField = (index: number) => {
    const { name } = form.getValues(`fields.${index}`)
    remove(index)
    // drop the indexes of the deleted field
    form.setValue(
      "indexes",
      form.getValues("indexes").filter((idx) => !parseIndex(idx)?.columns.some((c) => c.name === name)),
      { shouldDirty: true }
    )
  }

  return (
    <>
      <Section>
        <SectionHeader title={t("Fields")} />
        <ul className="border-t">
          {fields.map((field, index) => (
            <li
              key={field._key}
              className={cn("border-b", dragged === index && "opacity-40")}
              onDragOver={(e) => {
                if (dragged !== null) {
                  e.preventDefault()
                  if (dragged !== index) {
                    move(dragged, index)
                    setDragged(index)
                  }
                }
              }}
            >
              <FieldRow
                index={index}
                type={field.type}
                autoFocus={focusLast && index === fields.length - 1}
                isExpanded={expanded === field._key}
                onToggle={() => setExpanded(expanded === field._key ? null : field._key)}
                onRemove={() => removeField(index)}
                onMove={(offset) => index + offset >= 0 && index + offset < fields.length && move(index, index + offset)}
                onDragStart={() => setDragged(index)}
                onDragEnd={() => setDragged(null)}
              />
              {expanded === field._key && (
                <div className="bg-muted border-t px-4 py-4">
                  <FieldSettings index={index} type={field.type} original={collection?.fields.find((f) => f.id === field.id)} />
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="p-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="w-full">
                <Plus /> {t("Add field")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="grid w-[420px] grid-cols-2" onCloseAutoFocus={(e) => e.preventDefault()}>
              {Object.entries(fieldTypes)
                .filter(([, info]) => !info.system)
                .map(([type, { icon: Icon, label }]) => (
                  <DropdownMenuItem key={type} onSelect={() => add(type as FieldType)}>
                    <Icon /> {t(label)}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Section>
      <IndexesSection />
    </>
  )
}

type FieldRowProps = {
  index: number
  type: FieldType
  autoFocus: boolean
  isExpanded: boolean
  onToggle: () => void
  onRemove: () => void
  onMove: (offset: number) => void
  onDragStart: () => void
  onDragEnd: () => void
}

const FieldRow = ({ index, type, autoFocus, isExpanded, onToggle, onRemove, onMove, onDragStart, onDragEnd }: FieldRowProps) => {
  const { t } = useTranslation()
  const form = useFormContext<Collection>()
  const field = useWatch({ control: form.control, name: `fields.${index}` }) as CollectionField | undefined
  const [focusedName, setFocusedName] = useState("")
  const { icon: Icon, label } = fieldTypes[type] ?? fieldTypes.text
  const hasErrors = !!form.formState.errors.fields?.[index]

  return (
    <div className={cn("flex items-center gap-2 py-2 pr-3 pl-2", hasErrors && "bg-critical-surface")}>
      <button
        type="button"
        draggable
        className="text-muted-foreground cursor-grab p-1"
        aria-label={t("Reorder (use the arrow keys)")}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault()
            onMove(e.key === "ArrowUp" ? -1 : 1)
          }
        }}
      >
        <GripVertical className="size-4" />
      </button>
      <span title={t(label)}>
        <Icon className="text-muted-foreground size-4" />
      </span>
      <Form.Field
        control={form.control}
        name={`fields.${index}.name`}
        render={({ field: { onBlur, ...input } }) => (
          <Form.Item className="flex-1">
            <Form.Control>
              <Input
                {...input}
                value={input.value ?? ""}
                aria-label={t("Field name")}
                className="h-7 border-transparent bg-transparent px-1.5 font-medium dark:bg-transparent"
                autoFocus={autoFocus}
                disabled={field?.system}
                onFocus={(e) => {
                  setFocusedName(input.value)
                  if (autoFocus) {
                    e.target.select()
                  }
                }}
                onBlur={() => {
                  onBlur()
                  // keep the indexes in sync with the new name
                  if (focusedName && input.value && focusedName !== input.value) {
                    const indexes = form.getValues("indexes") ?? []
                    form.setValue("indexes", indexes.map((idx) => renameIndexColumn(idx, focusedName, input.value)), { shouldDirty: true })
                  }
                }}
              />
            </Form.Control>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      {field?.required && <StatusBadge>{t("Required")}</StatusBadge>}
      {field?.hidden && <StatusBadge color="warning">{t("Hidden")}</StatusBadge>}
      <span className="text-muted-foreground w-24 truncate text-xs max-sm:hidden">{t(label)}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-expanded={isExpanded} aria-label={t("Field options")} onClick={onToggle}>
        <ChevronDown className={cn("transition-transform", isExpanded && "rotate-180")} />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Delete field")} disabled={field?.system} onClick={onRemove}>
        <Trash2 />
      </Button>
    </div>
  )
}
