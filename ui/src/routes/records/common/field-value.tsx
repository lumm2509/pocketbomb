import { Check, X } from "lucide-react"
import { Link } from "react-router-dom"

import { DateDisplay } from "@/components/common/date-display"
import { StatusBadge } from "@/components/common/status-badge"
import { useCollections } from "@/hooks/api/collections"
import { recordSummary } from "@/lib/collections"
import type { CollectionField, RecordModel } from "@/lib/js-sdk"

import { FileThumb } from "./file-thumb"

const Empty = () => <span className="text-muted-foreground">–</span>

const MAX_ITEMS = 3

/** Read-only value of a record field. */
export const FieldValue = ({ record, field, full }: { record: RecordModel; field: CollectionField; full?: boolean }) => {
  const { collections } = useCollections()
  const value = record[field.name]

  if (field.type === "bool") {
    return value ? <Check className="text-success size-4" aria-label="true" /> : <X className="text-muted-foreground size-4" aria-label="false" />
  }
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
    return <Empty />
  }

  const items: any[] = [value].flat()
  const visible = full ? items : items.slice(0, MAX_ITEMS)
  const rest = items.length > visible.length && <StatusBadge>+{items.length - visible.length}</StatusBadge>

  switch (field.type) {
    case "number":
      return <span className="tabular-nums">{value}</span>
    case "date":
    case "autodate":
      return <DateDisplay value={value} />
    case "url":
      return (
        <a href={/^https?:/i.test(value) ? value : undefined} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
          {value}
        </a>
      )
    case "select":
      return (
        <span className="flex flex-wrap gap-1">
          {visible.map((v) => (
            <StatusBadge key={v}>{v}</StatusBadge>
          ))}
          {rest}
        </span>
      )
    case "file":
      return (
        <span className="flex flex-wrap items-center gap-1">
          {visible.map((name) => (
            <FileThumb key={name} record={record} filename={name} isProtected={field.protected} />
          ))}
          {rest}
        </span>
      )
    case "relation": {
      const related = collections?.find((c) => c.id === field.collectionId)
      const expanded = [record.expand?.[field.name] ?? []].flat() as RecordModel[]
      return (
        <span className="flex flex-wrap gap-1">
          {visible.map((id) => {
            const target = expanded.find((r) => r.id === id)
            const label = target ? recordSummary(target, related, collections) : id
            return related ? (
              <Link
                key={id}
                to={`/collections/${related.name}/${id}/edit`}
                className="bg-secondary hover:bg-accent max-w-52 truncate rounded-md px-2 py-0.5 text-xs font-medium"
              >
                {label}
              </Link>
            ) : (
              <StatusBadge key={id}>{label}</StatusBadge>
            )
          })}
          {rest}
        </span>
      )
    }
    case "geoPoint":
      return (
        <span className="tabular-nums">
          {value.lat}, {value.lon}
        </span>
      )
    case "json":
      return <code className={full ? "text-xs break-all whitespace-pre-wrap" : "text-xs"}>{JSON.stringify(value, null, full ? 2 : undefined)}</code>
    case "editor": {
      const text = new DOMParser().parseFromString(String(value), "text/html").body.textContent ?? ""
      return <span>{full ? text : text.slice(0, 150)}</span>
    }
    default:
      return <span className={full ? "whitespace-pre-wrap" : undefined}>{String(value)}</span>
  }
}
