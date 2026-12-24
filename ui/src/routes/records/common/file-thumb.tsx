import { FileAudio, File as FileIcon, FileText, FileVideo } from "lucide-react"
import { useState } from "react"

import { useFileToken } from "@/hooks/api/records"
import { sdk } from "@/lib/client"
import type { RecordModel } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

const kinds = [
  { icon: null, pattern: /\.(jpe?g|png|gif|svg|webp|avif)$/i },
  { icon: FileVideo, pattern: /\.(mp4|webm|mov|mkv|avi|3gp)$/i },
  { icon: FileAudio, pattern: /\.(mp3|wav|ogg|m4a|flac)$/i },
  { icon: FileText, pattern: /\.(pdf|docx?|xlsx?|txt|csv|md)$/i },
]

type FileThumbProps = { record: RecordModel; filename: string; isProtected?: boolean; className?: string }

/** Thumb of a stored file that opens it in a new tab. */
export const FileThumb = ({ record, filename, isProtected, className }: FileThumbProps) => {
  const token = useFileToken(!!isProtected)
  const [hasError, setHasError] = useState(false)
  const kind = kinds.find((k) => k.pattern.test(filename))
  const Icon = kind?.icon ?? FileIcon
  const isImage = kind?.icon === null && !hasError && (!isProtected || !!token)

  return (
    <a
      href={sdk.admin.files.url(record, filename, { token })}
      target="_blank"
      rel="noopener noreferrer"
      title={filename}
      className={cn("bg-muted flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md border", className)}
    >
      {isImage ? (
        <img
          src={sdk.admin.files.url(record, filename, { thumb: "100x100", token })}
          alt={filename}
          loading="lazy"
          className="size-full object-cover"
          onError={() => setHasError(true)}
        />
      ) : (
        <Icon className="text-muted-foreground size-4" />
      )}
    </a>
  )
}
