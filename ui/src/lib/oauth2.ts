import type { Collection, Settings } from "@/lib/js-sdk"

export const BUILTIN_SCOPES = ["openid", "email", "profile", "offline_access"]
export const OAUTH2_CLIENTS = "_oauth2Clients"
export const OAUTH2_CONSENTS = "_oauth2Consents"
export const AUTH_SESSIONS = "_authSessions"

export const issuerURL = (settings: Settings | undefined, collection: string) =>
  `${(settings?.meta.appURL || window.location.origin).replace(/\/+$/, "")}/oauth2/${encodeURIComponent(collection)}`

export const discoveryURL = (settings: Settings | undefined, collection: string) =>
  `${issuerURL(settings, collection)}/.well-known/openid-configuration`

/** All scopes that could be granted by an auth collection. */
export const allowedScopes = (collection: Collection | undefined, collections: Collection[] = []) => [
  ...new Set([
    ...BUILTIN_SCOPES,
    ...((collection?.oauth2Server?.scopes as string[]) ?? []),
    ...collections.filter((c) => !c.system).flatMap((c) => (c.type === "view" ? [`read_${c.name}`] : [`read_${c.name}`, `write_${c.name}`])),
  ]),
]
