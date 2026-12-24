import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { AnalyticsQuery, AnalyticsTrendsQuery, ListParams } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"

type Options = { enabled?: boolean; refetchInterval?: number }

const key = (name: string, query?: unknown) => ["analytics", name, query] as const

export const useAnalyticsInfo = () => {
  const permissions = usePermissions()
  return useQuery({ queryKey: key("info"), queryFn: () => sdk.admin.analytics.info(), enabled: permissions.can("analytics") })
}

export const useAnalyticsOverview = (query: AnalyticsQuery, options: Options = {}) =>
  useQuery({
    queryKey: key("overview", query),
    queryFn: ({ signal }) => sdk.admin.analytics.overview(query, signal),
    placeholderData: keepPreviousData,
    ...options,
  })

export const useAnalyticsTrends = (query: AnalyticsTrendsQuery, options: Options = {}) =>
  useQuery({
    queryKey: key("trends", query),
    queryFn: ({ signal }) => sdk.admin.analytics.trends(query, signal),
    placeholderData: keepPreviousData,
    ...options,
  })

export const useAnalyticsTop = (query: AnalyticsQuery & { property: string; limit?: number }, options: Options = {}) =>
  useQuery({
    queryKey: key("top", query),
    queryFn: ({ signal }) => sdk.admin.analytics.top(query, signal),
    placeholderData: keepPreviousData,
    ...options,
  })

export const useAnalyticsFunnel = (query: AnalyticsQuery & { steps: { event: string }[]; window?: number }, options: Options = {}) =>
  useQuery({
    queryKey: key("funnel", query),
    queryFn: ({ signal }) => sdk.admin.analytics.funnel(query, signal),
    placeholderData: keepPreviousData,
    ...options,
  })

export const useAnalyticsEvents = (query: AnalyticsQuery & { limit?: number; distinctIds?: string[] }, options: Options = {}) =>
  useQuery({
    queryKey: key("events", query),
    queryFn: ({ signal }) => sdk.admin.analytics.events(query, signal),
    placeholderData: keepPreviousData,
    ...options,
  })

export const useAnalyticsProperties = () =>
  useQuery({ queryKey: key("properties"), queryFn: () => sdk.admin.analytics.properties(), staleTime: 5 * 60_000 })

export const useAnalyticsPersons = (query: ListParams) =>
  useQuery({ queryKey: key("persons", query), queryFn: () => sdk.admin.analytics.persons(query), placeholderData: keepPreviousData })

export const useAnalyticsPerson = (id: string) =>
  useQuery({ queryKey: key("person", id), queryFn: () => sdk.admin.analytics.person(id), enabled: !!id })

export const useTruncateAnalytics = () =>
  useMutation({
    mutationFn: () => sdk.admin.analytics.truncate(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["analytics"] }),
  })
