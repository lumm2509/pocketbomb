import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { ListParams } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"

export type LLMStat = {
  date: string
  group: string
  requests: number
  errors: number
  denied: number
  inputTokens: number
  outputTokens: number
  avgDurationMs: number
  p50DurationMs: number
  p95DurationMs: number
}

export type LLMTopUser = {
  authCollection: string
  authRecord: string
  ip: string
  requests: number
  errors: number
  denied: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  lastCall: string
}

export const useLLMProviders = () => useQuery({ queryKey: ["llm", "providers"], queryFn: () => sdk.admin.llm.providers() })

export const useLLMLogs = (query: ListParams) =>
  useQuery({ queryKey: ["llm", "logs", query], queryFn: () => sdk.admin.llm.logs(query), placeholderData: keepPreviousData })

export const useLLMLog = (id: string) => useQuery({ queryKey: ["llm", "log", id], queryFn: () => sdk.admin.llm.log(id) })

export const useLLMStats = (query: { filter?: string; interval?: string; groupBy?: string }) =>
  useQuery({
    queryKey: ["llm", "stats", query],
    queryFn: () => sdk.admin.llm.stats(query) as Promise<LLMStat[]>,
    placeholderData: keepPreviousData,
  })

export const useLLMTopUsers = (query: { filter?: string; by?: string; sort?: string; limit?: number }) =>
  useQuery({
    queryKey: ["llm", "top-users", query],
    queryFn: () => sdk.admin.llm.topUsers(query) as Promise<LLMTopUser[]>,
    placeholderData: keepPreviousData,
  })

export const useTruncateLLMLogs = () =>
  useMutation({ mutationFn: () => sdk.admin.llm.truncateLogs(), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["llm"] }) })
