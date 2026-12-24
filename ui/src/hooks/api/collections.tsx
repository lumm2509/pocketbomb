import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { sdk } from "@/lib/client"
import type { Collection } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { queryKeysFactory } from "@/lib/query-key-factory"
import { usePermissions } from "@/providers/permissions-provider"

export const collectionsQueryKeys = queryKeysFactory("collections")

export const collectionsQuery = () => ({
  queryKey: collectionsQueryKeys.lists(),
  queryFn: () => sdk.admin.collections.list(),
  staleTime: 60_000,
})

export const useCollections = () => {
  const permissions = usePermissions()
  const { data, ...rest } = useQuery({
    ...collectionsQuery(),
    enabled: permissions.hasAnyCollection,
    select: (collections) => [...collections].sort((a, b) => a.name.localeCompare(b.name)),
  })
  return { collections: data, ...rest }
}

export const useCollection = (idOrName?: string) => {
  const { collections, ...rest } = useCollections()
  const resolved = useRef<{ idOrName?: string; id?: string }>({})
  const collection =
    collections?.find((c) => c.id === idOrName || c.name === idOrName) ??
    // renamed while its page is open
    (resolved.current.idOrName === idOrName ? collections?.find((c) => c.id === resolved.current.id) : undefined)

  useEffect(() => {
    if (collection) {
      resolved.current = { idOrName, id: collection.id }
    }
  }, [idOrName, collection])

  return { collection, collections, ...rest }
}

export const useCollectionScaffolds = () =>
  useQuery({ queryKey: collectionsQueryKeys.detail("scaffolds"), queryFn: () => sdk.admin.collections.scaffolds(), staleTime: Infinity })

export const useOAuth2Providers = () =>
  useQuery({
    queryKey: collectionsQueryKeys.detail("oauth2-providers"),
    queryFn: () => sdk.admin.collections.oauth2Providers(),
    staleTime: Infinity,
  })

const invalidate = () => {
  for (const key of ["collections", "permissions", "graphql", "webhooks"]) {
    void queryClient.invalidateQueries({ queryKey: [key] })
  }
}

export const useSaveCollection = (id?: string) =>
  useMutation({
    mutationFn: (body: Partial<Collection>) => (id ? sdk.admin.collections.update(id, body) : sdk.admin.collections.create(body)),
    onSuccess: async () => {
      invalidate()
      await queryClient.invalidateQueries({ queryKey: collectionsQueryKeys.lists() })
    },
  })

export const useDeleteCollection = () =>
  useMutation({ mutationFn: (id: string) => sdk.admin.collections.delete(id), onSuccess: invalidate })

export const useTruncateCollection = () =>
  useMutation({
    mutationFn: (id: string) => sdk.admin.collections.truncate(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["records"] }),
  })

export const useImportCollections = () =>
  useMutation({
    mutationFn: ({ collections, deleteMissing }: { collections: unknown[]; deleteMissing: boolean }) =>
      sdk.admin.collections.import(collections, deleteMissing),
    onSuccess: invalidate,
  })
