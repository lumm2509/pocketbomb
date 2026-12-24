import { type PropsWithChildren, useCallback, useMemo } from "react"
import { useLocation, useNavigate } from "react-router-dom"

import { RouteModalContext } from "./route-modal-context"

/** Returns the parent path with the search params of the page behind the modal. */
export const useModalReturnPath = (prev: string) => {
  const { search } = useLocation()
  return prev.includes("?") ? prev : prev + search
}

export const RouteModalProvider = ({ prev, children }: PropsWithChildren<{ prev: string }>) => {
  const navigate = useNavigate()

  const handleSuccess = useCallback(
    (path?: string) => {
      void navigate(path || prev, { replace: true, relative: "route", state: { isSubmitSuccessful: true } })
    },
    [navigate, prev]
  )
  const value = useMemo(() => ({ handleSuccess }), [handleSuccess])

  return <RouteModalContext.Provider value={value}>{children}</RouteModalContext.Provider>
}
