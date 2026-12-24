export type FieldError = { code?: string; message?: string; [key: string]: unknown }

/** Error of a failed API request. */
export class FetchError extends Error {
  status: number
  url: string
  /** The (nested) validation errors of the submitted fields. */
  data: Record<string, any>
  isAbort: boolean

  constructor(message: string, options: { status?: number; url?: string; data?: Record<string, any>; cause?: unknown } = {}) {
    super(message, { cause: options.cause })
    this.name = "FetchError"
    this.status = options.status ?? 0
    this.url = options.url ?? ""
    this.data = options.data ?? {}
    this.isAbort = (options.cause as Error | undefined)?.name === "AbortError"
  }
}

export const isFetchError = (error: unknown): error is FetchError => error instanceof FetchError
