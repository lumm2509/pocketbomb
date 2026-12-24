import type { RecordModel } from "./types"

type AuthState = {
  token: string
  record: RecordModel | null
  refreshToken?: string
  idToken?: string
}

const EMPTY: AuthState = { token: "", record: null }

/** Returns the decoded claims of a JWT (without verifying it). */
export const tokenClaims = (token: string): Record<string, any> => {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
    return JSON.parse(decodeURIComponent(Array.from(atob(payload), (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join("")))
  } catch {
    return {}
  }
}

export const isTokenExpired = (token: string, thresholdSeconds = 0) => {
  const { exp } = tokenClaims(token)
  return !token || (!!exp && exp - thresholdSeconds <= Date.now() / 1000)
}

/** Stores the authentication state in localStorage and shares it between the tabs. */
export class AuthStore {
  private listeners = new Set<() => void>()
  private cache: { raw: string | null; state: AuthState } = { raw: null, state: EMPTY }
  private key: string

  constructor(key: string) {
    this.key = key
    window.addEventListener("storage", (e) => {
      if (e.key === this.key || e.key === null) {
        this.notify()
      }
    })
  }

  get state(): AuthState {
    const raw = localStorage.getItem(this.key)
    if (raw !== this.cache.raw) {
      let state = EMPTY
      try {
        state = { ...EMPTY, ...JSON.parse(raw || "{}") }
      } catch {
        // corrupted state
      }
      this.cache = { raw, state }
    }
    return this.cache.state
  }

  get token() {
    return this.state.token
  }

  get record() {
    return this.state.record
  }

  get isValid() {
    return !!this.token && !isTokenExpired(this.token)
  }

  save(state: AuthState) {
    localStorage.setItem(this.key, JSON.stringify(state))
    this.notify()
  }

  clear() {
    localStorage.removeItem(this.key)
    this.notify()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify() {
    this.listeners.forEach((listener) => listener())
  }
}
