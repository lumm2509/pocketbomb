import { CircleAlert, CircleCheck, Eye, FileType, History, LogOut, Palette, X } from "lucide-react"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useWebsite } from "@/hooks/api/website"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteChanges, WebsiteInfo } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { usePublishTheme } from "../common/use-publish-theme"
import { useSaveFiles } from "../common/use-save-files"
import { useUnsavedChanges } from "../common/use-unsaved-changes"
import { Preview } from "../website-editor/preview"
import { useDrafts } from "../website-editor/use-drafts"
import { VersionsDialog } from "../website-editor/versions-dialog"
import { Explorer } from "./explorer"
import { initialContent, isBinaryPath, isImagePath, isValidPath, readUpload } from "./files"
import type { Problem } from "./monaco-editor"

const MonacoEditor = lazy(() => import("./monaco-editor").then((m) => ({ default: m.MonacoEditor })))

const VALIDATE_DELAY = 500
const noTarget = { section: "", block: "" }
const noop = () => undefined

/** "sections/a.liquid: line 2: unknown tag" -> its file and line. */
const parseProblem = (error: string): Problem | undefined => {
  if (!error) {
    return undefined
  }
  const path = error.match(/^([\w-]+\/[\w.-]+): /)?.[1] ?? ""
  return { path, line: Number(error.match(/\bline (\d+)/)?.[1] ?? 1), message: path ? error.slice(path.length + 2) : error }
}

export const CodeEditor = () => {
  const { theme = "" } = useParams()
  const { data, error } = useWebsite(theme)

  if (error && !data) {
    throw error
  }

  return data ? <Editor key={data.theme.id} info={data} /> : <Skeleton className="m-4 h-96" />
}

const Editor = ({ info }: { info: WebsiteInfo }) => {
  const { t } = useTranslation()
  const { theme } = info
  const drafts = useDrafts(info)
  const { changes, isDirty, read, write, writeAll, settle, reset } = drafts
  const save = useSaveFiles(theme)
  const publish = usePublishTheme()
  const [params] = useSearchParams()

  const files = useMemo(
    () => [...new Set([...info.files.map((f) => f.path), ...Object.keys(changes)])].filter((path) => read(path) !== undefined).sort(),
    [info, changes, read]
  )
  const [tabs, setTabs] = useState(() => {
    const requested = params.get("file") ?? parseProblem(info.error)?.path ?? ""
    return [files.includes(requested) ? requested : "layout/theme.liquid"]
  })
  const openTabs = tabs.filter((path) => files.includes(path))
  const [selected, setSelected] = useState(tabs[0])
  const current = openTabs.includes(selected) ? selected : (openTabs[openTabs.length - 1] ?? "")
  const [target, setTarget] = useState<{ path: string; line: number }>()
  const [isPreviewOpen, setIsPreviewOpen] = useState(true)
  const [isVersionsOpen, setIsVersionsOpen] = useState(false)
  const [template, setTemplate] = useState("index")
  const [error, setError] = useState(info.error)
  const searchInput = useRef<HTMLInputElement>(null)

  useDocumentTitle(theme.name)
  useUnsavedChanges(isDirty)

  const templates = files.filter((path) => path.startsWith("templates/")).map((path) => path.slice("templates/".length, -".json".length))
  const page = templates.includes(template) ? template : templates[0]

  // the whole theme is checked because a file could break other one
  useEffect(() => {
    if (!isDirty) {
      setError(info.error)
      return
    }
    const abort = new AbortController()
    const timer = setTimeout(() => {
      sdk.admin.website.validate(theme.id, changes, abort.signal).then(
        (result) => setError(result.error),
        (err) => !abort.signal.aborted && setError(errorText(err))
      )
    }, VALIDATE_DELAY)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [changes, info])
  const problem = useMemo(() => parseProblem(error), [error])

  // the preview only changes with valid files, in order to not show an error on each key
  const [previewed, setPreviewed] = useState<WebsiteChanges>({})
  useEffect(() => {
    if (isPreviewOpen && !error) {
      const timer = setTimeout(() => setPreviewed(changes), isDirty ? VALIDATE_DELAY + 300 : 0)
      return () => clearTimeout(timer)
    }
  }, [changes, error, isPreviewOpen])

  const onOpen = (path: string, line?: number) => {
    setTabs((list) => (list.includes(path) ? list : [...list, path]))
    setSelected(path)
    if (line) {
      setTarget({ path, line })
    }
  }

  const onChange = useCallback((path: string, content: string) => write(path, content, path), [write])

  const onSave = async () => {
    if (!isDirty || save.isPending) {
      return
    }
    if (await save.save(changes, drafts.expected())) {
      settle(changes)
    }
  }

  const onUpload = async (list: File[]) => {
    const result: WebsiteChanges = {}
    for (const file of list) {
      const path = `assets/${file.name.trim().replace(/[^\w.-]+/g, "-")}`
      if (!isValidPath(path)) {
        toast.error(t("{{name}} isn't a supported file.", { name: file.name }))
        continue
      }
      result[path] = await readUpload(path, file)
    }
    const paths = Object.keys(result)
    const existing = paths.filter((path) => files.includes(path))
    if (existing.length && !(await prompt({ title: t("Replace the existing files?"), description: existing.join("\n"), confirmText: t("Replace") }))) {
      return
    }
    if (paths.length) {
      writeAll(result)
      onOpen(paths[0])
    }
  }

  const onRename = (path: string, next: string) => {
    writeAll({ [path]: null, [next]: read(path) ?? "" })
    setTabs((list) => list.map((tab) => (tab === path ? next : tab)))
    setSelected(next)
  }

  const onDiscard = async () => {
    if (await prompt({ title: t("Discard the unsaved changes?"), confirmText: t("Discard"), destructive: true })) {
      reset()
    }
  }

  const onNavigate = (path: string) => {
    const route = path.split(/[?#]/)[0]
    const match = info.templates.find((item) => item.path === route)
    if (match) {
      setTemplate(match.name)
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (!(e.metaKey || e.ctrlKey)) {
        return
      }
      if (key === "s") {
        e.preventDefault()
        void onSave()
      } else if ((key === "p" && !e.shiftKey) || (key === "f" && e.shiftKey)) {
        e.preventDefault()
        searchInput.current?.focus()
        searchInput.current?.select()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  const saved = (path: string) => info.files.find((f) => f.path === path)

  return (
    <div className="bg-background flex h-full flex-col">
      <header className="bg-card flex h-13 shrink-0 items-center gap-2 border-b px-3">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/website" aria-label={t("Exit")} title={t("Exit")}>
            <LogOut className="rotate-180" />
          </Link>
        </Button>
        <h1 className="truncate text-sm font-semibold">{theme.name}</h1>
        <StatusBadge color={theme.published ? "success" : "neutral"}>{theme.published ? t("Published") : t("Draft")}</StatusBadge>
        <div className="ml-auto flex items-center gap-1">
          <Button variant={isPreviewOpen ? "secondary" : "ghost"} size="icon" aria-pressed={isPreviewOpen} aria-label={t("Preview")} title={t("Preview")} onClick={() => setIsPreviewOpen(!isPreviewOpen)}>
            <Eye />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t("Version history")} title={t("Version history")} onClick={() => setIsVersionsOpen(true)}>
            <History />
          </Button>
          <Button variant="ghost" asChild>
            <Link to={`/website/themes/${theme.id}`}>
              <Palette /> {t("Customize")}
            </Link>
          </Button>
          {!theme.published && (
            <Button variant="outline" disabled={isDirty} title={isDirty ? t("Save the changes first") : undefined} isLoading={publish.isPending} onClick={() => void publish.publish(theme)}>
              {t("Publish")}
            </Button>
          )}
          {isDirty && (
            <Button variant="ghost" onClick={() => void onDiscard()}>
              {t("Discard")}
            </Button>
          )}
          <Button disabled={!isDirty || !!error} isLoading={save.isPending} onClick={() => void onSave()}>
            {t("Save")}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-1 p-1">
        <aside className="bg-card w-64 shrink-0 overflow-hidden rounded-xl">
          <Explorer
            files={files}
            selected={current}
            changed={(path) => path in changes}
            hasDefault={(path) => !!saved(path)?.hasDefault}
            isDefault={(path) => !(path in changes) && !!saved(path)?.isDefault}
            problem={problem?.path}
            read={read}
            searchRef={searchInput}
            onOpen={onOpen}
            onCreate={(path) => {
              write(path, initialContent(path))
              onOpen(path)
            }}
            onRename={onRename}
            onDelete={(path) => {
              // an unsaved change of a default file is just discarded
              const file = saved(path)
              write(path, file?.isDefault ? file.content : null)
            }}
            onUpload={(list) => void onUpload(list)}
          />
        </aside>

        <main className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
          <div role="tablist" className="flex h-9 shrink-0 overflow-x-auto border-b">
            {openTabs.map((path) => (
              <div key={path} className={cn("flex shrink-0 items-center gap-1 border-r pr-1.5 pl-3 text-xs", path === current ? "bg-secondary font-medium" : "text-muted-foreground hover:bg-foreground/5")}>
                <button type="button" role="tab" aria-selected={path === current} title={path} className="h-full" onClick={() => setSelected(path)}>
                  {path.split("/")[1]}
                </button>
                {path in changes && <span className="bg-warning size-1.5 rounded-full" title={t("Unsaved")} />}
                <button type="button" aria-label={t("Close {{name}}", { name: path })} className="hover:bg-foreground/10 rounded p-0.5" onClick={() => setTabs(tabs.filter((tab) => tab !== path))}>
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {!current ? (
              <EmptyState title={t("Open a file to edit it")} />
            ) : isBinaryPath(current) ? (
              <BinaryFile key={current} theme={theme.id} path={current} content={changes[current]} />
            ) : (
              <Suspense fallback={<Skeleton className="m-3 h-64" />}>
                <MonacoEditor path={current} files={files} tags={info.tags} read={read} onChange={onChange} problem={problem} target={target} />
              </Suspense>
            )}
          </div>
          <button
            type="button"
            disabled={!problem?.path}
            onClick={() => problem && files.includes(problem.path) && onOpen(problem.path, problem.line)}
            className={cn("flex min-h-8 shrink-0 items-start gap-2 border-t px-3 py-1.5 text-left text-xs", problem ? "text-destructive" : "text-muted-foreground")}
          >
            {problem ? <CircleAlert className="mt-px size-3.5 shrink-0" /> : <CircleCheck className="mt-px size-3.5 shrink-0" />}
            <span role="status" className="min-w-0 break-words">
              {problem ? error : t("No problems")}
            </span>
          </button>
        </main>

        {isPreviewOpen && page && (
          <div className="flex w-2/5 min-w-0 shrink-0 flex-col gap-1">
            <Select value={page} onValueChange={setTemplate}>
              <SelectTrigger className="bg-card w-full" aria-label={t("Page")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {templates.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name === "index" ? t("Home page") : name === "404" ? t("Page not found") : name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex min-h-0 flex-1">
              <Preview
                info={info}
                template={page}
                recordId=""
                userId=""
                changes={previewed}
                isMobile={false}
                inspect={false}
                readOnly
                selected={noTarget}
                hovered={noTarget}
                onSelect={noop}
                onAction={noop}
                onNavigate={onNavigate}
                onKey={(key) => key === "s" && void onSave()}
              />
            </div>
          </div>
        )}
      </div>

      {isVersionsOpen && (
        <VersionsDialog
          theme={theme}
          readOnly={false}
          onClose={() => setIsVersionsOpen(false)}
          onRestored={() => {
            reset()
            setIsVersionsOpen(false)
          }}
        />
      )}
    </div>
  )
}

/** The images are shown and the fonts can only be replaced. */
const BinaryFile = ({ theme, path, content }: { theme: string; path: string; content?: string | null }) => {
  const { t } = useTranslation()
  const [url, setUrl] = useState("")

  useEffect(() => {
    if (content) {
      setUrl(`data:image/${path.split(".").pop()};base64,${content}`)
      return
    }
    let isActive = true
    sdk.admin.website.preview(theme, "404").then(
      (result) => isActive && setUrl(`${result.url}/${path}`),
      () => undefined // e.g. there is an error in the saved files, that is already reported
    )
    return () => {
      isActive = false
    }
  }, [theme, path, content])

  if (!isImagePath(path)) {
    return <EmptyState icon={FileType} title={path} description={t("Upload a file with the same name to replace it.")} />
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6">
      {url && <img src={url} alt={path} className="bg-muted min-h-0 max-w-full rounded-md object-contain" />}
      <p className="text-muted-foreground text-xs">{t("Upload a file with the same name to replace it.")}</p>
    </div>
  )
}
