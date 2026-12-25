import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"
import { queryClient } from "@/lib/query-client"

const queryKey = ["agent-tokens"]
const onSuccess = () => queryClient.invalidateQueries({ queryKey })

export const useAgentTokens = () => useQuery({ queryKey, queryFn: () => sdk.admin.agentTokens.list() })

export const useCreateAgentToken = () =>
  useMutation({ mutationFn: (body: { name: string; scopes: string[]; expiresIn: number }) => sdk.admin.agentTokens.create(body), onSuccess })

export const useDeleteAgentToken = () => useMutation({ mutationFn: (id: string) => sdk.admin.agentTokens.delete(id), onSuccess })
