import {
  Code, Copy, Ellipsis, ExternalLink, Eye, EyeOff, File, FileStack, History, House, Layers, LogOut, Monitor, MousePointerClick, Palette, Pencil, Plus, Redo2,
  Smartphone, Sparkles, Trash2, TriangleAlert, Undo2, X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { EmptyState } from "@/components/common/empty-state"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useRecords } from "@/hooks/api/records"
import { useWebsite } from "@/hooks/api/website"
import { useDocumentTitle } from "@/hooks/use-document-title"
import type { WebsiteInfo, WebsiteNode, WebsiteTemplate } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { usePublishTheme } from "../common/use-publish-theme"
import { useSaveFiles } from "../common/use-save-files"
import { useUnsavedChanges } from "../common/use-unsaved-changes"
import { type AIMessage, AIPanel } from "./ai-panel"
import { EditorContext, type Page, recordPath, recordTitle } from "./context"
import { NodeIcon } from "./icons"
import { NodeTree } from "./node-tree"
import { PageDialog } from "./page-dialog"
import { PageList } from "./page-picker"
import { Preview, type PreviewAction, type PreviewTarget } from "./preview"
import { SectionPicker } from "./section-picker"
import { CollectionSelect, SettingsForm } from "./settings-form"
import { addNode, duplicateNode, findNode, findPath, moveNode, type NodePath, recordCollection, removeNode, siblings, updateNode } from "./tree"
import { useDrafts } from "./use-drafts"
import { VersionsDialog } from "./versions-dialog"
import { type Visitor, VisitorPicker } from "./visitor-picker"

const SETTINGS = "config/settings.json"

const parse = <T,>(content: string | undefined): T | undefined => {
  try {
    return content === undefined ? undefined : JSON.parse(content)
  } catch {
    return undefined // e.g. while it is being changed in the code editor
  }
}

const stringify = (value: unknown) => JSON.stringify(value, null, 2) + "\n"

const without = <T extends object>(value: T): T => {
  const result = { ...value }
  for (const key of Object.keys(result) as (keyof T)[]) {
    if (result[key] === undefined || result[key] === "") {
      delete result[key]
    }
  }
  return result
}

export const WebsiteEditor = () => {
  const { theme = "" } = useParams()
  const { data, error } = useWebsite(theme)

  if (error && !data) {
    throw error
  }

  if (data && !data.templates.length) {
    return <InvalidTheme info={data} />
  }

  return data ? <Editor key={data.theme.id} info={data} /> : <Skeleton className="m-4 h-96" />
}

/** The files are so broken that there isn't a page to show. */
const InvalidTheme = ({ info }: { info: WebsiteInfo }) => {
  const { t } = useTranslation()

  return (
    <EmptyState icon={TriangleAlert} title={t("The theme has errors")} description={info.error}>
      <Button variant="outline" asChild>
        <Link to="/website">{t("Exit")}</Link>
      </Button>
      <Button asChild>
        <Link to={`/website/themes/${info.theme.id}/code`}>{t("Edit code")}</Link>
      </Button>
    </EmptyState>
  )
}

type Panel = "sections" | "theme" | "ai"
type Selection = { file: string; path: NodePath } | null

const targetOf = (path: NodePath | undefined): PreviewTarget => ({ section: path?.[0] ?? "", block: path && path.length > 1 ? path[path.length - 1] : "" })

const Editor = ({ info }: { info: WebsiteInfo }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const readOnly = !permissions.can("website", "write")
  const drafts = useDrafts(info)
  const { changes, isDirty, read, write, writeAll, undo, redo, reset, settle } = drafts
  const { theme } = info
  const save = useSaveFiles(theme)
  const publish = usePublishTheme()

  const [panel, setPanel] = useState<Panel>("sections")
  const [current, setCurrent] = useState(() => ({
    name: (info.templates.some((p) => p.name === "index") ? "index" : info.templates[0]?.name) ?? "404",
    recordId: "",
  }))
  const [selection, setSelection] = useState<Selection>(null)
  const [hovered, setHovered] = useState<NodePath | null>(null)
  const [adding, setAdding] = useState<{ file: string; index: number } | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [inspect, setInspect] = useState(true)
  const [visitor, setVisitor] = useState<Visitor | null>(null)
  const [dialog, setDialog] = useState<"page" | "versions" | null>(null)
  const [isPagesOpen, setIsPagesOpen] = useState(false)
  const [messages, setMessages] = useState<AIMessage[]>([])

  useDocumentTitle(theme.name)

  const files = useMemo(
    () => [...new Set([...info.files.map((f) => f.path), ...Object.keys(changes)])].filter((path) => read(path) !== undefined).sort(),
    [info, changes, read]
  )
  const names = (dir: string) => files.filter((f) => f.startsWith(dir + "/")).map((f) => f.slice(dir.length + 1, -".json".length))
  const readTemplate = (file: string) => parse<WebsiteTemplate>(read(file))

  const pages: Page[] = useMemo(
    () =>
      names("templates")
        .map((name) => {
          const template = readTemplate(`templates/${name}.json`)
          return { name, route: name === "404" ? "" : template?.route || (name === "index" ? "/" : `/${name}`), collection: template?.source?.collection }
        })
        .sort((a, b) => Number(b.name === "index") - Number(a.name === "index") || Number(a.name === "404") - Number(b.name === "404")),
    [files, read]
  )
  const page = pages.find((p) => p.name === current.name) ?? pages[0]
  const templateFile = `templates/${page.name}.json`
  const template = readTemplate(templateFile)
  const sourceRecords = useRecords(page.collection ?? "", { perPage: 200, skipTotal: true }, !!page.collection)
  const records: Record<string, any>[] = page.collection ? (sourceRecords.data?.items ?? []) : []
  const record = records.find((r) => r.id === current.recordId) ?? records[0]

  // in the order in which they are usually in the page
  const groups = names("groups").map((name) => `groups/${name}.json`)
  const trees = [...groups.filter((g) => !g.includes("footer")), templateFile, ...groups.filter((g) => g.includes("footer"))]

  const isPublished = info.templates.some((p) => p.name === page.name && p.path)
  const publicPath = isPublished ? (page.collection ? record && recordPath(page.route, record) : page.route) : ""

  const selectedTemplate = selection ? readTemplate(selection.file) : undefined
  const selectedNode = selection ? findNode(selectedTemplate, selection.path) : undefined

  const openPage = (name: string, recordId = "") => {
    setCurrent({ name, recordId })
    setSelection(null)
    setIsPagesOpen(false)
  }

  const onSave = async () => {
    if (!isDirty || readOnly || save.isPending) {
      return
    }
    if (await save.save(changes, drafts.expected())) {
      settle(changes)
    }
  }

  const locate = useCallback(
    ({ section, block }: PreviewTarget): Selection => {
      for (const file of trees) {
        const path = findPath(readTemplate(file), section, block)
        if (path) {
          return { file, path }
        }
      }
      return null
    },
    [trees.join(), read]
  )

  const change = (file: string, next: WebsiteTemplate, key?: string) => write(file, stringify(next), key)

  const runAction = (action: PreviewAction, target: Selection) => {
    const tree = target && readTemplate(target.file)
    if (!target || !tree || readOnly) {
      return
    }
    const { file, path } = target
    const parent = path.slice(0, -1)
    const order = siblings(tree, path)
    const index = order.indexOf(path[path.length - 1])

    if (action === "add-before" || action === "add-after") {
      setAdding({ file, index: index + (action === "add-after" ? 1 : 0) })
    } else if (action === "up" || action === "down") {
      const to = action === "up" ? index - 1 : index + 2
      if (to >= 0 && to <= order.length) {
        change(file, moveNode(tree, path, parent, to).template)
      }
    } else if (action === "duplicate") {
      const result = duplicateNode(tree, path)
      change(file, result.template)
      setSelection({ file, path: result.path })
    } else if (action === "hide") {
      change(file, updateNode(tree, path, { disabled: findNode(tree, path)?.disabled ? undefined : true }))
    } else if (action === "delete") {
      change(file, removeNode(tree, path))
      setSelection(parent.length ? { file, path: parent } : null)
    }
  }

  const onNavigate = (path: string) => {
    const target = path.split(/[?#]/)[0].replace(/(.)\/$/, "$1")
    for (const p of pages) {
      if (p.name === "404") {
        continue
      }
      if (p.route === target) {
        openPage(p.name)
        return
      }
      const items: Record<string, any>[] = p.name === page.name ? records : []
      const match = items.find((r) => recordPath(p.route, r) === target)
      const pattern = new RegExp("^" + p.route.split(/\{[\w.]+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+") + "$")
      if (p.collection && pattern.test(target)) {
        // the record is found once the ones of the other page are loaded
        setPendingPath(match ? "" : target)
        openPage(p.name, match?.id)
        return
      }
    }
    toast.info(t("This link isn't a page of the website: {{path}}", { path }))
  }

  const [pendingPath, setPendingPath] = useState("")
  useEffect(() => {
    if (pendingPath && page.collection && sourceRecords.isSuccess) {
      const match = records.find((r) => recordPath(page.route, r) === pendingPath)
      setPendingPath("")
      if (match) {
        setCurrent({ name: page.name, recordId: match.id })
      }
    }
  }, [pendingPath, page.name, sourceRecords.isSuccess])

  const onKey = (key: string, shift: boolean) => {
    if (key === "s") {
      void onSave()
    } else if (shift) {
      redo()
    } else {
      undo()
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (!(e.metaKey || e.ctrlKey) || (key !== "s" && key !== "z")) {
        return
      }
      if (key === "z" && (e.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) {
        return
      }
      e.preventDefault()
      onKey(key, e.shiftKey)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  useUnsavedChanges(isDirty)

  const codePath = (file = "") => `/website/themes/${theme.id}/code${file && `?file=${encodeURIComponent(file)}`}`

  const tabs: { id: Panel; label: string; icon: typeof Layers }[] = [
    { id: "sections", label: t("Sections"), icon: Layers },
    { id: "theme", label: t("Theme settings"), icon: Palette },
    { id: "ai", label: t("Ask for changes"), icon: Sparkles },
  ]
  const PageIcon = page.name === "index" ? House : page.collection ? FileStack : File
  const pageLabel = page.name === "index" ? t("Home page") : page.name === "404" ? t("Page not found") : page.name
  const iconButton = (label: string, Icon: typeof Layers, onClick: () => void, props: { disabled?: boolean; pressed?: boolean } = {}) => (
    <Button variant={props.pressed ? "secondary" : "ghost"} size="icon" aria-label={label} title={label} aria-pressed={props.pressed} disabled={props.disabled} onClick={onClick}>
      <Icon />
    </Button>
  )
  const card = "bg-card flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl"

  return (
    <EditorContext.Provider value={{ info, pages, readOnly }}>
      <div className="bg-background flex h-full flex-col">
        <header className="bg-card grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" asChild>
              <Link to="/website" aria-label={t("Exit")} title={t("Exit")}>
                <LogOut className="rotate-180" />
              </Link>
            </Button>
            <span className="bg-border mx-1 h-6 w-px" />
            {tabs.map((tab) => (
              <span key={tab.id}>{iconButton(tab.label, tab.icon, () => setPanel(tab.id), { pressed: panel === tab.id })}</span>
            ))}
            <span className="ml-2 hidden min-w-0 truncate text-[13px] font-medium xl:block">{theme.name}</span>
            <StatusBadge color={theme.published ? "success" : "neutral"}>{theme.published ? t("Published") : t("Draft")}</StatusBadge>
          </div>
          <div className="flex items-center gap-1">
            <Popover open={isPagesOpen} onOpenChange={setIsPagesOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" className="max-w-80" aria-label={t("Page")}>
                  <PageIcon />
                  <span className="truncate">
                    {pageLabel}
                    {record && <span className="text-muted-foreground font-normal"> / {recordTitle(record)}</span>}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0">
                <PageList value={{ name: page.name, recordId: record?.id }} onSelect={(choice) => openPage(choice.page.name, choice.record?.id)} />
                {!readOnly && (
                  <button
                    type="button"
                    className="text-link hover:bg-foreground/5 flex h-10 w-full items-center gap-2 border-t px-4 text-[13px]"
                    onClick={() => {
                      setIsPagesOpen(false)
                      setDialog("page")
                    }}
                  >
                    <Plus className="size-4" /> {t("New page")}
                  </button>
                )}
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-center justify-end gap-1">
            {info.authCollection && <VisitorPicker collection={info.authCollection} value={visitor} onChange={setVisitor} />}
            {iconButton(t("Inspector"), MousePointerClick, () => setInspect(!inspect), { pressed: inspect })}
            {iconButton(isMobile ? t("Desktop view") : t("Mobile view"), isMobile ? Monitor : Smartphone, () => setIsMobile(!isMobile))}
            {iconButton(t("Undo"), Undo2, undo, { disabled: !drafts.canUndo })}
            {iconButton(t("Redo"), Redo2, redo, { disabled: !drafts.canRedo })}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t("More actions")}>
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={!publicPath} asChild={!!publicPath}>
                  {publicPath ? (
                    <a href={publicPath} target="_blank" rel="noopener noreferrer">
                      <ExternalLink /> {t("View page")}
                    </a>
                  ) : (
                    <>
                      <ExternalLink /> {t("View page")}
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog("versions")}>
                  <History /> {t("Version history")}
                </DropdownMenuItem>
                {info.canEditCode && (
                  <DropdownMenuItem asChild>
                    <Link to={codePath()}>
                      <Code /> {t("Edit code")}
                    </Link>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {!theme.published && !readOnly && (
              <Button variant="outline" disabled={isDirty} title={isDirty ? t("Save the changes first") : undefined} isLoading={publish.isPending} onClick={() => void publish.publish(theme)}>
                {t("Publish")}
              </Button>
            )}
            <Button disabled={!isDirty || readOnly} isLoading={save.isPending} onClick={() => void onSave()}>
              {t("Save")}
            </Button>
          </div>
        </header>

        {info.error && (
          <Callout variant="critical" className="m-1 mb-0">
            {info.error}{" "}
            {info.canEditCode && (
              <Link className="text-link" to={codePath(info.error.match(/^[\w-]+\/[\w.-]+/)?.[0])}>
                {t("Edit code")}
              </Link>
            )}
          </Callout>
        )}

        <div className="flex min-h-0 flex-1 gap-1 p-1">
            <aside className={cn(card, "w-75")}>
              <h2 className="flex h-11 shrink-0 items-center border-b px-4 text-sm font-semibold">
                {panel === "sections" ? pageLabel : tabs.find((tab) => tab.id === panel)?.label}
              </h2>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {panel === "theme" && (
                  <SettingsForm
                    settings={info.settingsSchema ?? []}
                    values={parse<Record<string, unknown>>(read(SETTINGS)) ?? {}}
                    onChange={(id, value) => write(SETTINGS, stringify({ ...parse<Record<string, unknown>>(read(SETTINGS)), [id]: value }), `settings.${id}`)}
                    disabled={readOnly}
                    collapsible
                  />
                )}
                {panel === "ai" && (
                  <AIPanel
                    theme={theme.id}
                    hasAI={info.hasAI}
                    readOnly={readOnly}
                    template={page.name}
                    selected={selection?.path[0] ?? ""}
                    changes={changes}
                    messages={messages}
                    onMessages={setMessages}
                    onApply={writeAll}
                  />
                )}
                {panel === "sections" &&
                  trees.map((file) => {
                    const tree = readTemplate(file)
                    const isPage = file === templateFile
                    const group = file.slice("groups/".length, -".json".length)
                    return (
                      <section key={file} className="mb-2 border-b pb-2 last:border-0">
                        <h3 className="flex h-8 items-center px-1.5 text-[13px] font-semibold">
                          {isPage ? t("Template") : t(group.charAt(0).toUpperCase() + group.slice(1))}
                        </h3>
                        {tree ? (
                          <NodeTree
                            file={file}
                            info={info}
                            template={tree}
                            selected={selection?.file === file ? selection.path : undefined}
                            onSelect={(path) => setSelection({ file, path })}
                            onHover={setHovered}
                            onChange={(next) => change(file, next)}
                            onAddSection={() => setAdding({ file, index: tree.order?.length ?? 0 })}
                            readOnly={readOnly}
                          />
                        ) : (
                          <Callout variant="warning">{t("The file isn't valid JSON.")}</Callout>
                        )}
                      </section>
                    )
                  })}
              </div>
            </aside>

          <Preview
            info={info}
            template={page.name}
            recordId={record?.id ?? ""}
            userId={visitor?.id ?? ""}
            changes={changes}
            isMobile={isMobile}
            inspect={inspect}
            readOnly={readOnly}
            selected={targetOf(selection?.path)}
            hovered={targetOf(hovered ?? undefined)}
            onSelect={(target) => {
              const found = locate(target)
              if (found) {
                setSelection(found)
                if (panel === "theme") {
                  setPanel("sections")
                }
              }
            }}
            onAction={(action, target) => runAction(action, locate(target))}
            onNavigate={onNavigate}
            onKey={onKey}
          />

            <aside className={cn(card, "w-80")}>
              {selection && selectedTemplate && selectedNode ? (
                <NodePanel
                  key={selection.file + selection.path.join("/")}
                  info={info}
                  template={selectedTemplate}
                  path={selection.path}
                  readOnly={readOnly}
                  onChange={(next, key) => change(selection.file, next, key)}
                  onAction={(action) => runAction(action, selection)}
                  onClose={() => setSelection(null)}
                  codePath={info.canEditCode ? codePath(`${selection.path.length === 1 ? "sections" : "blocks"}/${selectedNode.type}.liquid`) : undefined}
                />
              ) : (
                template && (
                  <PagePanel
                    key={templateFile}
                    name={page.name}
                    template={template}
                    readOnly={readOnly}
                    onChange={(value, key) => write(templateFile, stringify(without({ ...template, ...value })), key)}
                    onDelete={info.files.some((f) => f.path === templateFile && f.isDefault) || page.name === "404" ? undefined : () => write(templateFile, null)}
                  />
                )
              )}
            </aside>
        </div>

        {adding && (
          <SectionPicker
            info={info}
            changes={changes}
            hasRecord={adding.file === templateFile && !!page.collection}
            group={adding.file.startsWith("groups/header") ? "Header" : adding.file.startsWith("groups/footer") ? "Footer" : undefined}
            onClose={() => setAdding(null)}
            onSelect={(node: WebsiteNode) => {
              const tree = readTemplate(adding.file)
              if (tree) {
                const result = addNode(tree, [], node, adding.index)
                change(adding.file, result.template)
                setSelection({ file: adding.file, path: result.path })
                setPanel("sections")
              }
              setAdding(null)
            }}
          />
        )}
        {dialog === "versions" && (
          <VersionsDialog
            theme={theme}
            readOnly={readOnly}
            onClose={() => setDialog(null)}
            onRestored={() => {
              reset()
              setSelection(null)
              setDialog(null)
            }}
          />
        )}
        {dialog === "page" && (
          <PageDialog
            existing={pages.map((p) => p.name)}
            onClose={() => setDialog(null)}
            onCreate={(name, next) => {
              write(`templates/${name}.json`, stringify(without(next)))
              openPage(name)
              setPanel("sections")
              setDialog(null)
            }}
          />
        )}
      </div>
    </EditorContext.Provider>
  )
}

type NodePanelProps = {
  info: WebsiteInfo
  template: WebsiteTemplate
  path: NodePath
  readOnly: boolean
  onChange: (template: WebsiteTemplate, key?: string) => void
  onAction: (action: PreviewAction) => void
  onClose: () => void
  codePath?: string
}

const NodePanel = ({ info, template, path, readOnly, onChange, onAction, onClose, codePath }: NodePanelProps) => {
  const { t } = useTranslation()
  const node = findNode(template, path)!
  const schema = (path.length === 1 ? info.sections : info.blocks)[node.type]
  const collection = recordCollection(info, template, path)

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b pr-1.5 pl-4">
        <NodeIcon name={schema?.icon} className="size-4 shrink-0" />
        <h2 className="ml-1 flex-1 truncate text-sm font-semibold">{node.name || t(schema?.name ?? node.type)}</h2>
        {!readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("Section actions")}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  const name = window.prompt(t("Name"), node.name || t(schema?.name ?? node.type))
                  if (name !== null) {
                    onChange(updateNode(template, path, { name: name.trim().slice(0, 100) || undefined }))
                  }
                }}
              >
                <Pencil /> {t("Rename")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("duplicate")}>
                <Copy /> {t("Duplicate")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("hide")}>
                {node.disabled ? <Eye /> : <EyeOff />} {node.disabled ? t("Show") : t("Hide")}
              </DropdownMenuItem>
              {codePath && (
                <DropdownMenuItem asChild>
                  <Link to={codePath}>
                    <Code /> {t("Edit code")}
                  </Link>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button variant="ghost" size="icon-sm" aria-label={t("Close")} onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {schema?.settings.length ? (
          <SettingsForm
            settings={schema.settings}
            values={node.settings ?? {}}
            onChange={(id, value) => onChange(updateNode(template, path, { settings: { ...node.settings, [id]: value } }), `${path.join("/")}.${id}`)}
            disabled={readOnly}
            collection={collection}
          />
        ) : (
          <p className="text-muted-foreground text-xs">{t("It has no settings.")}</p>
        )}
        {!readOnly && (
          <Button variant="ghost" className="text-destructive mt-2 w-full" onClick={() => onAction("delete")}>
            <Trash2 /> {path.length === 1 ? t("Delete section") : t("Delete block")}
          </Button>
        )}
      </div>
    </>
  )
}

type PagePanelProps = {
  name: string
  template: WebsiteTemplate
  readOnly: boolean
  onChange: (change: Partial<WebsiteTemplate>, key?: string) => void
  onDelete?: () => void
}

const PagePanel = ({ name, template, readOnly, onChange, onDelete }: PagePanelProps) => {
  const { t } = useTranslation()
  const { source } = template

  return (
    <>
      <h2 className="flex h-11 shrink-0 items-center border-b px-4 text-sm font-semibold">{t("Page settings")}</h2>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <p className="text-muted-foreground text-xs">{t("Click any element of the page to edit it.")}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="template-title">{t("Title")}</Label>
          <Input id="template-title" value={template.title ?? ""} onChange={(e) => onChange({ title: e.target.value }, "page.title")} placeholder={source ? "{name}" : ""} disabled={readOnly} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="template-description">{t("Description")}</Label>
          <Textarea id="template-description" value={template.description ?? ""} onChange={(e) => onChange({ description: e.target.value }, "page.description")} disabled={readOnly} />
        </div>
        {name !== "404" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="template-route">{t("Path")}</Label>
            <Input id="template-route" value={template.route ?? ""} onChange={(e) => onChange({ route: e.target.value }, "page.route")} placeholder={name === "index" ? "/" : `/${name}`} disabled={readOnly} />
            {source && <p className="text-muted-foreground text-xs">{t("It must have a field of the record, e.g. /products/{id}.")}</p>}
          </div>
        )}
        {source && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label>{t("Collection")}</Label>
              <CollectionSelect value={source.collection} onChange={(collection) => onChange({ source: { ...source, collection } })} disabled={readOnly} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="template-filter">{t("Filter")}</Label>
              <Input id="template-filter" value={source.filter ?? ""} onChange={(e) => onChange({ source: without({ ...source, filter: e.target.value }) }, "page.filter")} disabled={readOnly} />
            </div>
          </>
        )}
        {onDelete && !readOnly && (
          <Button variant="outline" className="text-destructive" onClick={onDelete}>
            <Trash2 /> {t("Delete page")}
          </Button>
        )}
      </div>
    </>
  )
}
