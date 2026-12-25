import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useCollections } from "@/hooks/api/collections"
import type { WebsiteNode, WebsiteTemplate } from "@/lib/js-sdk"

import { useEditor } from "./context"
import { CollectionSelect } from "./settings-form"
import { fromPreset } from "./tree"

type Props = { existing: string[]; onClose: () => void; onCreate: (name: string, template: WebsiteTemplate) => void }

const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)

export const PageDialog = ({ existing, onClose, onCreate }: Props) => {
  const { t } = useTranslation()
  const [title, setTitle] = useState("")
  const [hasRecords, setHasRecords] = useState(false)
  const [collection, setCollection] = useState("")
  const isFirst = !existing.includes("index")
  const name = hasRecords ? collection.toLowerCase() : isFirst && !title ? "index" : slugify(title)
  const isTaken = existing.includes(name)

  const { info } = useEditor()
  const { collections } = useCollections()
  const fields: { name: string; type: string; hidden?: boolean }[] = (collections?.find((c) => c.name === collection)?.fields ?? []).filter((f: any) => !f.hidden)
  const find = (type: string[], names: string[]) => names.map((n) => fields.find((f) => f.name === n && type.includes(f.type))).find(Boolean)?.name
  const titleField = find(["text"], ["name", "title", "label"]) ?? fields.find((f) => f.type === "text" && f.name !== "id")?.name
  // a unique and readable value if there is one
  const routeField = find(["text"], ["handle", "slug"]) ?? "id"

  /** Details section connected with the fields that the collection really has. */
  const details = () => {
    const node = fromPreset(info, "sections", "section", info.sections.section?.presets?.find((p) => p.name === "Product details"), t)
    const known = new Set(fields.map((f) => f.name))
    const text = JSON.stringify(node)
      .replaceAll("{name}", `{${titleField ?? "id"}}`)
      .replaceAll("{image}", `{${fields.find((f) => f.type === "file")?.name ?? "image"}}`)
      .replaceAll("{description}", `{${fields.find((f) => f.type === "editor")?.name ?? "description"}}`)
    const prune = (n: WebsiteNode): WebsiteNode => {
      const order = (n.order ?? []).filter((id) => {
        const names = JSON.stringify(n.blocks![id].settings ?? {}).match(/\{(\w+)\}/g) ?? []
        return names.every((m) => known.has(m.slice(1, -1)))
      })
      return n.order ? { ...n, order, blocks: Object.fromEntries(order.map((id) => [id, prune(n.blocks![id])])) } : n
    }
    return prune(JSON.parse(text))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            onCreate(
              name,
              hasRecords
                ? {
                    route: `/${name}/{${routeField}}`,
                    source: { collection },
                    title: titleField && `{${titleField}}`,
                    ...(info.sections.section ? { sections: { main: details() }, order: ["main"] } : { sections: {}, order: [] }),
                  }
                : { title, sections: {}, order: [] }
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("New page")}</DialogTitle>
            <DialogDescription>
              {hasRecords ? t("A page will be generated for each record of the collection.") : t("A page with its own content.")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="page-records">{t("One page per record")}</Label>
            <Switch id="page-records" checked={hasRecords} onCheckedChange={setHasRecords} />
          </div>
          {hasRecords ? (
            <CollectionSelect value={collection} onChange={setCollection} />
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="page-title">{t("Title")}</Label>
              <Input id="page-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isFirst ? t("Leave it empty for the home page") : ""} autoFocus />
            </div>
          )}
          {isTaken && <p className="text-destructive text-xs">{t("There is already a page with this name.")}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!name || isTaken}>
              {t("Create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
