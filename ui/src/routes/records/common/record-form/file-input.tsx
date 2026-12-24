import { ArrowUp, Upload, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import type { CollectionField, RecordModel } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { FileThumb } from "../file-thumb"

type FileInputProps = {
  value: (string | File)[]
  onChange: (value: (string | File)[]) => void
  field: CollectionField
  record?: RecordModel
  id?: string
  "aria-invalid"?: boolean
}

const NewFileThumb = ({ file }: { file: File }) => {
  const url = useMemo(() => (file.type.startsWith("image/") ? URL.createObjectURL(file) : ""), [file])
  useEffect(() => () => URL.revokeObjectURL(url), [url])

  return url ? <img src={url} alt="" className="size-9 rounded-md border object-cover" /> : <div className="bg-muted size-9 rounded-md border" />
}

/** Stored and new files of a record (the removed ones are deleted after saving). */
export const FileInput = ({ value, onChange, field, record, id, ...props }: FileInputProps) => {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [isOver, setIsOver] = useState(false)
  const max = field.maxSelect || 1
  const isFull = value.length >= max

  const add = (files: FileList | null) => {
    if (files?.length) {
      onChange(max === 1 ? [files[0]] : [...value, ...files].slice(0, max))
    }
  }

  return (
    <div
      className={cn("rounded-lg border", isOver && "border-ring ring-ring/50 ring-[3px]", props["aria-invalid"] && "border-destructive")}
      onDragOver={(e) => {
        e.preventDefault()
        setIsOver(true)
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setIsOver(false)
        add(e.dataTransfer.files)
      }}
    >
      {value.map((item, i) => (
        <div key={typeof item === "string" ? item : `${item.name}-${i}`} className="flex items-center gap-3 border-b p-2">
          {typeof item === "string" ? (
            record && <FileThumb record={record} filename={item} isProtected={field.protected} className="size-9" />
          ) : (
            <NewFileThumb file={item} />
          )}
          <span className={cn("min-w-0 flex-1 truncate", typeof item !== "string" && "text-success")}>
            {typeof item === "string" ? item : `${item.name} (${t("new")})`}
          </span>
          {i > 0 && (typeof item === "string") === (typeof value[i - 1] === "string") && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("Move up")}
              onClick={() => onChange(value.map((v, j) => (j === i ? value[i - 1] : j === i - 1 ? item : v)))}
            >
              <ArrowUp />
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon-xs" aria-label={t("Remove file")} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
      <input
        ref={input}
        type="file"
        hidden
        multiple={max > 1}
        accept={field.mimeTypes?.join(",") || undefined}
        onChange={(e) => {
          add(e.target.files)
          e.target.value = ""
        }}
      />
      <Button
        id={id}
        type="button"
        variant="ghost"
        className="text-muted-foreground w-full"
        disabled={isFull && max > 1}
        onClick={() => input.current?.click()}
      >
        <Upload /> {isFull && max === 1 ? t("Replace file") : t("Upload or drop a file")}
      </Button>
    </div>
  )
}
