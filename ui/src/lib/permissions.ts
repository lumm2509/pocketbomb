import type { Collection, CollectionAction, PermissionLevel, PermissionsInfo } from "@/lib/js-sdk"

export type Permission = "owner" | "any-collection" | string | { resource: string; level: PermissionLevel }

/**
 * Checks of the current staff member permissions.
 *
 * They are used only to hide the UI elements that the staff member can't use (the server stays the authority).
 */
export class Permissions {
  constructor(readonly info?: PermissionsInfo) {}

  get isOwner() {
    return !!this.info?.owner
  }

  get hasAnyCollection() {
    return this.isOwner || !!this.info?.collections?.length
  }

  can(resource: string, level: PermissionLevel = "read") {
    if (!this.info) {
      return false
    }
    if (this.info.owner) {
      return true
    }

    const registered = this.info.registry?.resources.find((r) => r.name === resource)
    if (!registered || registered.ownerOnlyLevels?.includes(level)) {
      return false
    }

    const granted = this.info.permissions?.system?.[resource]

    return granted === "write" || (level === "read" && granted === "read")
  }

  canCollection(collection: Pick<Collection, "id" | "name" | "system"> | undefined, action: CollectionAction) {
    if (!this.info || !collection) {
      return false
    }
    if (this.info.owner) {
      return true
    }
    if (collection.system) {
      const resource = this.info.registry?.systemCollections?.[collection.name]
      return !!resource && this.can(resource, action === "list" || action === "view" ? "read" : "write")
    }

    const collections = this.info.permissions?.collections ?? {}

    return !!(collections[collection.id]?.includes(action) || collections["*"]?.includes(action))
  }

  /** Checks a route or menu item permission, e.g. "logs", "logs:write", "owner" or "any-collection". */
  check(permission?: string) {
    if (!permission) {
      return true
    }
    if (permission === "owner") {
      return this.isOwner
    }
    if (permission === "any-collection") {
      return this.hasAnyCollection
    }
    const [resource, level] = permission.split(":")
    return this.can(resource, (level as PermissionLevel) || "read")
  }
}
