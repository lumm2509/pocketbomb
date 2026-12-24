import { AuthStore, isTokenExpired, tokenClaims } from "./auth-store"
import type { Client } from "./client"
import { FetchError } from "./error"
import type { PermissionsInfo } from "./types"

export type AuthConfig = {
  collection: string
  clientId: string
  redirectUri: string
  scopes: string[]
}

type Flow = { verifier: string; state: string; nonce: string; redirectUri: string; returnTo: string }

type TokenResponse = {
  access_token: string
  refresh_token?: string
  id_token?: string
  expires_in?: number
}

const REFRESH_THRESHOLD = 60 // seconds

const randomString = (length: number) => {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  let result = ""
  while (result.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // ignore the last values to prevent modulo bias
      if (byte < 248 && result.length < length) {
        result += alphabet[byte % 62]
      }
    }
  }
  return result
}

const codeChallenge = async (verifier: string) => {
  if (!crypto.subtle) {
    throw new Error("The sign in requires a secure context (HTTPS or localhost).")
  }
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

/**
 * OAuth2 Authorization Code + PKCE authentication with the hosted login page.
 *
 * The refresh tokens are rotated so the refresh is guarded by a lock shared between the tabs.
 */
export class Auth {
  private client: Client
  private config: AuthConfig
  private store: AuthStore
  private refreshPromise: Promise<boolean> | null = null
  private redirecting = false
  isLoggingOut = false

  constructor(client: Client, config: AuthConfig) {
    this.client = client
    this.config = config
    this.store = client.config.authStore

    client.beforeAuth = async () => {
      if (this.store.token && isTokenExpired(this.store.token, REFRESH_THRESHOLD)) {
        await this.refresh()
      }
    }
    client.onUnauthorized = async () => {
      if (await this.refresh()) {
        return true
      }
      this.store.clear()
      return false
    }

    // the users of an idle page also need a fresh token (e.g. for the realtime updates)
    setInterval(() => void client.beforeAuth?.(), 30_000)
  }

  private get issuerPath() {
    return `/oauth2/${encodeURIComponent(this.config.collection)}`
  }

  private get flowKey() {
    return `__pb_oauth2_flow__${this.config.collection}_${this.config.clientId}`
  }

  private get postLogoutKey() {
    return `__pb_oauth2_post_logout__${this.config.collection}_${this.config.clientId}`
  }

  private token(params: Record<string, string>, path = "/token") {
    return this.client.fetch<TokenResponse>(this.issuerPath + path, {
      method: "POST",
      body: new URLSearchParams({ ...params, client_id: this.config.clientId }),
      skipAuth: true,
    })
  }

  /** Redirects to the hosted login page. */
  async login(returnTo = "") {
    if (this.redirecting || this.isLoggingOut) {
      return
    }
    this.redirecting = true

    try {
      const flow: Flow = {
        verifier: randomString(64),
        state: randomString(32),
        nonce: randomString(32),
        redirectUri: this.config.redirectUri,
        returnTo,
      }
      const params: Record<string, string> = {
        client_id: this.config.clientId,
        redirect_uri: flow.redirectUri,
        response_type: "code",
        scope: this.config.scopes.join(" "),
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: await codeChallenge(flow.verifier),
        code_challenge_method: "S256",
      }

      // don't silently reuse the SSO session after an explicit logout
      if (sessionStorage.getItem(this.postLogoutKey)) {
        params.prompt = "login"
        sessionStorage.removeItem(this.postLogoutKey)
      }

      sessionStorage.setItem(this.flowKey, JSON.stringify(flow))
      window.location.href = this.client.buildURL(this.issuerPath + "/authorize", params)
      window.addEventListener("pageshow", () => (this.redirecting = false), { once: true })
    } catch (error) {
      this.redirecting = false
      throw error
    }
  }

  /**
   * Completes the login if the current URL is an authorization response.
   *
   * Returns the page to restore or null if it is a different URL.
   */
  async handleCallback(href: string): Promise<string | null> {
    const params = new URL(href).searchParams
    const code = params.get("code")
    const error = params.get("error")
    if (!code && !error) {
      return null
    }

    const flow: Partial<Flow> = JSON.parse(sessionStorage.getItem(this.flowKey) || "{}")
    sessionStorage.removeItem(this.flowKey)

    if (error) {
      throw new FetchError(params.get("error_description") || error, { status: 400 })
    }
    if (!flow.state || params.get("state") !== flow.state) {
      throw new FetchError("Invalid or expired sign-in state. Please try again.", { status: 400 })
    }

    const tokens = await this.token({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: flow.redirectUri!,
      code_verifier: flow.verifier!,
    })
    if (tokenClaims(tokens.id_token || "").nonce !== flow.nonce) {
      throw new FetchError("Invalid id_token nonce.", { status: 400 })
    }

    await this.save(tokens)

    return flow.returnTo || ""
  }

  /** Restores the stored session (refreshing it if needed). */
  async restore() {
    if (this.store.token && !this.store.isValid && !(await this.refresh())) {
      this.store.clear()
    }
    return this.store.isValid
  }

  refresh(): Promise<boolean> {
    const previous = this.store.state.refreshToken
    if (this.isLoggingOut || !previous) {
      return Promise.resolve(false)
    }

    this.refreshPromise ??= this.withLock(() => this.refreshLocked(previous)).finally(() => {
      this.refreshPromise = null
    })

    return this.refreshPromise
  }

  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    // not available in the non-secure contexts
    return navigator.locks ? (navigator.locks.request(`${this.flowKey}_refresh`, fn) as Promise<T>) : fn()
  }

  private async refreshLocked(previous: string) {
    const isRefreshedByAnotherTab = () =>
      !!this.store.state.refreshToken && this.store.state.refreshToken !== previous && this.store.isValid

    if (isRefreshedByAnotherTab()) {
      return true
    }

    try {
      await this.save(await this.token({ grant_type: "refresh_token", refresh_token: previous }))
      return true
    } catch {
      return isRefreshedByAnotherTab()
    }
  }

  private async save(tokens: TokenResponse) {
    const { record } = await this.client.fetch<PermissionsInfo>("/api/permissions/me", {
      headers: { Authorization: tokens.access_token },
    })
    if (this.isLoggingOut) {
      return
    }

    const { refreshToken, idToken } = this.store.state
    this.store.save({
      token: tokens.access_token,
      record: record ?? null,
      refreshToken: tokens.refresh_token || refreshToken,
      idToken: tokens.id_token || idToken,
    })
  }

  /** Ends the current session and redirects to the issuer logout endpoint. */
  async logout() {
    if (this.isLoggingOut) {
      return
    }
    this.isLoggingOut = true
    sessionStorage.setItem(this.postLogoutKey, "1")

    const { refreshToken, idToken } = this.store.state
    if (refreshToken) {
      await this.token({ token: refreshToken, token_type_hint: "refresh_token" }, "/revoke").catch(console.warn)
    }
    this.store.clear()

    window.location.href = this.client.buildURL(this.issuerPath + "/logout", {
      client_id: this.config.clientId,
      post_logout_redirect_uri: this.config.redirectUri,
      id_token_hint: idToken,
    })
  }

  /** Issues an access token for another auth record (RFC 8693 token exchange). */
  impersonate(collection: string, recordId: string) {
    const exchange = () =>
      this.client.fetch<TokenResponse>(`/oauth2/${encodeURIComponent(collection)}/token`, {
        method: "POST",
        skipAuth: true,
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
          subject_token: recordId,
          subject_token_type: "urn:pocketbase:params:oauth:token-type:record_id",
          actor_token: this.store.token,
          actor_token_type: "urn:ietf:params:oauth:token-type:access_token",
          client_id: this.config.clientId,
        }),
      })

    return exchange().catch(async (error) => {
      if (error?.status === 400 && (await this.refresh())) {
        return exchange()
      }
      throw error
    })
  }
}
