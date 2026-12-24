import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from "react"

import { Search } from "@/components/search"

const SearchContext = createContext<{ open: boolean; setOpen: (open: boolean) => void } | null>(null)

export const SearchProvider = ({ children }: PropsWithChildren) => {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  const context = useMemo(() => ({ open, setOpen }), [open])

  return (
    <SearchContext.Provider value={context}>
      {children}
      <Search />
    </SearchContext.Provider>
  )
}

export const useSearch = () => {
  const context = useContext(SearchContext)
  if (!context) {
    throw new Error("useSearch must be used within a SearchProvider")
  }
  return context
}
