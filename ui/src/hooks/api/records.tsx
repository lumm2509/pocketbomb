import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { ListParams } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"

export const recordsQueryKeys = {
  all: (collection: string) => ["records", collection] as const,
  list: (collection: string, query: ListParams) => ["records", collection, "list", query] as const,
  detail: (collection: string, id: string, query?: unknown) => ["records", collection, "detail", id, query] as const,
}

export const useRecords = (collection: string, query: ListParams, enabled = true) =>
  useQuery({
    queryKey: recordsQueryKeys.list(collection, query),
    queryFn: () => sdk.admin.records(collection).list(query),
    enabled: enabled && !!collection,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === collection ? keepPreviousData(previous) : undefined,
  })

export const useRecord = (collection: string, id?: string, query?: Pick<ListParams, "expand" | "fields">) =>
  useQuery({
    queryKey: recordsQueryKeys.detail(collection, id ?? "", query),
    queryFn: () => sdk.admin.records(collection).retrieve(id!, query),
    enabled: !!id && !!collection,
    // always start from the latest data to prevent overwriting newer changes
    staleTime: 0,
  })

const invalidate = (collection: string) => queryClient.invalidateQueries({ queryKey: recordsQueryKeys.all(collection) })

export const useSaveRecord = (collection: string, id?: string) =>
  useMutation({
    mutationFn: (body: FormData | Record<string, unknown>) =>
      id ? sdk.admin.records(collection).update(id, body) : sdk.admin.records(collection).create(body),
    onSuccess: () => invalidate(collection),
  })

export const useDeleteRecords = (collection: string) =>
  useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        await sdk.admin.records(collection).delete(id)
      }
    },
    onSettled: () => invalidate(collection),
  })

/** Returns a short lived token to access the protected files. */
export const useFileToken = (enabled = true) =>
  useQuery({
    queryKey: ["file-token"],
    queryFn: () => sdk.admin.files.token(),
    staleTime: 90_000,
    refetchInterval: 90_000,
    enabled,
  }).data
