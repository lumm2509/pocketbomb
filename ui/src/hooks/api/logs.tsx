import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { ListParams } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"

export const useLogs = (query: ListParams) =>
  useQuery({ queryKey: ["logs", "list", query], queryFn: () => sdk.admin.logs.list(query), placeholderData: keepPreviousData })

export const useLog = (id: string) => useQuery({ queryKey: ["logs", "detail", id], queryFn: () => sdk.admin.logs.retrieve(id) })

export const useLogStats = (filter: string) =>
  useQuery({ queryKey: ["logs", "stats", filter], queryFn: () => sdk.admin.logs.stats({ filter }), placeholderData: keepPreviousData })

export const useTruncateLogs = () =>
  useMutation({ mutationFn: () => sdk.admin.logs.truncate(), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["logs"] }) })
