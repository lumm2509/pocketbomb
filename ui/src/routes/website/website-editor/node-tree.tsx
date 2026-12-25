import { ChevronRight, CirclePlus, Eye, EyeOff } from "lucide-react"
import { type DragEvent, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { WebsiteInfo, WebsiteNode, WebsiteTemplate } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { NodeIcon } from "./icons"
import { usePresets } from "./section-picker"
import { addNode, findNode, moveNode, type NodePath, siblings, updateNode } from "./tree"

type Props = {
  file: string
  info: WebsiteInfo
  template: WebsiteTemplate
  selected?: NodePath
  onSelect: (path: NodePath) => void
  onHover: (path: NodePath | null) => void
  onChange: (template: WebsiteTemplate) => void
  onAddSection: () => void
  readOnly: boolean
}

const addClass = "text-link hover:bg-foreground/5 flex h-8 w-full items-center gap-2 rounded-lg text-[13px]"

/** Sections and blocks of a template or group (they could be moved with drag and drop). */
export const NodeTree = (props: Props) => {
  const { t } = useTranslation()

  return (
    <ul onMouseLeave={() => props.onHover(null)}>
      {props.template.order?.map((id) => (
        <Item key={id} {...props} path={[id]} node={props.template.sections[id]} />
      ))}
      {!props.readOnly && (
        <li>
          <button type="button" className={cn(addClass, "pl-7")} onClick={props.onAddSection}>
            <CirclePlus className="size-4" /> {t("Add section")}
          </button>
        </li>
      )}
    </ul>
  )
}

// path of the dragged item (the dataTransfer content isn't readable while dragging)
let dragged: { file: string; path: NodePath } | null = null

const startsWith = (path: NodePath, prefix: NodePath) => prefix.every((id, i) => path[i] === id)

const Item = (props: Props & { path: NodePath; node: WebsiteNode }) => {
  const { file, info, template, selected, onSelect, onHover, onChange, readOnly, path, node } = props
  const { t } = useTranslation()
  const id = path[path.length - 1]
  const schema = (path.length === 1 ? info.sections : info.blocks)[node.type]
  const isSelected = selected?.join("/") === path.join("/")
  const isInside = !!selected && selected.length > path.length && startsWith(selected, path)
  const [isOpen, setIsOpen] = useState(false)
  const [target, setTarget] = useState<"before" | "after" | null>(null)
  const row = useRef<HTMLDivElement>(null)
  const allowed = schema?.blocks ?? []
  const canExpand = allowed.length > 0 || !!node.order?.length
  const isExpanded = canExpand && isOpen
  const text = Object.entries(node.settings ?? {}).find(([key, v]) => ["text", "label", "title", "value"].includes(key) && typeof v === "string" && v)?.[1] as string | undefined

  useEffect(() => {
    if (isInside) {
      setIsOpen(true)
    }
  }, [isInside, selected?.join()])

  useEffect(() => {
    if (isSelected) {
      row.current?.scrollIntoView({ block: "nearest" })
    }
  }, [isSelected])

  const canDrop = () => {
    if (dragged?.file !== file || startsWith(path, dragged.path) || (dragged.path.length === 1) !== (path.length === 1)) {
      return false
    }
    if (path.length === 1) {
      return true
    }
    const parent = findNode(template, path.slice(0, -1))!
    const types = (path.length === 2 ? info.sections : info.blocks)[parent.type]?.blocks ?? []
    return types.includes("*") || types.includes(findNode(template, dragged.path)!.type)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setTarget(null)
    if (dragged && target && canDrop()) {
      const parent = path.slice(0, -1)
      const result = moveNode(template, dragged.path, parent, siblings(template, path).indexOf(id) + (target === "after" ? 1 : 0))
      onChange(result.template)
      onSelect(result.path)
    }
  }

  return (
    <li>
      <div
        ref={row}
        draggable={!readOnly}
        onMouseEnter={() => onHover(path)}
        onDragStart={(e) => {
          dragged = { file, path }
          e.dataTransfer.effectAllowed = "move"
          e.dataTransfer.setData("text/plain", node.type)
        }}
        onDragEnd={() => (dragged = null)}
        onDragOver={(e) => {
          if (canDrop()) {
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            setTarget(e.clientY < rect.top + rect.height / 2 ? "before" : "after")
          }
        }}
        onDragLeave={() => setTarget(null)}
        onDrop={onDrop}
        style={{ paddingLeft: `${(path.length - 1) * 14 + 2}px` }}
        className={cn(
          "group relative flex h-8 cursor-grab items-center gap-0.5 rounded-lg pr-1 text-[13px]",
          isSelected ? "bg-blue-600 text-white" : "hover:bg-foreground/5",
          node.disabled && !isSelected && "opacity-50"
        )}
      >
        {target && <span className={cn("pointer-events-none absolute inset-x-1 h-0.5 rounded bg-blue-600", target === "before" ? "-top-px" : "-bottom-px")} />}
        <button
          type="button"
          className={cn("shrink-0 rounded p-1", !canExpand && "invisible")}
          aria-label={isExpanded ? t("Collapse") : t("Expand")}
          aria-expanded={isExpanded}
          onClick={() => setIsOpen(!isExpanded)}
        >
          <ChevronRight className={cn("size-3.5 transition-transform", isExpanded && "rotate-90")} />
        </button>
        <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 text-left" onClick={() => onSelect(path)} aria-current={isSelected}>
          <NodeIcon name={schema?.icon} className="size-4 shrink-0" />
          <span className="truncate">
            {node.name || t(schema?.name ?? node.type)}
            {text && <span className="italic opacity-60"> – {text.replace(/<[^>]*>/g, " ").trim()}</span>}
          </span>
        </button>
        {!readOnly && (
          <button
            type="button"
            className={cn("shrink-0 rounded p-1 group-hover:opacity-100 focus-visible:opacity-100", !node.disabled && "opacity-0")}
            aria-label={node.disabled ? t("Show") : t("Hide")}
            title={node.disabled ? t("Show") : t("Hide")}
            onClick={() => onChange(updateNode(template, path, { disabled: node.disabled ? undefined : true }))}
          >
            {node.disabled ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {isExpanded && (
        <ul>
          {node.order?.map((child) => (
            <Item key={child} {...props} path={[...path, child]} node={node.blocks![child]} />
          ))}
          {!readOnly && allowed.length > 0 && <AddBlock {...props} parent={path} allowed={allowed} />}
        </ul>
      )}
    </li>
  )
}

const AddBlock = ({ info, template, onChange, onSelect, parent, allowed }: Props & { parent: NodePath; allowed: string[] }) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const groups = usePresets(info, "blocks", allowed, true)

  return (
    <li>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger className={addClass} style={{ paddingLeft: `${parent.length * 14 + 28}px` }}>
          <CirclePlus className="size-4" /> {t("Add block")}
        </PopoverTrigger>
        <PopoverContent side="right" align="start" className="w-64 p-0">
          <Command>
            <CommandInput placeholder={t("Search blocks")} />
            <CommandList className="max-h-80">
              <CommandEmpty>{t("No results")}</CommandEmpty>
              {groups.map((group) => (
                <CommandGroup key={group.category} heading={t(group.category)}>
                  {group.items.map((item) => (
                    <CommandItem
                      key={item.key}
                      value={`${item.name} ${item.key}`}
                      onSelect={() => {
                        const result = addNode(template, parent, item.node)
                        onChange(result.template)
                        onSelect(result.path)
                        setIsOpen(false)
                      }}
                    >
                      <NodeIcon name={item.icon} className="size-4" /> {item.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </li>
  )
}
