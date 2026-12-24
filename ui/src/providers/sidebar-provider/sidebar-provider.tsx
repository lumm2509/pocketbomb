import { createContext, type PropsWithChildren, useContext, useMemo, useState } from "react"

const SidebarContext = createContext<{ mobile: boolean; setMobile: (open: boolean) => void } | null>(null)

/** State of the sidebar on the small screens. */
export const SidebarProvider = ({ children }: PropsWithChildren) => {
  const [mobile, setMobile] = useState(false)
  const context = useMemo(() => ({ mobile, setMobile }), [mobile])

  return <SidebarContext.Provider value={context}>{children}</SidebarContext.Provider>
}

export const useSidebar = () => {
  const context = useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider")
  }
  return context
}
