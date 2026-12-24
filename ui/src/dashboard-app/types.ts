/** A UI extension registered with window.PocketBomb.register() (see ui/README.md). */
export type DashboardExtension = {
  /** Unique URL safe name, the page is available at #/extensions/{name}. */
  name: string
  /** Menu item label. */
  label: string
  /** Optional icon url. */
  iconURL?: string
  /** Renders the page into the element (an optional returned function is called on leave). */
  mount: (element: HTMLElement, context: ExtensionContext) => void | (() => void)
}

export type ExtensionContext = {
  /** Sends an authenticated API request. */
  fetch: <T = unknown>(path: string, options?: Record<string, unknown>) => Promise<T>
  /** Subpath after the extension name. */
  path: string
  navigate: (path: string) => void
  toast: { success: (message: string) => void; error: (message: string) => void }
}
