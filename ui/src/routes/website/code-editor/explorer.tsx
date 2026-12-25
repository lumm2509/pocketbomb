import { ChevronRight, FileCode, FileJson, FileType, Folder, FolderOpen, Image, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from "lucide-react"
import { type RefObject, useDeferredValue, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "@/components/common/action-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

import { filePath, folderOf, folders, isBinaryPath, isImagePath, isValidPath, search } from "./files"

type Props = {
  files: string[]
  selected: string
  changed: (path: string) => boolean
  hasDefault: (path: string) => boolean
  isDefault: (path: string) => boolean
  problem?: string
  read: (path: string) => string | undefined
  searchRef: RefObject<HTMLInputElement | null>
  onOpen: (path: string, line?: number) => void
  onCreate: (path: string) => void
  onRename: (path: string, next: string) => void
  onDelete: (path: string) => void
  onUpload: (files: File[]) => void
}

const FileIcon = ({ path }: { path: string }) => {
  const Icon = isImagePath(path) ? Image : isBinaryPath(path) ? FileType : path.endsWith(".json") ? FileJson : FileCode
  return <Icon className="text-muted-foreground size-3.5 shrink-0" />
}

export const Explorer = (props: Props) => {
  const { files, selected, searchRef, onOpen, onUpload } = props
  const { t } = useTranslation()
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [creating, setCreating] = useState("")
  const [renaming, setRenaming] = useState("")
  const upload = useRef<HTMLInputElement>(null)

  const isOpen = (folder: string) => open[folder] ?? folder === folderOf(selected)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative shrink-0 border-b p-2">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2" />
        <Input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder={t("Search files and code")}
          aria-label={t("Search files and code")}
          className="pr-7 pl-7"
        />
        {query && (
          <button type="button" aria-label={t("Clear")} className="text-muted-foreground absolute top-1/2 right-4 -translate-y-1/2" onClick={() => setQuery("")}>
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1 text-[13px]">
        {query ? (
          <Results {...props} query={query} />
        ) : (
          folders.map((folder) => (
            <div key={folder}>
              <div className="group hover:bg-foreground/5 flex h-7 items-center rounded-md pr-1">
                <button type="button" aria-expanded={isOpen(folder)} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left" onClick={() => setOpen({ ...open, [folder]: !isOpen(folder) })}>
                  <ChevronRight className={cn("size-3.5 shrink-0 transition-transform", isOpen(folder) && "rotate-90")} />
                  {isOpen(folder) ? <FolderOpen className="size-3.5 shrink-0" /> : <Folder className="size-3.5 shrink-0" />}
                  {folder}
                </button>
                <div className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                  {folder === "assets" && (
                    <Button variant="ghost" size="icon-xs" aria-label={t("Upload files")} title={t("Upload files")} onClick={() => upload.current?.click()}>
                      <Upload />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("New file in {{folder}}", { folder })}
                    title={t("New file")}
                    onClick={() => {
                      setOpen({ ...open, [folder]: true })
                      setCreating(folder)
                    }}
                  >
                    <Plus />
                  </Button>
                </div>
              </div>
              {isOpen(folder) && (
                <ul className="mb-1 ml-3 border-l pl-1">
                  {creating === folder && (
                    <li>
                      <NameInput
                        folder={folder}
                        files={files}
                        onCancel={() => setCreating("")}
                        onSubmit={(path) => {
                          setCreating("")
                          props.onCreate(path)
                        }}
                      />
                    </li>
                  )}
                  {files
                    .filter((path) => folderOf(path) === folder)
                    .map((path) => (
                      <li key={path}>
                        {renaming === path ? (
                          <NameInput
                            folder={folder}
                            files={files}
                            initial={path.slice(folder.length + 1)}
                            onCancel={() => setRenaming("")}
                            onSubmit={(next) => {
                              setRenaming("")
                              props.onRename(path, next)
                            }}
                          />
                        ) : (
                          <FileRow {...props} path={path} onOpen={onOpen} onStartRename={() => setRenaming(path)} />
                        )}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          ))
        )}
      </div>
      <input
        ref={upload}
        type="file"
        multiple
        className="hidden"
        aria-label={t("Upload files")}
        onChange={(e) => {
          onUpload([...(e.target.files ?? [])])
          e.target.value = ""
        }}
      />
    </div>
  )
}

const FileRow = ({ path, selected, changed, hasDefault, isDefault, problem, onOpen, onDelete, onStartRename }: Props & { path: string; onStartRename: () => void }) => {
  const { t } = useTranslation()

  return (
    <div className={cn("group flex h-7 items-center rounded-md pr-1", path === selected ? "bg-secondary" : "hover:bg-foreground/5")}>
      <button type="button" title={path} aria-current={path === selected} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left" onClick={() => onOpen(path)}>
        <FileIcon path={path} />
        <span className={cn("truncate", problem === path && "text-destructive")}>{path.slice(folderOf(path).length + 1)}</span>
        {changed(path) && <span className="bg-warning size-1.5 shrink-0 rounded-full" title={t("Unsaved")} />}
      </button>
      <div className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        <ActionMenu
          groups={[
            {
              actions: [
                !isBinaryPath(path) && !hasDefault(path) && { icon: <Pencil />, label: t("Rename"), onClick: onStartRename },
                hasDefault(path)
                  ? !isDefault(path) && { icon: <RotateCcw />, label: t("Restore the original"), onClick: () => onDelete(path) }
                  : { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => onDelete(path) },
              ],
            },
          ]}
        />
      </div>
    </div>
  )
}

type NameInputProps = { folder: string; files: string[]; initial?: string; onCancel: () => void; onSubmit: (path: string) => void }

const NameInput = ({ folder, files, initial = "", onCancel, onSubmit }: NameInputProps) => {
  const { t } = useTranslation()
  const [name, setName] = useState(initial)
  const path = filePath(folder, name.trim())
  const error = !name.trim() || name === initial ? "" : files.includes(path) ? t("The file already exists.") : !isValidPath(path) ? t("Invalid file name.") : ""

  return (
    <form
      className="p-1"
      onSubmit={(e) => {
        e.preventDefault()
        if (name === initial) {
          onCancel()
        } else if (name.trim() && !error) {
          onSubmit(path)
        }
      }}
    >
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={onCancel}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        aria-label={t("File name")}
        aria-invalid={!!error}
        placeholder={folder === "assets" ? "custom.css" : filePath("", t("name")).slice(1).replace(/\.\w+$/, "") + filePath(folder, "").slice(folder.length + 1)}
        className="h-7"
      />
      {error && <p className="text-destructive mt-1 text-xs">{error}</p>}
    </form>
  )
}

const Results = ({ files, read, query, onOpen }: Props & { query: string }) => {
  const { t } = useTranslation()
  const deferred = useDeferredValue(query)
  const { names, matches } = useMemo(() => search(files, read, deferred), [files, read, deferred])

  if (!names.length && !matches.length) {
    return <p className="text-muted-foreground p-3 text-center">{t("No results")}</p>
  }

  return (
    <ul>
      {names.map((path) => (
        <li key={path}>
          <button type="button" className="hover:bg-foreground/5 flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left" onClick={() => onOpen(path)}>
            <FileIcon path={path} />
            <span className="truncate">{path}</span>
          </button>
        </li>
      ))}
      {matches.map((match, i) => (
        <li key={i} className={cn(i === 0 && names.length > 0 && "mt-1 border-t pt-1")}>
          <button type="button" className="hover:bg-foreground/5 w-full rounded-md px-2 py-1 text-left" onClick={() => onOpen(match.path, match.line)}>
            <span className="text-muted-foreground block truncate text-[11px]">
              {match.path}:{match.line}
            </span>
            <code className="block truncate text-xs">{match.text}</code>
          </button>
        </li>
      ))}
    </ul>
  )
}
