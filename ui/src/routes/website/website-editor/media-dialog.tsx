import { Trash2, Upload } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { prompt } from "@/components/common/prompt"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useDeleteWebsiteMedia, useUploadWebsiteMedia, useWebsiteMedia } from "@/hooks/api/website"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteMedia } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

type Props = { kind: "image" | "video"; value: string; onClose: () => void; onSelect: (url: string) => void }

/** Library with the uploaded images and videos. */
export const MediaDialog = ({ kind, value, onClose, onSelect }: Props) => {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")
  const [url, setUrl] = useState("")
  const [isTarget, setIsTarget] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const media = useWebsiteMedia(search)
  const upload = useUploadWebsiteMedia()
  const remove = useDeleteWebsiteMedia()
  const items = media.data?.pages.flatMap((p) => p.items).filter((m) => m.type.startsWith(kind + "/")) ?? []

  const onUpload = async (files: File[]) => {
    let last: WebsiteMedia | undefined
    for (const file of files) {
      try {
        last = await upload.mutateAsync(file)
      } catch (err) {
        toast.error(`${file.name}: ${errorText(err)}`)
      }
    }
    if (files.length === 1 && last?.type.startsWith(kind + "/")) {
      onSelect(last.url)
    }
  }

  const onDelete = async (item: WebsiteMedia) => {
    const ok = await prompt({ title: t("Delete the file?"), description: t("The pages that use it will show a missing file."), confirmText: t("Delete"), destructive: true })
    if (ok) {
      remove.mutate(item.id, { onError: (err) => toast.error(errorText(err)) })
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[80vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{kind === "image" ? t("Select an image") : t("Select a video")}</DialogTitle>
          <DialogDescription>{t("Drop the files here or upload them from your device.")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search files")} aria-label={t("Search files")} />
          <input ref={input} type="file" accept={kind + "/*"} multiple hidden onChange={(e) => { void onUpload([...(e.target.files ?? [])]); e.target.value = "" }} />
          <Button isLoading={upload.isPending} onClick={() => input.current?.click()}>
            <Upload /> {t("Upload")}
          </Button>
        </div>
        <div
          onDragOver={(e) => { e.preventDefault(); setIsTarget(true) }}
          onDragLeave={() => setIsTarget(false)}
          onDrop={(e) => { e.preventDefault(); setIsTarget(false); void onUpload([...e.dataTransfer.files]) }}
          className={cn("min-h-0 flex-1 overflow-y-auto rounded-lg border border-dashed p-3", isTarget && "border-ring bg-foreground/5")}
        >
          {media.isPending ? (
            <Skeleton className="h-40" />
          ) : items.length ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
              {items.map((item) => (
                <li key={item.id} className="group relative">
                  <button type="button" onClick={() => onSelect(item.url)} aria-pressed={value === item.url} className="focus-visible:ring-ring w-full rounded-lg text-left outline-none focus-visible:ring-2">
                    <span className={cn("bg-muted flex aspect-square items-center justify-center overflow-hidden rounded-lg border", value === item.url && "ring-ring ring-2")}>
                      {kind === "image" ? (
                        <img src={item.url + "?thumb=300x300f"} alt="" loading="lazy" className="h-full w-full object-contain" />
                      ) : (
                        <video src={item.url} preload="metadata" muted className="h-full w-full object-contain" />
                      )}
                    </span>
                    <span className="mt-1 block truncate text-xs">{item.title}</span>
                  </button>
                  <Button
                    variant="outline"
                    size="icon-xs"
                    className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={t("Delete")}
                    onClick={() => void onDelete(item)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground py-16 text-center text-[13px]">{t("There are no files yet.")}</p>
          )}
          {media.hasNextPage && (
            <Button variant="outline" className="mx-auto mt-4 flex" isLoading={media.isFetchingNextPage} onClick={() => void media.fetchNextPage()}>
              {t("Load more")}
            </Button>
          )}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSelect(url) }}>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("Or paste a URL: https://…")} aria-label="URL" />
          <Button type="submit" variant="outline" disabled={!url}>
            {t("Use URL")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
