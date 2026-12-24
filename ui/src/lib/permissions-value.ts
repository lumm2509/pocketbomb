import type { Collection, CollectionAction, PermissionLevel, PermissionsValue } from "@/lib/js-sdk"
import type { Permissions } from "@/lib/permissions"

export const COLLECTION_ACTIONS: CollectionAction[] = ["list", "view", "create", "update", "delete"]

export const emptyPermissions = (): PermissionsValue => ({ collections: {}, system: {} })

export const normalizePermissions = (value?: Partial<PermissionsValue> | null): PermissionsValue => ({
  collections: structuredClone(value?.collections ?? {}),
  system: structuredClone(value?.system ?? {}),
})

/** Reports whether the current staff member holds the permission (nobody can grant what they don't have). */
export const holdsAction = (permissions: Permissions, key: string, action: CollectionAction) => {
  const granted = permissions.info?.permissions?.collections ?? {}
  return permissions.isOwner || !!granted["*"]?.includes(action) || !!granted[key]?.includes(action)
}

export const holdsLevel = (permissions: Permissions, resource: string, level: PermissionLevel) => {
  const granted = permissions.info?.permissions?.system?.[resource]
  return permissions.isOwner || granted === "write" || (level === "read" && granted === "read")
}

export const holdsAll = (permissions: Permissions, value?: PermissionsValue) =>
  Object.entries(value?.collections ?? {}).every(([key, actions]) => actions.every((a) => holdsAction(permissions, key, a))) &&
  Object.entries(value?.system ?? {}).every(([resource, level]) => !level || holdsLevel(permissions, resource, level))

/** Short descriptions of the granted permissions. */
export const permissionsSummary = (value: PermissionsValue | undefined, collections: Collection[] = [], labels: { all: string; allActions: string }) => [
  ...Object.entries(value?.collections ?? {})
    .filter(([, actions]) => actions.length)
    .map(([key, actions]) => {
      const name = key === "*" ? labels.all : (collections.find((c) => c.id === key)?.name ?? key)
      return `${name}: ${actions.length === COLLECTION_ACTIONS.length ? labels.allActions : actions.join(", ")}`
    }),
  ...Object.entries(value?.system ?? {})
    .filter(([, level]) => level)
    .map(([resource, level]) => `${resource}: ${level}`),
]

// Application scopes
// (read_x, write_x, system:read_x and system:write_x; write implies read)

export const isScopeCovered = (scope: string, scopes: string[]) =>
  scopes.includes(scope) || (/^(system:)?read_/.test(scope) && scopes.includes(scope.replace("read_", "write_")))

export const scopesToPermissions = (scopes: string[], collections: Collection[]): PermissionsValue => {
  const result = emptyPermissions()

  for (const scope of scopes) {
    const [, system, level, name] = scope.match(/^(system:)?(read|write)_(.+)$/) ?? []
    if (!name) {
      continue
    }
    if (system) {
      if (result.system[name] !== "write") {
        result.system[name] = level as PermissionLevel
      }
      continue
    }
    const collection = collections.find((c) => c.name === name && !c.system)
    if (collection) {
      const actions = level === "write" ? COLLECTION_ACTIONS : (["list", "view"] as CollectionAction[])
      result.collections[collection.id] = [...new Set([...(result.collections[collection.id] ?? []), ...actions])]
    }
  }

  return result
}

export type PermissionLimit = (kind: "collection" | "system", key: string, value: string) => boolean

/** Limits the grantable permissions to the scopes requested by an application. */
export const scopesLimit =
  (scopes: string[], collections: Collection[]): PermissionLimit =>
  (kind, key, value) => {
    if (kind === "system") {
      return isScopeCovered(`system:${value}_${key}`, scopes)
    }
    const collection = collections.find((c) => c.id === key)
    return !!collection && isScopeCovered(`${value === "list" || value === "view" ? "read" : "write"}_${collection.name}`, scopes)
  }
