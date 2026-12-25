import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { sdk } from "@/lib/client"
import type { WebsiteChanges, WebsiteInfo, WebsiteNode, WebsitePreset } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { NodeIcon } from "./icons"
import { fromPreset } from "./tree"

export type PresetItem = { key: string; type: string; icon?: string; name: string; category: string; node: WebsiteNode }

const categories = ["Header", "Footer", "Banners", "Records", "Basic", "Images", "Text", "Content", "Layout"]

/** Choices of the sections or blocks grouped by category. */
export const usePresets = (info: WebsiteInfo, kind: "sections" | "blocks", allowed: string[], hasRecord: boolean, first?: string) => {
  const { t } = useTranslation()
  const isAllowed = (type: string) => allowed.includes("*") || allowed.includes(type)

  const items: PresetItem[] = Object.entries(info[kind]).flatMap(([type, schema]) =>
    isAllowed(type)
      ? (schema.presets ?? [])
          .map((preset: WebsitePreset, i) => ({
            key: `${type}-${i}`,
            type,
            icon: schema.icon,
            name: t(preset.name),
            category: preset.category || "Content",
            isHidden: !!preset.record && !hasRecord,
            node: fromPreset(info, kind, type, preset, t),
          }))
          .filter((item) => !item.isHidden)
      : []
  )
  const rank = (category: string) => (category === first ? -1 : categories.includes(category) ? categories.indexOf(category) : categories.length)

  return [...new Set(items.map((i) => i.category))]
    .sort((a, b) => rank(a) - rank(b))
    .map((category) => ({ category, items: items.filter((i) => i.category === category) }))
}

type Props = {
  info: WebsiteInfo
  changes: WebsiteChanges
  /** Whether the page has a record. */
  hasRecord: boolean
  /** Category of the current group of sections (if any). */
  group?: string
  onClose: () => void
  onSelect: (node: WebsiteNode) => void
}

export const SectionPicker = ({ info, changes, hasRecord, group, onClose, onSelect }: Props) => {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")
  const groups = usePresets(info, "sections", ["*"], hasRecord, group)
    .map((g) => ({ ...g, items: g.items.filter((i) => `${i.name} ${t(g.category)}`.toLowerCase().includes(search.toLowerCase())) }))
    .filter((g) => g.items.length)
  const all = groups.flatMap((g) => g.items)
  const [activeKey, setActiveKey] = useState("")
  const active = all.find((i) => i.key === activeKey) ?? all[0]

  const move = (step: number) => {
    const next = all[(all.indexOf(active) + step + all.length) % all.length]
    if (next) {
      setActiveKey(next.key)
      document.getElementById(`preset-${next.key}`)?.scrollIntoView({ block: "nearest" })
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(36rem,85vh)] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogTitle className="sr-only">{t("Add section")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Choose the section to add to the page.")}</DialogDescription>
        <div className="flex w-72 shrink-0 flex-col border-r">
          <div className="p-3">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault()
                  move(e.key === "ArrowDown" ? 1 : -1)
                } else if (e.key === "Enter" && active) {
                  e.preventDefault()
                  onSelect(active.node)
                }
              }}
              placeholder={t("Search sections")}
              aria-label={t("Search sections")}
              autoFocus
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {groups.map((g) => (
              <div key={g.category} className="mb-2">
                <h3 className="px-2 py-1.5 text-[13px] font-semibold">{t(g.category)}</h3>
                {g.items.map((item) => (
                  <button
                    key={item.key}
                    id={`preset-${item.key}`}
                    type="button"
                    onMouseEnter={() => setActiveKey(item.key)}
                    onFocus={() => setActiveKey(item.key)}
                    onClick={() => onSelect(item.node)}
                    className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] outline-none", item === active && "bg-foreground/8")}
                  >
                    <NodeIcon name={item.icon} className="size-4 shrink-0" />
                    {item.name}
                  </button>
                ))}
              </div>
            ))}
            {!groups.length && <p className="text-muted-foreground p-3 text-[13px]">{t("No results")}</p>}
          </div>
        </div>
        <div className="bg-muted flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          {active && (
            <>
              <Thumbnail key={active.key} theme={info.theme.id} node={active.node} changes={changes} title={active.name} />
              <p className="text-[13px] font-medium">{active.name}</p>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const WIDTH = 1200
const HEIGHT = 900
const SCALE = 0.44

// the previews expire on the server
const urls = new Map<string, { url: string; time: number }>()

/** Real preview of a section with the current theme settings. */
const Thumbnail = ({ theme, node, changes, title }: { theme: string; node: WebsiteNode; changes: WebsiteChanges; title: string }) => {
  const { t } = useTranslation()
  const [url, setUrl] = useState("")
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    let isActive = true
    // there is no record to fill the placeholders
    const samples: Record<string, string> = {
      name: t("Example product"),
      title: t("Example post"),
      price: "19.99",
      description: t("Share information about your brand, products or services."),
      content: t("Share information about your brand, products or services."),
    }
    const files: WebsiteChanges = {
      ...changes,
      "templates/pb-thumbnail.json": JSON.stringify({ sections: { preview: node }, order: ["preview"] }).replace(/\{(\w+)\}/g, (_, field: string) => samples[field] ?? ""),
      "groups/header.json": JSON.stringify({ sections: {}, order: [] }),
      "groups/footer.json": JSON.stringify({ sections: {}, order: [] }),
    }
    const key = theme + JSON.stringify(files)
    const cached = urls.get(key)
    if (cached && Date.now() - cached.time < 60_000) {
      setUrl(cached.url)
      return
    }
    const timer = setTimeout(() => {
      sdk.admin.website.preview(theme, "pb-thumbnail", files).then(
        (result) => {
          urls.set(key, { url: result.url, time: Date.now() })
          if (isActive) {
            setUrl(result.url)
          }
        },
        () => undefined // e.g. there is an error in another unsaved file, that is already reported
      )
    }, 120)
    return () => {
      isActive = false
      clearTimeout(timer)
    }
  }, [node.type])

  return (
    <div className="relative overflow-hidden rounded-lg border bg-white shadow-sm" style={{ width: WIDTH * SCALE, height: HEIGHT * SCALE }}>
      {!isLoaded && <Skeleton className="absolute inset-0 rounded-none" />}
      {url && (
        <iframe
          src={url}
          title={title}
          sandbox="allow-scripts"
          tabIndex={-1}
          onLoad={() => setIsLoaded(true)}
          className="pointer-events-none origin-top-left border-0"
          style={{ width: WIDTH, height: HEIGHT, transform: `scale(${SCALE})` }}
        />
      )}
    </div>
  )
}
