import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation, useParams, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationExtensions } from "@/hooks/api/applications"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { ApplicationExtension } from "@/lib/js-sdk"

import { ApplicationIcon } from "../common/application-icon"

const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"
const FRAME_NAME = "pb-application-frame"
const SOURCE = "detcord"
const RELOAD_KEY = "pbApplicationFrameReload"

type FrameModal = { id?: string; title?: string; message?: string }

const withoutToken = (search: string) => {
  const query = new URLSearchParams(search)
  query.delete("id_token")
  return query.toString()
}

const frameHash = (handle: string, extension: string, record: string, path: string) => {
  const url = new URL(path, "http://x")
  const query = new URLSearchParams({ extension })
  if (record) {
    query.set("recordId", record)
  }
  const search = withoutToken(url.search)
  if (search) {
    query.set("q", search)
  }
  return `#/apps/${encodeURIComponent(handle)}${url.pathname}?${query}`
}

/** Page of an application extension. */
export const ApplicationFrame = () => {
  const { t } = useTranslation()
  const { handle = "" } = useParams()
  const [params] = useSearchParams()
  const { data: extensions, isLoading, error } = useApplicationExtensions()

  if (error) {
    throw error
  }
  if (isLoading) {
    return <Skeleton className="h-96" />
  }

  const recordId = params.get("recordId") ?? ""
  const own = extensions?.filter((e) => e.applicationHandle === handle) ?? []
  const extension = own.find((e) => e.handle === params.get("extension")) ?? own.find((e) => e.type === "dashboard.navigation")

  if (!extension) {
    return <Callout variant="warning">{t("This app page isn't available.")}</Callout>
  }

  return <Frame key={`${extension.installationId}/${extension.handle}/${recordId}`} extension={extension} recordId={recordId} />
}

/**
 * Loads the application in a sandboxed iframe (by posting a launch token to it) and
 * talks to it with postMessage: session tokens, navigation, toasts, modals, title and height.
 */
const Frame = ({ extension, recordId }: { extension: ApplicationExtension; recordId: string }) => {
  const { t } = useTranslation()
  const { "*": subpath = "" } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()

  const frame = useRef<HTMLIFrameElement>(null)
  const origin = useRef("")
  const [title, setTitle] = useState(extension.label)
  const [height, setHeight] = useState(0)
  const [isReady, setIsReady] = useState(false)
  const [isEnded, setIsEnded] = useState(false)
  const [error, setError] = useState("")
  const [modal, setModal] = useState<FrameModal | null>(null)

  const search = withoutToken(params.get("q") ?? "")
  const path = subpath ? `/${subpath}${search ? `?${search}` : ""}` : ""
  const lastPath = useRef(path)

  useDocumentTitle(title)

  const post = (message: Record<string, unknown>) => {
    if (origin.current) {
      frame.current?.contentWindow?.postMessage({ source: SOURCE, ...message }, origin.current)
    }
  }

  // a navigation that didn't come from the application (e.g. back and forward)
  useEffect(() => {
    if (path !== lastPath.current) {
      lastPath.current = path
      post({ type: "navigation.navigate", payload: { path: path || "/" } })
    }
  }, [path, location.key])

  useEffect(() => {
    let isActive = true

    const launch = async () => {
      const result: { url: string; launchToken: string } = await sdk.admin.applications.launch(extension.installationId, {
        extension: extension.handle,
        recordId,
      })
      if (!isActive) {
        return
      }

      const url = new URL(result.url)
      // the same origin would escape the sandbox (also refused by the server)
      if (url.origin === window.location.origin) {
        throw new Error(t("The app can't have the same origin as the dashboard."))
      }
      origin.current = url.origin

      let target = result.url
      if (lastPath.current) {
        const candidate = new URL(lastPath.current, url.origin)
        if (candidate.origin === url.origin) {
          target = candidate.href
        }
      }

      const form = document.createElement("form")
      form.method = "POST"
      form.action = target
      form.target = FRAME_NAME
      form.hidden = true
      const input = document.createElement("input")
      input.type = "hidden"
      input.name = "launch_token"
      input.value = result.launchToken
      form.append(input)
      document.body.append(form)
      form.submit()
      form.remove()
    }

    const sendToken = async (id: unknown) => {
      try {
        const { sessionToken, expiresIn } = await sdk.admin.applications.sessionToken(extension.installationId, {
          extension: extension.handle,
          recordId,
        })
        post({ type: "response", id, result: { token: sessionToken, expiresIn } })
      } catch (err) {
        post({ type: "response", id, error: errorText(err) })
      }
    }

    const onMessage = (e: MessageEvent) => {
      if (!origin.current || e.source !== frame.current?.contentWindow || e.origin !== origin.current || e.data?.source !== SOURCE) {
        return
      }
      const { type, id, payload } = e.data

      switch (type) {
        case "hello":
          post({
            type: "init",
            payload: {
              handle: extension.applicationHandle,
              extension: extension.handle,
              record: extension.collection && recordId ? { collection: extension.collection, id: recordId } : null,
            },
          })
          setIsReady(true)
          break
        case "idToken":
          void sendToken(id)
          break
        case "navigation.changed": {
          const next = String(payload?.path || "")
          if (next.startsWith("/") && !next.startsWith("//") && next !== lastPath.current) {
            // the iframe navigations are already part of the browser history
            lastPath.current = next
            window.history.replaceState(window.history.state, "", frameHash(extension.applicationHandle, extension.handle, recordId, next))
          }
          break
        }
        case "session.ended":
          setIsEnded(true)
          break
        case "toast.show":
          toast[payload?.isError ? "error" : "success"](String(payload?.message || ""))
          break
        case "modal.open":
          setModal({ id: payload?.id, title: String(payload?.title || extension.label), message: String(payload?.message || "") })
          break
        case "modal.close":
          setModal(null)
          break
        case "titleBar.set":
          setTitle(String(payload?.title || extension.label))
          break
        case "resize":
          setHeight(Math.max(0, parseInt(payload?.height, 10) || 0))
          break
      }
    }

    // the policy of the loaded page doesn't allow a just installed application yet
    const onViolation = (e: SecurityPolicyViolationEvent) => {
      if (e.effectiveDirective !== "frame-src" || !origin.current || !e.blockedURI?.startsWith(origin.current)) {
        return
      }
      if (sessionStorage.getItem(RELOAD_KEY) === origin.current) {
        setError(t("The security policy of the dashboard doesn't allow this app."))
        return
      }
      sessionStorage.setItem(RELOAD_KEY, origin.current)
      window.location.reload()
    }

    window.addEventListener("message", onMessage)
    document.addEventListener("securitypolicyviolation", onViolation)
    launch().catch((err) => isActive && setError(errorText(err)))

    return () => {
      isActive = false
      window.removeEventListener("message", onMessage)
      document.removeEventListener("securitypolicyviolation", onViolation)
    }
    // the frame is remounted when the extension or the record changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const closeModal = () => {
    post({ type: "modal.closed", payload: { id: modal?.id } })
    setModal(null)
  }

  return (
    <div className="-m-4 flex min-h-[calc(100vh-56px)] flex-col md:-m-6">
      <header className="bg-card flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <ApplicationIcon url={extension.iconURL} className="size-6 rounded-md" />
        <h1 className="font-semibold">{title}</h1>
      </header>
      {error && (
        <div className="p-4">
          <Callout variant="critical">{error}</Callout>
        </div>
      )}
      {isEnded && (
        <div className="p-4">
          <Callout variant="warning">
            <div className="flex items-center justify-between gap-2">
              {t("The session of the app has ended.")}
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                {t("Reload")}
              </Button>
            </div>
          </Callout>
        </div>
      )}
      <div className="relative flex flex-1 flex-col">
        {!isReady && !error && <Skeleton className="absolute inset-x-0 top-0 h-1 rounded-none" />}
        {!error && (
          <iframe
            ref={frame}
            name={FRAME_NAME}
            title={extension.label}
            sandbox={SANDBOX}
            referrerPolicy="no-referrer"
            className="w-full flex-1"
            style={height ? { height, flex: "none" } : undefined}
          />
        )}
      </div>
      {modal && (
        <Dialog open onOpenChange={(open) => !open && closeModal()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{modal.title}</DialogTitle>
              <DialogDescription className="whitespace-pre-line">{modal.message}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={closeModal}>{t("Close")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
