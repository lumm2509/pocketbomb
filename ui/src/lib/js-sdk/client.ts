import type { AuthStore } from "./auth-store"
import { FetchError } from "./error"

export type Query = Record<string, unknown>

export type FetchOptions = Omit<RequestInit, "body" | "headers"> & {
  query?: Query
  body?: unknown
  headers?: Record<string, string>
  /** Don't send the current access token. */
  skipAuth?: boolean
}

export type ClientConfig = {
  baseUrl: string
  authStore: AuthStore
  /** Extra headers of all requests. */
  headers?: Record<string, string>
}

const isPlainBody = (body: unknown) =>
  typeof body !== "string" &&
  !(body instanceof FormData) &&
  !(body instanceof URLSearchParams) &&
  !(body instanceof Blob)

export class Client {
  /** Called when a request is rejected with 401 (returns whether the token was refreshed). */
  onUnauthorized?: () => Promise<boolean>
  /** Called before each request (e.g. to refresh an expiring token). */
  beforeAuth?: () => Promise<unknown>

  readonly config: ClientConfig

  constructor(config: ClientConfig) {
    this.config = config
  }

  buildURL(path: string, query?: Query) {
    const url = this.config.baseUrl.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "")
    const params = new URLSearchParams()

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null || value === "") {
        continue
      }
      for (const v of Array.isArray(value) ? value : [value]) {
        params.append(key, v instanceof Date ? v.toISOString().replace("T", " ") : String(v))
      }
    }

    const search = params.toString()

    return search ? `${url}?${search}` : url
  }

  /** Sends a request and returns the raw successful response. */
  async fetchResponse(path: string, options: FetchOptions = {}, retry = true): Promise<Response> {
    const { query, body, headers, skipAuth, ...init } = options
    const url = this.buildURL(path, query)
    const requestHeaders: Record<string, string> = { ...this.config.headers, ...headers }

    if (!skipAuth && !requestHeaders.Authorization) {
      await this.beforeAuth?.()
      if (this.config.authStore.token) {
        requestHeaders.Authorization = this.config.authStore.token
      }
    }

    let requestBody = body as BodyInit | undefined
    if (body !== undefined && body !== null && isPlainBody(body)) {
      requestBody = JSON.stringify(body)
      requestHeaders["Content-Type"] ??= "application/json"
    }

    let response: Response
    try {
      response = await fetch(url, { ...init, headers: requestHeaders, body: requestBody })
    } catch (cause) {
      throw new FetchError((cause as Error)?.name === "AbortError" ? "The request was aborted." : "Failed to reach the server.", {
        url,
        cause,
      })
    }

    if (response.ok) {
      return response
    }

    if (response.status === 401 && !skipAuth && !headers?.Authorization && retry && (await this.onUnauthorized?.())) {
      return this.fetchResponse(path, options, false)
    }

    const data = await response.json().catch(() => ({}))

    throw new FetchError(data?.message || data?.error_description || response.statusText || "Something went wrong.", {
      status: response.status,
      url,
      data: data?.data ?? {},
    })
  }

  /** Sends a request and returns the decoded JSON response. */
  async fetch<T = void>(path: string, options: FetchOptions = {}): Promise<T> {
    const response = await this.fetchResponse(path, options)

    if (response.status === 204) {
      return undefined as T
    }

    return response.json().catch(() => undefined)
  }
}
