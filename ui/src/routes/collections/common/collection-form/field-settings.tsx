import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { CheckboxField, ChipsField, Form, NumberField, SelectField, TextField } from "@/components/common/form"
import { DateTimeInput } from "@/components/inputs/date-time-input"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import type { Collection, CollectionField, FieldType } from "@/lib/js-sdk"

const mimePresets: Record<string, string[]> = {
  Images: ["image/jpeg", "image/png", "image/svg+xml", "image/gif", "image/webp"],
  Documents: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  Videos: ["video/mp4", "video/x-ms-wmv", "video/quicktime", "video/3gpp"],
  Archives: ["application/zip", "application/x-7z-compressed", "application/x-rar-compressed"],
}

/** Options of a single collection field. */
export const FieldSettings = ({ index, type, original }: { index: number; type: FieldType; original?: CollectionField }) => {
  const { t } = useTranslation()
  const { control, setValue, getValues } = useFormContext<Collection>()
  const { collections } = useCollections()
  const name = `fields.${index}` as const
  const field = useWatch({ control, name }) as CollectionField | undefined

  const multipleMin = 2
  const max = field?.maxSelect ?? 1
  const selectMode = (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <span className="block font-medium">{t("Values")}</span>
        <div className="flex gap-1">
          {[false, true].map((multiple) => (
            <Button
              key={String(multiple)}
              type="button"
              variant={max > 1 === multiple ? "default" : "outline"}
              aria-pressed={max > 1 === multiple}
              onClick={() => setValue(`${name}.maxSelect`, multiple ? Math.max(max, type === "select" ? field?.values?.length || multipleMin : 99) : 1, { shouldDirty: true })}
            >
              {multiple ? t("Multiple") : t("Single")}
            </Button>
          ))}
        </div>
      </div>
      {max > 1 && <NumberField name={`${name}.maxSelect`} label={t("Max values")} min={multipleMin} step={1} />}
    </div>
  )

  const lengths = (
    <>
      <NumberField name={`${name}.min`} label={t("Min length")} min={0} step={1} hint={t("0 for no limit")} />
      <NumberField name={`${name}.max`} label={t("Max length")} min={0} step={1} hint={t("0 for the default limit")} />
    </>
  )

  const domains = (
    <div className="grid gap-4 sm:grid-cols-2">
      <ChipsField name={`${name}.onlyDomains`} label={t("Only domains")} placeholder="example.com" disabled={!!field?.exceptDomains?.length} />
      <ChipsField name={`${name}.exceptDomains`} label={t("Except domains")} placeholder="example.com" disabled={!!field?.onlyDomains?.length} />
    </div>
  )

  const maxSize = <NumberField name={`${name}.maxSize`} label={t("Max size")} suffix="bytes" min={0} step={1} hint={t("0 for the default limit (~5MB)")} />

  const settings: Partial<Record<FieldType, React.ReactNode>> = {
    text: (
      <div className="grid gap-4 sm:grid-cols-2">
        {lengths}
        <TextField name={`${name}.pattern`} label={t("Validation pattern")} placeholder="^[a-z0-9]+$" className="font-mono" />
        <TextField name={`${name}.autogeneratePattern`} label={t("Autogenerate pattern")} placeholder="[a-z0-9]{30}" />
      </div>
    ),
    password: (
      <div className="grid gap-4 sm:grid-cols-2">
        {lengths}
        <NumberField name={`${name}.cost`} label={t("Bcrypt cost")} min={6} max={31} step={1} />
        <TextField name={`${name}.pattern`} label={t("Validation pattern")} />
      </div>
    ),
    number: (
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField name={`${name}.min`} label={t("Min value")} nullable placeholder={t("No limit")} />
        <NumberField name={`${name}.max`} label={t("Max value")} nullable placeholder={t("No limit")} />
      </div>
    ),
    date: (
      <div className="grid gap-4 sm:grid-cols-2">
        {(["min", "max"] as const).map((key) => (
          <Form.Field
            key={key}
            control={control}
            name={`${name}.${key}`}
            render={({ field: { ref: _, ...input } }) => (
              <Form.Item>
                <Form.Label>{key === "min" ? t("Min date") : t("Max date")}</Form.Label>
                <Form.Control>
                  <DateTimeInput {...input} value={input.value ?? ""} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
        ))}
      </div>
    ),
    email: domains,
    url: domains,
    editor: maxSize,
    json: maxSize,
    select: (
      <>
        <ChipsField name={`${name}.values`} label={t("Choices")} placeholder={t("Add choices separated with a comma")} />
        {selectMode}
      </>
    ),
    file: (
      <>
        {selectMode}
        <ChipsField name={`${name}.mimeTypes`} label={t("Allowed mime types")} placeholder={t("Any type")} />
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(mimePresets).map(([label, types]) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              size="xs"
              onClick={() =>
                setValue(`${name}.mimeTypes`, [...new Set([...(getValues(`${name}.mimeTypes`) ?? []), ...types])], { shouldDirty: true })
              }
            >
              + {t(label)}
            </Button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ChipsField name={`${name}.thumbs`} label={t("Thumb sizes")} placeholder="100x100, 0x200f" hint={t("Formats: WxH, WxHt, WxHb, WxHf, 0xH, Wx0")} />
          {maxSize}
        </div>
      </>
    ),
    relation: (
      <>
        <SelectField
          name={`${name}.collectionId`}
          label={t("Related collection")}
          disabled={!!original}
          options={(collections ?? []).filter((c) => c.type !== "view").map((c) => ({ value: c.id, label: c.name }))}
        />
        {selectMode}
        {max > 1 && <NumberField name={`${name}.minSelect`} label={t("Min values")} min={0} step={1} />}
      </>
    ),
  }

  if (type === "autodate") {
    const value = field?.onCreate && field?.onUpdate ? "both" : field?.onUpdate ? "update" : "create"
    settings.autodate = (
      <div className="space-y-1.5">
        <span className="block font-medium">{t("Set on")}</span>
        <div className="flex gap-1">
          {Object.entries({ create: t("Create"), update: t("Update"), both: t("Create and update") }).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={value === key ? "default" : "outline"}
              aria-pressed={value === key}
              disabled={field?.system}
              onClick={() => {
                setValue(`${name}.onCreate`, key !== "update", { shouldDirty: true })
                setValue(`${name}.onUpdate`, key !== "create", { shouldDirty: true })
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {settings[type]}
      {type !== "autodate" && <TextField name={`${name}.help`} label={t("Help text")} optional />}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {type !== "autodate" && <CheckboxField name={`${name}.required`} label={type === "bool" ? t("Must be true") : t("Required")} disabled={field?.primaryKey} />}
        {type === "number" && <CheckboxField name={`${name}.onlyInt`} label={t("No decimals")} />}
        {type === "editor" && <CheckboxField name={`${name}.convertURLs`} label={t("Strip URLs domain")} />}
        {type === "file" && <CheckboxField name={`${name}.protected`} label={t("Protected (requires a file token)")} />}
        {type === "relation" && <CheckboxField name={`${name}.cascadeDelete`} label={t("Delete the record with its relation")} />}
        <CheckboxField name={`${name}.presentable`} label={t("Presentable")} />
        <CheckboxField name={`${name}.hidden`} label={t("Hidden in the API")} disabled={type === "password"} />
      </div>
    </div>
  )
}
