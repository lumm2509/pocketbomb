import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteChanges, WebsiteInfo } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

const SOURCE = "pb-website"
const DELAY = 250

export type PreviewTarget = { section: string; block: string }
export type PreviewAction = "up" | "down" | "duplicate" | "hide" | "delete" | "add-before" | "add-after"

type Props = {
  info: WebsiteInfo
  template: string
  recordId: string
  userId: string
  changes: WebsiteChanges
  isMobile: boolean
  /** Whether a click selects the element instead of following the link. */
  inspect: boolean
  readOnly: boolean
  selected: PreviewTarget
  hovered: PreviewTarget
  onSelect: (target: PreviewTarget) => void
  onAction: (action: PreviewAction, target: PreviewTarget) => void
  onNavigate: (path: string) => void
  onKey: (key: string, shift: boolean) => void
}

/**
 * Sandboxed preview of the unsaved page.
 *
 * The next version is loaded in a hidden iframe that replaces the current
 * one when it is ready, in order to not lose the scroll or show a blank page.
 */
export const Preview = (props: Props) => {
  const { info, template, recordId, userId, changes, isMobile, inspect, readOnly, selected, hovered } = props
  const { t } = useTranslation()
  const [shown, setShown] = useState("")
  const [loading, setLoading] = useState("")
  const [error, setError] = useState("")
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const page = `${template}/${recordId}`
  const scroll = useRef({ page, y: 0 })
  const latest = useRef(props)
  latest.current = props

  // the sandboxed page has an opaque origin, hence the "*" target
  const post = (url: string, message: Record<string, unknown>) => frames.current.get(url)?.contentWindow?.postMessage({ source: SOURCE, ...message }, "*")

  const state = () => ({
    type: "state",
    inspect,
    tools: !readOnly,
    labels: Object.fromEntries((["sections", "blocks"] as const).flatMap((kind) => Object.entries(info[kind]).map(([type, schema]) => [`${kind}/${type}`, t(schema.name)]))),
    actions: {
      up: t("Move up"),
      down: t("Move down"),
      duplicate: t("Duplicate"),
      hide: t("Hide"),
      delete: t("Delete"),
      "add-before": t("Add section"),
      "add-after": t("Add section"),
    },
  })

  useEffect(() => {
    let isActive = true
    const timer = setTimeout(async () => {
      try {
        const { url } = await sdk.admin.website.preview(info.theme.id, template, changes, recordId, userId)
        if (isActive) {
          setLoading(url)
          setError("")
        }
      } catch (err) {
        if (isActive) {
          setError(errorText(err))
        }
      }
    }, DELAY)

    return () => {
      isActive = false
      clearTimeout(timer)
    }
  }, [template, recordId, userId, changes, info])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data
      if (!shown || e.source !== frames.current.get(shown)?.contentWindow || data?.source !== SOURCE) {
        return
      }
      const { onSelect, onAction, onNavigate, onKey } = latest.current
      const target = { section: String(data.section ?? ""), block: String(data.block ?? "") }
      if (data.type === "select") {
        onSelect(target)
      } else if (data.type === "action") {
        onAction(data.action, target)
      } else if (data.type === "navigate") {
        onNavigate(String(data.path))
      } else if (data.type === "key") {
        onKey(String(data.key), !!data.shift)
      } else if (data.type === "scroll") {
        scroll.current = { page, y: Number(data.y) || 0 }
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [shown, page])

  useEffect(() => {
    post(shown, { type: "highlight", ...selected, scroll: true })
  }, [selected.section, selected.block])

  useEffect(() => {
    post(shown, { type: "hover", ...hovered })
  }, [hovered.section, hovered.block])

  useEffect(() => {
    post(shown, state())
  }, [inspect, readOnly])

  const onLoad = () => {
    post(loading, state())
    if (scroll.current.page === page) {
      post(loading, { type: "scroll", y: scroll.current.y })
    }
    post(loading, { type: "highlight", ...selected })
    setShown(loading)
    setLoading("")
  }

  return (
    <div className="bg-foreground/8 relative flex min-w-0 flex-1 justify-center overflow-hidden rounded-xl">
      <div className={cn("relative h-full w-full bg-white transition-[max-width] duration-300", isMobile ? "max-w-[390px] shadow-lg" : "max-w-full")}>
        {[...new Set([shown, loading])].filter(Boolean).map((url) => (
          <iframe
            key={url}
            ref={(frame) => {
              if (frame) {
                frames.current.set(url, frame)
              } else {
                frames.current.delete(url)
              }
            }}
            title={t("Preview")}
            src={url}
            sandbox="allow-scripts"
            onLoad={url === loading ? onLoad : undefined}
            className={cn("absolute inset-0 h-full w-full border-0", url !== shown && "pointer-events-none opacity-0")}
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="bg-destructive absolute inset-x-4 bottom-4 max-h-40 overflow-auto rounded-lg p-3 text-xs break-words text-white shadow-lg">
          {error}
        </p>
      )}
    </div>
  )
}
