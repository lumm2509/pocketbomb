import { useQuery } from "@tanstack/react-query"

import { sdk } from "@/lib/client"

export type GraphQLCollection = {
  collectionId: string
  collectionName: string
  included: boolean
  reason?: string
  typeName: string
  singularField: string
  pluralField: string
  uniqueArgs: string[]
  sortFields: string[]
  fields: { name: string; field: string; type?: string; reason?: string }[]
}

export type GraphQLInfo = {
  enabled: boolean
  limits: Record<string, number>
  collections: GraphQLCollection[]
}

export const useGraphQLInfo = () =>
  useQuery<GraphQLInfo>({ queryKey: ["graphql", "collections"], queryFn: () => sdk.admin.graphql.collections() })
