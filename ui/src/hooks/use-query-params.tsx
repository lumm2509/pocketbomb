import { useCallback } from "react"
import { useSearchParams } from "react-router-dom"

/** Reads and updates the (optionally prefixed) url search params. */
export const useQueryParams = <T extends string>(keys: readonly T[], prefix = "") => {
  const [searchParams, setSearchParams] = useSearchParams()
  const name = (key: string) => (prefix ? `${prefix}_${key}` : key)

  const params = Object.fromEntries(keys.map((key) => [key, searchParams.get(name(key)) ?? undefined])) as Record<
    T,
    string | undefined
  >

  const setParams = useCallback(
    (update: Partial<Record<T, string | number | null | undefined>>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(update)) {
            const param = prefix ? `${prefix}_${key}` : key
            if (value === undefined || value === null || value === "") {
              next.delete(param)
            } else {
              next.set(param, String(value))
            }
          }
          return next
        },
        { replace: true }
      )
    },
    [setSearchParams, prefix]
  )

  return [params, setParams] as const
}
