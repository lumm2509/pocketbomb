import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { PermissionsValue, RecordModel } from "@/lib/js-sdk"
import { OAUTH2_CLIENTS } from "@/lib/oauth2"
import { queryClient } from "@/lib/query-client"

const queryKey = ["oauth2-clients"]
const invalidate = () => queryClient.invalidateQueries({ queryKey })

export const useOAuth2Clients = () =>
  useQuery({ queryKey: [...queryKey, "list"], queryFn: () => sdk.admin.records(OAUTH2_CLIENTS).listAll({ sort: "name,created" }) })

export const useOAuth2Client = (id: string) =>
  useQuery({ queryKey: [...queryKey, "detail", id], queryFn: () => sdk.admin.records(OAUTH2_CLIENTS).retrieve(id) })

export const useSaveOAuth2Client = (id?: string) =>
  useMutation<RecordModel, Error, Record<string, unknown>>({
    mutationFn: (body) => (id ? sdk.admin.records(OAUTH2_CLIENTS).update(id, body) : sdk.admin.records(OAUTH2_CLIENTS).create(body)),
    onSuccess: invalidate,
  })

export const useDeleteOAuth2Client = () =>
  useMutation({ mutationFn: (id: string) => sdk.admin.records(OAUTH2_CLIENTS).delete(id), onSuccess: invalidate })

export const useRotateClientSecret = (id: string) =>
  useMutation({ mutationFn: () => sdk.admin.oauth2Clients.rotateSecret(id) as Promise<{ clientId: string; clientSecret: string }>, onSuccess: invalidate })

export type APIKey = {
  id: string
  name: string
  kind: "public" | "private"
  buyerContext: string
  tokenPrefix: string
  token: string
  permissions: PermissionsValue
  allowedOrigins: string[]
  disabled: boolean
  expired: boolean
  expiresAt: string
  lastUsedAt: string
  created: string
}

export const useAPIKeys = (clientId: string) =>
  useQuery({ queryKey: [...queryKey, "keys", clientId], queryFn: () => sdk.admin.oauth2Clients.apiKeys(clientId).list() as Promise<APIKey[]> })

/** Runs a change of the API keys of a client and refreshes them. */
export const useAPIKeysMutation = <TVariables = void,>(
  clientId: string,
  mutationFn: (api: ReturnType<typeof sdk.admin.oauth2Clients.apiKeys>, variables: TVariables) => Promise<any>
) => useMutation({ mutationFn: (variables: TVariables) => mutationFn(sdk.admin.oauth2Clients.apiKeys(clientId), variables), onSuccess: invalidate })
