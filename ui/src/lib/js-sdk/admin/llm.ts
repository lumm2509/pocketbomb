import type { Client } from "../client"
import { FetchError } from "../error"
import type { ListParams, ListResult } from "../types"

const enc = encodeURIComponent

export type LLMLog = Record<string, any> & { id: string; created: string }

export class LLM {
  constructor(private client: Client) {}

  providers() {
    return this.client.fetch<{ drivers: string[]; providers: any[] }>("/api/llm/providers")
  }
  test(body: unknown) {
    return this.client.fetch<any>("/api/llm/test", { method: "POST", body })
  }
  logs(query: ListParams = {}) {
    return this.client.fetch<ListResult<LLMLog>>("/api/llm/logs", { query })
  }
  log(id: string) {
    return this.client.fetch<LLMLog>(`/api/llm/logs/${enc(id)}`)
  }
  stats(query: Record<string, unknown> = {}) {
    return this.client.fetch<Record<string, any>[]>("/api/llm/logs/stats", { query })
  }
  topUsers(query: Record<string, unknown> = {}) {
    return this.client.fetch<any[]>("/api/llm/logs/top-users", { query })
  }
  truncateLogs() {
    return this.client.fetch("/api/llm/logs", { method: "DELETE" })
  }

  /** Sends a streamed chat request and returns the final response. */
  async chat(profile: string, body: Record<string, unknown>, onDelta: (delta: any) => void, signal?: AbortSignal) {
    const response = await this.client.fetchResponse(`/api/llm/${enc(profile)}/chat`, {
      method: "POST",
      body: { ...body, stream: true },
      signal,
    })
    if (!response.headers.get("content-type")?.includes("text/event-stream")) {
      return response.json()
    }

    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ""
    let result: any = null

    for (;;) {
      const { value, done } = await reader.read()
      buffer = (buffer + (value ?? "")).replace(/\r\n/g, "\n")

      const messages = buffer.split("\n\n")
      buffer = done ? "" : messages.pop()!

      for (const message of messages) {
        const event = message.match(/^event:\s*(.+)$/m)?.[1] ?? "message"
        const data = message
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n")
        if (!data) {
          continue
        }
        const parsed = JSON.parse(data)
        if (event === "delta") {
          onDelta(parsed)
        } else if (event === "done") {
          result = parsed
        } else if (event === "error") {
          throw new FetchError(parsed.message || "The LLM request failed.", { status: 502 })
        }
      }

      if (done) {
        break
      }
    }

    if (!result) {
      throw new FetchError("The LLM stream ended unexpectedly.", { status: 502 })
    }

    return result
  }
}
