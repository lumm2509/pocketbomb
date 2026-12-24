import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { PermissionsValue } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { queryKeysFactory } from "@/lib/query-key-factory"

export const rolesQueryKeys = queryKeysFactory("roles")
export const permissionsQueryKey = ["permissions", "me"]

export const useMyPermissions = () =>
  useQuery({ queryKey: permissionsQueryKey, queryFn: () => sdk.admin.roles.me(), staleTime: 5 * 60_000 })

export const useRoles = (enabled = true) => {
  const { data, ...rest } = useQuery({ queryKey: rolesQueryKeys.list(), queryFn: () => sdk.admin.roles.list(), enabled })
  return { roles: data?.items, resources: data?.resources, ...rest }
}

type RoleInput = { name: string; description: string; permissions: PermissionsValue }

const invalidate = () => {
  void queryClient.invalidateQueries({ queryKey: rolesQueryKeys.all })
  void queryClient.invalidateQueries({ queryKey: permissionsQueryKey })
}

export const useSaveRole = (id?: string) =>
  useMutation({
    mutationFn: (body: RoleInput) => (id ? sdk.admin.records("_roles").update(id, body) : sdk.admin.records("_roles").create(body)),
    onSuccess: invalidate,
  })

export const useDeleteRole = () =>
  useMutation({ mutationFn: (id: string) => sdk.admin.records("_roles").delete(id), onSuccess: invalidate })

export const useRoleAssignments = (collection: string, record: string, enabled = true) =>
  useQuery({
    queryKey: rolesQueryKeys.detail(`${collection}/${record}`),
    queryFn: () => sdk.admin.roles.assignments(collection, record),
    enabled,
  })

export const useSetRoleAssignments = (collection: string, record: string) =>
  useMutation({ mutationFn: (roles: string[]) => sdk.admin.roles.setAssignments(collection, record, roles), onSuccess: invalidate })
