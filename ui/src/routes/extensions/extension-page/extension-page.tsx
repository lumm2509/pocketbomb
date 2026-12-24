import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { EmptyState } from "@/components/common/empty-state"
import { SingleColumnPage } from "@/components/layout/pages"
import type { DashboardExtension } from "@/dashboard-app/types"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import { useExtensions } from "@/providers/extension-provider"

/** Page of an UI extension registered with window.PocketBomb.register(). */
export const ExtensionPage = () => {
  const { t } = useTranslation()
  const { name } = useParams()
  const extension = useExtensions().find((e) => e.name === name)

  if (!extension) {
    return <EmptyState title={t("The extension isn't available")} />
  }

  return (
    <SingleColumnPage title={extension.label}>
      <ExtensionHost key={extension.name} extension={extension} />
    </SingleColumnPage>
  )
}

const ExtensionHost = ({ extension }: { extension: DashboardExtension }) => {
  const { "*": path = "" } = useParams()
  const navigate = useNavigate()
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // a new element for each mount so that the extension could freely manage it
    const element = document.createElement("div")
    container.current!.append(element)

    let unmount: void | (() => void)
    try {
      unmount = extension.mount(element, {
        path,
        fetch: (url, options) => sdk.client.fetch(url, options),
        navigate: (to) => void navigate(to),
        toast: { success: (message) => toast.success(message), error: (message) => toast.error(message) },
      })
    } catch (error) {
      toastError(error)
    }

    return () => {
      unmount?.()
      element.remove()
    }
  }, [extension, path, navigate])

  return <div ref={container} />
}
