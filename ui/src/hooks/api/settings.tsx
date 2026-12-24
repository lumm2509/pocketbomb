import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { DeepPartial, Settings } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"

export const settingsQueryKey = ["settings"]

export const settingsQuery = () => ({ queryKey: settingsQueryKey, queryFn: () => sdk.admin.settings.retrieve() })

export const useSettings = () => {
  const permissions = usePermissions()
  const { data, ...rest } = useQuery({ ...settingsQuery(), enabled: permissions.can("settings") })
  return { settings: data, ...rest }
}

export const useUpdateSettings = () =>
  useMutation({
    mutationFn: (body: DeepPartial<Settings>) => sdk.admin.settings.update(body),
    onSuccess: (settings) => {
      queryClient.setQueryData(settingsQueryKey, settings)
      // the info endpoints depend on the settings
      for (const key of ["analytics", "graphql", "llm", "applications"]) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  })
