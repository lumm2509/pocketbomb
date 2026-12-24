import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"

export const useApplications = () =>
  useQuery({ queryKey: ["applications", "list"], queryFn: () => sdk.admin.applications.list() })

export const useApplicationCatalog = (enabled = true) =>
  useQuery({ queryKey: ["applications", "catalog"], queryFn: () => sdk.admin.applications.catalog(), enabled })

export const useRefreshCatalog = () =>
  useMutation({
    mutationFn: () => sdk.admin.applications.catalog(true),
    onSuccess: (data) => queryClient.setQueryData(["applications", "catalog"], data),
  })

/** Dashboard extensions of the installed applications. */
export const useApplicationExtensions = () => {
  const permissions = usePermissions()
  return useQuery({
    queryKey: ["applications", "extensions"],
    queryFn: () => sdk.admin.applications.extensions(),
    enabled: permissions.can("applications"),
    staleTime: 60_000,
  })
}

/** Mutation that refreshes all applications data on success. */
export const useApplicationMutation = <TVariables = void, TData = unknown>(mutationFn: (variables: TVariables) => Promise<TData>) =>
  useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["applications"] }) })
