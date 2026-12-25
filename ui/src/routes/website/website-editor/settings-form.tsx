import { AlignCenter, AlignLeft, AlignRight, Database, ImageIcon, Search, Video, X } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { RichEditor } from "@/components/inputs/rich-editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useCollections } from "@/hooks/api/collections"
import type { WebsiteSetting } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { MediaDialog } from "./media-dialog"
import { PageList } from "./page-picker"

type Props = {
  settings: WebsiteSetting[]
  values: Record<string, unknown>
  onChange: (id: string, value: unknown) => void
  disabled?: boolean
  /** Collection whose fields could be used as {field}. */
  collection?: string
  /** Shows the groups collapsed. */
  collapsible?: boolean
}

type FieldProps = { setting: WebsiteSetting; value: any; onChange: (value: unknown) => void; disabled?: boolean; collection?: string }
type ControlProps = FieldProps & { id: string }

/** Form generated from the settings of a {% schema %}. */
export const SettingsForm = ({ settings, values, onChange, disabled, collection, collapsible }: Props) => {
  const { t } = useTranslation()
  const valueOf = (setting?: WebsiteSetting) => setting && (values[setting.id] ?? setting.default)
  const isVisible = (setting: WebsiteSetting) =>
    Object.entries(setting.visible_if ?? {}).every(([id, expected]) => valueOf(settings.find((s) => s.id === id)) === expected)

  const groups: { title?: string; fields: WebsiteSetting[] }[] = [{ fields: [] }]
  for (const setting of settings) {
    if (setting.type === "header") {
      groups.push({ title: setting.label, fields: [] })
    } else if (isVisible(setting)) {
      groups[groups.length - 1].fields.push(setting)
    }
  }

  return groups
    .filter((group) => group.fields.length)
    .map((group, i) => {
      const fields = (
        <div className="flex flex-col gap-3.5">
          {group.fields.map((setting) => (
            <Field key={setting.id} setting={setting} value={valueOf(setting)} onChange={(value) => onChange(setting.id, value)} disabled={disabled} collection={collection} />
          ))}
        </div>
      )
      if (collapsible && group.title) {
        return (
          <details key={i} className="border-b py-3" open={i === 0}>
            <summary className="cursor-pointer text-[13px] font-semibold">{t(group.title)}</summary>
            <div className="pt-3.5">{fields}</div>
          </details>
        )
      }
      return (
        <div key={i} className="border-b py-4 first:pt-0 last:border-0">
          {group.title && <h3 className="mb-3.5 text-[13px] font-semibold">{t(group.title)}</h3>}
          {fields}
        </div>
      )
    })
}

const isWide = (setting: WebsiteSetting) => ["text", "textarea", "richtext", "url", "records", "collection", "public_key"].includes(setting.type)

const Field = (props: FieldProps) => {
  const { t } = useTranslation()
  const id = useId()
  const { setting, value, onChange, disabled, collection } = props
  const canUseFields = !!collection && !disabled && ["text", "textarea", "richtext", "url", "image", "video"].includes(setting.type)

  const label = (
    <span className="flex min-w-0 items-center justify-between gap-1">
      <Label htmlFor={id} className="font-normal">
        {t(setting.label || setting.id)}
      </Label>
      {canUseFields && (
        <FieldPicker
          collection={collection}
          setting={setting}
          onSelect={(field) => {
            const text = typeof value === "string" ? value : ""
            onChange(
              setting.type === "richtext" ? `${text}<p>${field}</p>` : setting.type === "text" || setting.type === "textarea" ? (text ? `${text} ${field}` : field) : field
            )
          }}
        />
      )}
    </span>
  )

  return (
    <div>
      {isWide(setting) ? (
        <div className="flex flex-col gap-1.5">
          {label}
          <Control {...props} id={id} />
        </div>
      ) : (
        <div className="grid min-h-8 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
          {label}
          <div className="flex min-w-0 justify-end">
            <Control {...props} id={id} />
          </div>
        </div>
      )}
      {setting.info && <p className="text-muted-foreground mt-1 text-xs">{t(setting.info)}</p>}
    </div>
  )
}

const Control = ({ id, setting, value, onChange, disabled }: ControlProps) => {
  const { t } = useTranslation()
  const text = typeof value === "string" ? value : ""

  switch (setting.type) {
    case "checkbox":
      return <Switch id={id} checked={!!value} onCheckedChange={onChange} disabled={disabled} />
    case "textarea":
      return <Textarea id={id} value={text} onChange={(e) => onChange(e.target.value)} disabled={disabled} rows={2} className="field-sizing-content min-h-9" />
    case "richtext":
      return disabled ? <Textarea id={id} value={text} disabled /> : <RichEditor id={id} value={text} onChange={onChange} />
    case "url":
      return <LinkInput id={id} value={text} onChange={onChange} disabled={disabled} />
    case "image":
    case "video":
      return <MediaInput id={id} kind={setting.type} value={text} onChange={onChange} disabled={disabled} />
    case "color":
      return <ColorInput id={id} label={setting.label} value={text} onChange={onChange} disabled={disabled} isOptional={!setting.default} />
    case "alignment":
      return (
        <Segmented
          id={id}
          label={t(setting.label)}
          value={text}
          onChange={onChange}
          disabled={disabled}
          options={[
            { value: "left", label: t("Left"), icon: <AlignLeft /> },
            { value: "center", label: t("Center"), icon: <AlignCenter /> },
            { value: "right", label: t("Right"), icon: <AlignRight /> },
          ]}
        />
      )
    case "number":
    case "range":
      return <RangeInput id={id} setting={setting} value={value} onChange={onChange} disabled={disabled} />
    case "select": {
      const options = (setting.options ?? []).map((o) => ({ ...o, label: t(o.label) }))
      if (options.length <= 4 && options.reduce((total, o) => total + o.label.length + 2, 0) <= 24) {
        return <Segmented id={id} label={t(setting.label)} value={text} onChange={onChange} disabled={disabled} options={options} />
      }
      return (
        <Select value={text} onValueChange={onChange} disabled={disabled}>
          <SelectTrigger id={id} className="w-full min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
    case "collection":
      return <CollectionSelect id={id} value={text} onChange={onChange} disabled={disabled} withCreate />
    case "records":
      return <RecordsControl id={id} value={value} onChange={onChange} disabled={disabled} />
    default:
      return <Input id={id} value={text} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={setting.placeholder} />
  }
}

type SegmentedProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  options: { value: string; label: string; icon?: ReactNode }[]
}

const Segmented = ({ id, label, value, onChange, disabled, options }: SegmentedProps) => (
  <div id={id} role="radiogroup" aria-label={label} className="bg-foreground/8 flex w-full rounded-lg p-0.5">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={o.value === value}
        aria-label={o.label}
        title={o.icon ? o.label : undefined}
        disabled={disabled}
        onClick={() => onChange(o.value)}
        className={cn(
          "focus-visible:ring-ring flex h-7 min-w-0 flex-1 items-center justify-center rounded-md px-1 text-xs outline-none focus-visible:ring-2 disabled:opacity-50 [&_svg]:size-4",
          o.value === value ? "bg-card shadow-sm" : "hover:bg-foreground/5"
        )}
      >
        {o.icon ?? <span className="truncate">{o.label}</span>}
      </button>
    ))}
  </div>
)

const RangeInput = ({ id, setting, value, onChange, disabled }: ControlProps) => {
  const { t } = useTranslation()
  const { min = 0, max = 100, step = 1 } = setting
  const number = typeof value === "number" ? value : min
  // the typed text could be temporarily out of the allowed range
  const [draft, setDraft] = useState<string | null>(null)

  const commit = () => {
    const parsed = Number(draft)
    if (draft !== null && draft !== "" && !Number.isNaN(parsed)) {
      onChange(setting.type === "range" ? Math.min(max, Math.max(min, parsed)) : Math.min(setting.max ?? Infinity, Math.max(setting.min ?? -Infinity, parsed)))
    }
    setDraft(null)
  }

  return (
    <div className="flex w-full items-center gap-2">
      {setting.type === "range" && (
        <input
          type="range"
          aria-label={t(setting.label)}
          min={min}
          max={max}
          step={step}
          value={number}
          onChange={(e) => onChange(e.target.valueAsNumber)}
          disabled={disabled}
          className="accent-foreground h-4 min-w-0 flex-1"
        />
      )}
      <label className="border-input bg-card focus-within:border-ring flex h-8 w-[4.5rem] shrink-0 items-center rounded-lg border px-2 text-xs">
        <input
          id={id}
          inputMode="decimal"
          value={draft ?? String(number)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          disabled={disabled}
          className="w-full min-w-0 bg-transparent tabular-nums outline-none"
        />
        <span className="text-muted-foreground">{setting.unit}</span>
      </label>
    </div>
  )
}

type TextControlProps = { id: string; value: string; onChange: (value: string) => void; disabled?: boolean }

const ColorInput = ({ id, label, value, onChange, disabled, isOptional }: TextControlProps & { label: string; isOptional: boolean }) => {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <div className="border-input bg-card flex h-8 w-full items-center gap-2 rounded-lg border pr-1 pl-1.5">
      <span className="relative size-5 shrink-0 overflow-hidden rounded border" style={{ background: value || "linear-gradient(135deg,#fff 46%,#d00 47%,#d00 53%,#fff 54%)" }}>
        <input
          type="color"
          aria-label={t(label)}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
      <input
        id={id}
        value={draft ?? value}
        placeholder={t("Default")}
        onChange={(e) => {
          // a partially typed color isn't valid
          setDraft(e.target.value)
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(e.target.value)) {
            onChange(e.target.value)
          }
        }}
        onBlur={() => setDraft(null)}
        disabled={disabled}
        className="min-w-0 flex-1 bg-transparent text-xs outline-none"
      />
      {isOptional && value && !disabled && (
        <button type="button" aria-label={t("Clear")} className="rounded p-1" onClick={() => onChange("")}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}

const MediaInput = ({ id, kind, value, onChange, disabled }: TextControlProps & { kind: "image" | "video" }) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const isField = /^\{.+\}$/.test(value)
  const Icon = isField ? Database : kind === "image" ? ImageIcon : Video

  return (
    <>
      <div className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed p-2">
        {value &&
          (isField || kind === "video" ? (
            <span className="text-muted-foreground flex max-w-full items-center gap-1.5 text-xs">
              <Icon className="size-3.5 shrink-0" /> <span className="truncate">{value.split("/").pop()}</span>
            </span>
          ) : (
            <img src={value} alt="" className="max-h-24 max-w-full rounded object-contain" />
          ))}
        <div className="flex gap-1">
          <Button id={id} variant="secondary" size="sm" disabled={disabled} onClick={() => setIsOpen(true)}>
            {value ? t("Change") : t("Choose")}
          </Button>
          {value && (
            <Button variant="ghost" size="icon-sm" disabled={disabled} aria-label={t("Remove")} title={t("Remove")} onClick={() => onChange("")}>
              <X />
            </Button>
          )}
        </div>
      </div>
      {isOpen && (
        <MediaDialog
          kind={kind}
          value={value}
          onClose={() => setIsOpen(false)}
          onSelect={(url) => {
            onChange(url)
            setIsOpen(false)
          }}
        />
      )}
    </>
  )
}

const LinkInput = ({ id, value, onChange, disabled }: TextControlProps) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)

  return (
    <div className="flex gap-1">
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={t("Paste a link or search")} />
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="icon" disabled={disabled} aria-label={t("Search pages")} title={t("Search pages")}>
            <Search />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0">
          <PageList
            hideNotFound
            onSelect={({ path }) => {
              onChange(path)
              setIsOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** Connects a setting with a field of the current record. */
const FieldPicker = ({ collection, setting, onSelect }: { collection: string; setting: WebsiteSetting; onSelect: (placeholder: string) => void }) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const { collections } = useCollections()
  const isMedia = setting.type === "image" || setting.type === "video"
  const fields = (collections?.find((c) => c.name === collection || c.id === collection)?.fields ?? []).filter(
    (f: any) => !f.hidden && f.type !== "password" && (!isMedia || ["file", "url", "text"].includes(f.type)) && (isMedia || f.type !== "file")
  )

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={t("Connect a record field")} title={t("Connect a record field")}>
          <Database />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-72 w-60 overflow-y-auto p-1.5">
        <p className="text-muted-foreground px-2 py-1 text-xs">{collection}</p>
        {[...(setting.type === "url" ? [{ name: "record_url", type: t("Page of the record") }] : []), ...fields].map((f: any) => (
          <button
            key={f.name}
            type="button"
            className="hover:bg-foreground/5 flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[13px]"
            onClick={() => {
              onSelect(`{${f.name}}`)
              setIsOpen(false)
            }}
          >
            <span className="truncate">{f.name}</span>
            <span className="text-muted-foreground shrink-0 text-xs">{f.type}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

type RecordsQuery = { collection?: string; filter?: string; sort?: string; expand?: string; limit?: number }

const RecordsControl = ({ id, value, onChange, disabled }: { id: string; value: any; onChange: (value: unknown) => void; disabled?: boolean }) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const query: RecordsQuery = { collection: "", ...value }
  const set = (change: RecordsQuery) => onChange({ ...query, ...change })

  const fields: string[] = (collections?.find((c) => c.name === query.collection)?.fields ?? [])
    .filter((f: any) => !f.hidden && ["text", "number", "date", "autodate", "bool", "email"].includes(f.type) && f.name !== "id")
    .map((f: any) => f.name)
  const field = (query.sort ?? "").replace(/^-/, "")
  const isDesc = !!query.sort?.startsWith("-")

  return (
    <div className="flex flex-col gap-2">
      <CollectionSelect id={id} value={query.collection ?? ""} onChange={(collection) => onChange({ collection, limit: query.limit })} disabled={disabled} />
      {query.collection && (
        <>
          <div className="flex gap-1">
            <Select value={field || "@none"} onValueChange={(name) => set({ sort: name === "@none" ? undefined : (isDesc ? "-" : "") + name })} disabled={disabled}>
              <SelectTrigger className="min-w-0 flex-1" aria-label={t("Sort by")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="@none">{t("Default order")}</SelectItem>
                {[...new Set([...fields, ...(field ? [field] : []), "@random"])].map((name) => (
                  <SelectItem key={name} value={name}>
                    {name === "@random" ? t("Random") : name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" disabled={disabled || !field || field === "@random"} onClick={() => set({ sort: (isDesc ? "" : "-") + field })}>
              {isDesc ? t("Descending") : t("Ascending")}
            </Button>
          </div>
          <Input aria-label={t("Filter")} placeholder={t("Filter, e.g. price > 10")} value={query.filter ?? ""} onChange={(e) => set({ filter: e.target.value || undefined })} disabled={disabled} />
          <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-[13px]">
            {t("Max records")}
            <RangeInput id={id + "-limit"} setting={{ type: "range", id: "limit", label: "Max records", min: 1, max: 48 }} value={query.limit || 12} onChange={(limit) => set({ limit: limit as number })} disabled={disabled} />
          </div>
        </>
      )}
    </div>
  )
}

type CollectionSelectProps = { id?: string; value: string; onChange: (value: string) => void; disabled?: boolean; withCreate?: boolean }

/** Collections that could be used without authentication, aka. in a public page. */
export const CollectionSelect = ({ id, value, onChange, disabled, withCreate }: CollectionSelectProps) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const options =
    collections?.filter((c) => !c.system && ((withCreate ? c.createRule !== null && c.type !== "view" : c.listRule !== null && c.viewRule !== null) || c.name === value)) ?? []

  return (
    <>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full" aria-label={t("Collection")}>
          <SelectValue placeholder={options.length ? t("Select a collection") : t("There are no public collections")} />
        </SelectTrigger>
        <SelectContent>
          {options.map((c) => (
            <SelectItem key={c.id} value={c.name}>
              {c.name}
            </SelectItem>
          ))}
          {value && !options.some((c) => c.name === value) && <SelectItem value={value}>{value}</SelectItem>}
        </SelectContent>
      </Select>
      {collections && !options.length && !withCreate && (
        <p className="text-muted-foreground text-xs">{t("Allow the guests in the List and View API rules of a collection to use it here.")}</p>
      )}
    </>
  )
}
