import { useEffect, useReducer } from "react"
import { createHashRouter, RouterProvider } from "react-router-dom"
import { toast } from "sonner"

import { sdk } from "@/lib/client"
import { queryClient } from "@/lib/query-client"
import { Providers } from "@/providers"

import { getRouteMap } from "./routes/get-route.map"
import type { DashboardExtension } from "./types"

declare global {
  interface Window {
    PocketBomb?: { register: (extension: DashboardExtension) => void }
  }
}

export class DashboardApp {
  private extensions: DashboardExtension[] = []
  private listeners = new Set<() => void>()
  private router?: ReturnType<typeof createHashRouter>
  /** Error of the last failed sign in. */
  static authError = ""

  constructor() {
    window.PocketBomb = { register: this.register }
  }

  getExtensions = () => this.extensions

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private register = (extension: DashboardExtension) => {
    if (!extension?.name || !/^[\w-]+$/.test(extension.name) || !extension.label || typeof extension.mount !== "function") {
      throw new Error("The dashboard extension must have a valid name, label and mount function.")
    }
    this.extensions = [...this.extensions.filter((e) => e.name !== extension.name), extension]
    this.listeners.forEach((listener) => listener())
  }

  /** Loads the scripts of the UI extensions registered on the server. */
  private loadExtensions() {
    const script = document.createElement("script")
    script.src = "./extensions.js"
    script.type = "module" // it uses top-level await
    script.onerror = () => console.warn("Failed to load the UI extensions.")
    document.body.appendChild(script)
  }

  /** Completes the sign in (if any) and restores the session before the routes are initialized. */
  private async restoreAuth() {
    const href = window.location.href
    const params = new URLSearchParams(window.location.search)

    if (params.has("code") || params.has("error")) {
      const url = window.location.origin + window.location.pathname
      window.history.replaceState(null, "", url + "#/")
      try {
        const returnTo = await sdk.auth.handleCallback(href)
        if (returnTo) {
          window.history.replaceState(null, "", url + returnTo)
        }
      } catch (error) {
        DashboardApp.authError = (error as Error)?.message || "Failed to complete the sign in."
      }
    }

    await sdk.auth.restore()
  }

  private started = false

  private start = async (render: () => void) => {
    if (this.started) {
      return
    }
    this.started = true

    await this.restoreAuth()
    this.router = createHashRouter(getRouteMap())

    // leave the protected pages after a logout or expired session (possibly in another tab)
    let recordId = sdk.authStore.record?.id
    sdk.authStore.subscribe(() => {
      const newId = sdk.authStore.record?.id
      if (newId === recordId) {
        return
      }
      recordId = newId
      queryClient.clear()
      if (!newId && !sdk.auth.isLoggingOut) {
        void this.router?.navigate("/login")
      }
    })

    this.loadExtensions()
    render()
  }

  render() {
    return <Bootstrap app={this} start={this.start} getRouter={() => this.router} />
  }
}

const Bootstrap = ({
  app,
  start,
  getRouter,
}: {
  app: DashboardApp
  start: (render: () => void) => Promise<void>
  getRouter: () => ReturnType<typeof createHashRouter> | undefined
}) => {
  const [, render] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    start(render).catch((error) => toast.error(String(error)))
  }, [start])

  const router = getRouter()

  return <Providers app={app}>{router && <RouterProvider router={router} />}</Providers>
}
