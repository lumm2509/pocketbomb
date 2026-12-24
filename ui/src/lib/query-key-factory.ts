export type QueryKeys = ReturnType<typeof queryKeysFactory>

/** Returns the standard query keys of a resource. */
export const queryKeysFactory = (key: string) => {
  const keys = {
    all: [key] as const,
    lists: () => [...keys.all, "list"] as const,
    list: (query?: unknown) => [...keys.lists(), ...(query === undefined ? [] : [{ query }])] as const,
    details: () => [...keys.all, "detail"] as const,
    detail: (id: string, query?: unknown) => [...keys.details(), id, ...(query === undefined ? [] : [{ query }])] as const,
  }

  return keys
}
