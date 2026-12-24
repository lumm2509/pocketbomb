import { QueryClient } from "@tanstack/react-query"

import { isFetchError } from "@/lib/js-sdk"

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      retry: (count, error) => count < 2 && (!isFetchError(error) || error.status === 0 || error.status >= 500),
    },
  },
})
