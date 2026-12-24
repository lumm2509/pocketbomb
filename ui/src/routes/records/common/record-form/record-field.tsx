import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import { Form } from "@/components/common/form"
import { Combobox } from "@/components/inputs/combobox"
import { DateTimeInput } from "@/components/inputs/date-time-input"
import { GeoPointInput } from "@/components/inputs/geo-point-input"
import { RichEditor } from "@/components/inputs/rich-editor"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { fieldTypes, isMultiple } from "@/lib/collections"
import type { Collection, CollectionField, RecordModel } from "@/lib/js-sdk"

import { FileInput } from "./file-input"
import { RelationInput } from "./relation-input"

/** Input of a record field. */
export const RecordField = ({ field, record }: { field: CollectionField; collection: Collection; record?: RecordModel }) => {
  const { t } = useTranslation()
  const { control } = useFormContext()
  const { icon: Icon } = fieldTypes[field.type] ?? fieldTypes.text

  const render = ({ ref, ...input }: any) => {
    switch (field.type) {
      case "text":
        return field.primaryKey ? (
          <Input {...input} ref={ref} disabled={!!record} placeholder={t("Leave empty to generate it automatically")} className="font-mono" />
        ) : (
          <Textarea {...input} ref={ref} rows={1} className="min-h-8 py-1.5" />
        )
      case "number":
        return (
          <Input
            {...input}
            ref={ref}
            type="number"
            step={field.onlyInt ? 1 : "any"}
            min={field.min ?? undefined}
            max={field.max ?? undefined}
            value={input.value ?? ""}
            onChange={(e) => input.onChange(e.target.value === "" ? null : Number(e.target.value))}
          />
        )
      case "email":
      case "url":
        return <Input {...input} ref={ref} type={field.type} />
      case "date":
        return <DateTimeInput {...input} />
      case "editor":
        return <RichEditor {...input} />
      case "json":
        return <CodeEditor {...input} language="json" />
      case "geoPoint":
        return <GeoPointInput {...input} />
      case "select": {
        const options = (field.values ?? []).map((v: string) => ({ value: v, label: v }))
        return isMultiple(field) ? <Combobox multiple {...input} options={options} /> : <Combobox {...input} options={options} />
      }
      case "file":
        return <FileInput {...input} field={field} record={record} />
      case "relation":
        return <RelationInput {...input} field={field} />
      default:
        return <Input {...input} ref={ref} />
    }
  }

  return (
    <Form.Field
      control={control}
      name={field.name}
      render={({ field: input }) =>
        field.type === "bool" ? (
          <Form.Item>
            <div className="flex items-center gap-2.5">
              <Form.Control>
                <Switch checked={!!input.value} onCheckedChange={input.onChange} />
              </Form.Control>
              <Form.Label>{field.name}</Form.Label>
            </div>
            {field.help && <Form.Hint>{field.help}</Form.Hint>}
            <Form.ErrorMessage />
          </Form.Item>
        ) : (
          <Form.Item>
            <Form.Label className="flex items-center gap-1.5">
              <Icon className="text-muted-foreground size-3.5" />
              {field.name}
              {field.required && !field.primaryKey && <span className="text-destructive">*</span>}
            </Form.Label>
            <Form.Control>{render(input)}</Form.Control>
            {field.help && <Form.Hint>{field.help}</Form.Hint>}
            <Form.ErrorMessage />
          </Form.Item>
        )
      }
    />
  )
}
