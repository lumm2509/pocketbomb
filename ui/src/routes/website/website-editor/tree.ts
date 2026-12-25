import type { WebsiteInfo, WebsiteNode, WebsitePreset, WebsiteSchema, WebsiteTemplate } from "@/lib/js-sdk"

/** Location of a section (a single id) or of a nested block. */
export type NodePath = string[]

type Parent = { nodes: Record<string, WebsiteNode>; order: string[] }

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** Returns the (mutable) children of a template or node. */
const childrenOf = (template: WebsiteTemplate, path: NodePath): Parent => {
  template.sections ??= {}
  template.order ??= []
  let current: Parent = { nodes: template.sections, order: template.order }
  for (const id of path) {
    const node = current.nodes[id]
    node.blocks ??= {}
    node.order ??= []
    current = { nodes: node.blocks, order: node.order }
  }
  return current
}

export const findNode = (template: WebsiteTemplate | undefined, path: NodePath): WebsiteNode | undefined => {
  let nodes = template?.sections
  let node: WebsiteNode | undefined
  for (const id of path) {
    node = nodes?.[id]
    nodes = node?.blocks
  }
  return node
}

const allIds = (nodes: Record<string, WebsiteNode> | undefined, result = new Set<string>()) => {
  for (const [id, node] of Object.entries(nodes ?? {})) {
    result.add(id)
    allIds(node.blocks, result)
  }
  return result
}

/** The ids are unique in the whole file because the preview finds the clicked blocks by their id. */
const newId = (type: string, used: Set<string>) => {
  let id: string
  do {
    id = `${type.slice(0, 40)}-${Math.random().toString(36).slice(2, 8)}`
  } while (used.has(id))
  used.add(id)
  return id
}

const withNewIds = (node: WebsiteNode, used: Set<string>): WebsiteNode => {
  const blocks: Record<string, WebsiteNode> = {}
  const order = (node.order ?? []).map((old) => {
    const block = node.blocks![old]
    const id = newId(block.type, used)
    blocks[id] = withNewIds(block, used)
    return id
  })
  return order.length ? { ...node, blocks, order } : { ...node, blocks: undefined, order: undefined }
}

/** Finds the path of a block by its id. */
export const findPath = (template: WebsiteTemplate | undefined, section: string, block: string): NodePath | undefined => {
  if (!template?.sections?.[section]) {
    return undefined
  }
  const search = (node: WebsiteNode, path: NodePath): NodePath | undefined => {
    for (const [id, child] of Object.entries(node.blocks ?? {})) {
      const found = id === block ? [...path, id] : search(child, [...path, id])
      if (found) {
        return found
      }
    }
  }
  return (block && search(template.sections[section], [section])) || [section]
}

export const addNode = (template: WebsiteTemplate, parent: NodePath, node: WebsiteNode, index?: number) => {
  const next = clone(template)
  const used = allIds(next.sections)
  const id = newId(node.type, used)
  const { nodes, order } = childrenOf(next, parent)
  nodes[id] = withNewIds(clone(node), used)
  order.splice(index ?? order.length, 0, id)
  return { template: next, path: [...parent, id] }
}

export const duplicateNode = (template: WebsiteTemplate, path: NodePath) => {
  const next = clone(template)
  const used = allIds(next.sections)
  const parent = path.slice(0, -1)
  const { nodes, order } = childrenOf(next, parent)
  const source = path[path.length - 1]
  const id = newId(nodes[source].type, used)
  nodes[id] = withNewIds(clone(nodes[source]), used)
  order.splice(order.indexOf(source) + 1, 0, id)
  return { template: next, path: [...parent, id] }
}

export const removeNode = (template: WebsiteTemplate, path: NodePath) => {
  const next = clone(template)
  const { nodes, order } = childrenOf(next, path.slice(0, -1))
  const id = path[path.length - 1]
  delete nodes[id]
  order.splice(order.indexOf(id), 1)
  return next
}

export const updateNode = (template: WebsiteTemplate, path: NodePath, change: Partial<WebsiteNode>) => {
  const next = clone(template)
  Object.assign(findNode(next, path)!, change)
  return next
}

/** Moves a node to another position of the same or of another parent. */
export const moveNode = (template: WebsiteTemplate, path: NodePath, parent: NodePath, index: number) => {
  const next = clone(template)
  const id = path[path.length - 1]
  const from = childrenOf(next, path.slice(0, -1))
  const to = childrenOf(next, parent)
  const node = from.nodes[id]
  const old = from.order.indexOf(id)

  from.order.splice(old, 1)
  delete from.nodes[id]
  to.nodes[id] = node
  to.order.splice(from.order === to.order && old < index ? index - 1 : index, 0, id)

  return { template: next, path: [...parent, id] }
}

export const siblings = (template: WebsiteTemplate, path: NodePath) =>
  (path.length > 1 ? findNode(template, path.slice(0, -1))?.order : template.order) ?? []

/** Collection whose record fields are available as {field} in a node (if any). */
export const recordCollection = (info: WebsiteInfo, template: WebsiteTemplate, path: NodePath): string | undefined => {
  for (let i = path.length - 1; i > 0; i--) {
    const node = findNode(template, path.slice(0, i))
    const schema = node && (i === 1 ? info.sections : info.blocks)[node.type]
    if (node && schema?.repeat) {
      return (node.settings?.[schema.repeat] as { collection?: string } | undefined)?.collection || undefined
    }
  }
  return template.source?.collection
}

/** Creates the node of a preset with its texts in the language of the dashboard. */
export const fromPreset = (info: WebsiteInfo, kind: "sections" | "blocks", type: string, preset: WebsitePreset | undefined, translate: (text: string) => string): WebsiteNode => {
  const localize = (node: WebsiteNode, schema: WebsiteSchema | undefined): WebsiteNode => ({
    ...node,
    settings:
      node.settings &&
      Object.fromEntries(
        Object.entries(node.settings).map(([id, value]) => {
          const settingType = schema?.settings.find((s) => s.id === id)?.type
          if (typeof value !== "string" || !value) {
            return [id, value]
          }
          if (settingType === "richtext") {
            return [id, value.replace(/>([^<>{}]+)</g, (_, text: string) => `>${translate(text)}<`)]
          }
          // the lowercase words are identifiers, e.g. a collection field
          return [id, (settingType === "text" || settingType === "textarea") && !/^[a-z_]+$/.test(value) ? translate(value) : value]
        })
      ),
    blocks: node.blocks && Object.fromEntries(Object.entries(node.blocks).map(([id, block]) => [id, localize(block, info.blocks[block.type])])),
  })

  const schema = info[kind][type]
  const name = preset && preset.name !== schema?.name ? translate(preset.name) : undefined

  return localize({ type, name, settings: preset?.settings, blocks: preset?.blocks, order: preset?.order }, schema)
}
