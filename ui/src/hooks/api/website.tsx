import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import type { WebsiteChanges } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"

const invalidate = () => queryClient.invalidateQueries({ queryKey: ["website"] })

export const useWebsiteThemes = () => useQuery({ queryKey: ["website", "themes"], queryFn: () => sdk.admin.website.themes() })

/** Runs a change of the themes and refreshes them. */
export const useWebsiteMutation = <TVariables = void, TData = unknown>(mutationFn: (variables: TVariables) => Promise<TData>) =>
  useMutation({ mutationFn, onSuccess: invalidate })

export const useWebsite = (theme: string) =>
  useQuery({ queryKey: ["website", "theme", theme], queryFn: () => sdk.admin.website.info(theme), refetchOnWindowFocus: true })

export const useSaveWebsite = (theme: string) =>
  useWebsiteMutation(({ files, expected }: { files: WebsiteChanges; expected?: Record<string, string> }) => sdk.admin.website.save(theme, files, expected))

export const useWebsiteMedia = (search: string) =>
  useInfiniteQuery({
    queryKey: ["website-media", search],
    queryFn: ({ pageParam }) => sdk.admin.website.media({ search, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, _, page) => (last.hasMore ? page + 1 : undefined),
  })

const invalidateMedia = () => queryClient.invalidateQueries({ queryKey: ["website-media"] })

export const useUploadWebsiteMedia = () =>
  useMutation({ mutationFn: (file: File) => sdk.admin.website.uploadMedia(file), onSettled: invalidateMedia })

export const useDeleteWebsiteMedia = () =>
  useMutation({ mutationFn: (id: string) => sdk.admin.website.deleteMedia(id), onSettled: invalidateMedia })

export const useWebsiteVersions = (theme: string) =>
  useQuery({ queryKey: ["website", "versions", theme], queryFn: () => sdk.admin.website.versions(theme), staleTime: 0 })

export const useRestoreWebsite = (theme: string) => useWebsiteMutation((id: string) => sdk.admin.website.restore(theme, id))
