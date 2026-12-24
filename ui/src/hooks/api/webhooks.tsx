import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { ListParams, RecordModel } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"

export const WEBHOOKS = "_webhooks"

export const useWebhooks = () =>
  useQuery({
    queryKey: ["webhooks", "list"],
    queryFn: () => sdk.admin.records(WEBHOOKS).listAll({ sort: "name,created", expand: "client" }),
  })

export const useWebhookTopics = () =>
  useQuery({ queryKey: ["webhooks", "topics"], queryFn: () => sdk.admin.webhooks.topics(), staleTime: 5 * 60_000 })

const invalidate = () => queryClient.invalidateQueries({ queryKey: ["webhooks"] })

export const useSaveWebhook = (id?: string) =>
  useMutation<RecordModel, Error, Record<string, unknown>>({
    mutationFn: (body) => (id ? sdk.admin.records(WEBHOOKS).update(id, body) : sdk.admin.records(WEBHOOKS).create(body)),
    onSuccess: invalidate,
  })

export const useDeleteWebhook = () =>
  useMutation({ mutationFn: (id: string) => sdk.admin.records(WEBHOOKS).delete(id), onSuccess: invalidate })

export const useTestWebhook = (id: string) =>
  useMutation({ mutationFn: (topic?: string) => sdk.admin.webhooks.test(id, topic), onSettled: invalidate })

export const useDeliveries = (query: ListParams) =>
  useQuery({
    queryKey: ["webhooks", "deliveries", query],
    queryFn: () => sdk.admin.webhooks.deliveries(query),
    placeholderData: keepPreviousData,
  })

const queued = ["pending", "retrying"]

export const useDelivery = (id: string) =>
  useQuery({
    queryKey: ["webhooks", "delivery", id],
    queryFn: () => sdk.admin.webhooks.delivery(id),
    refetchInterval: ({ state }) => (queued.includes(state.data?.status) ? 3000 : false),
  })

export const useDeliveriesStats = (query: { filter?: string; interval?: string; groupBy?: string }) =>
  useQuery({
    queryKey: ["webhooks", "stats", query],
    queryFn: () => sdk.admin.webhooks.deliveriesStats(query),
    placeholderData: keepPreviousData,
  })

export const useRedeliver = () => useMutation({ mutationFn: (id: string) => sdk.admin.webhooks.redeliver(id), onSettled: invalidate })

export const useTruncateDeliveries = () => useMutation({ mutationFn: () => sdk.admin.webhooks.truncateDeliveries(), onSuccess: invalidate })
