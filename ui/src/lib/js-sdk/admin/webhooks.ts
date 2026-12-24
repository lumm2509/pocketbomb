import type { Client } from "../client"
import type { ListParams, ListResult } from "../types"

const enc = encodeURIComponent

export type WebhookDelivery = Record<string, any> & { id: string; created: string }

export type WebhookTopics = {
  collections: { id: string; name: string; type: string; system: boolean; topics: { topic: string; label: string }[] }[]
  [key: string]: any
}

export class Webhooks {
  constructor(private client: Client) {}

  topics() {
    return this.client.fetch<WebhookTopics>("/api/webhooks/topics")
  }
  revealSecret(id: string) {
    return this.client.fetch<{ secret: string }>(`/api/webhooks/subscriptions/${enc(id)}/secret`)
  }
  rotateSecret(id: string) {
    return this.client.fetch<{ secret: string }>(`/api/webhooks/subscriptions/${enc(id)}/rotate-secret`, { method: "POST" })
  }
  test(id: string, topic?: string) {
    return this.client.fetch<any>(`/api/webhooks/subscriptions/${enc(id)}/test`, { method: "POST", body: topic ? { topic } : {} })
  }
  deliveries(query: ListParams = {}) {
    return this.client.fetch<ListResult<WebhookDelivery>>("/api/webhooks/deliveries", { query })
  }
  delivery(id: string) {
    return this.client.fetch<WebhookDelivery>(`/api/webhooks/deliveries/${enc(id)}`)
  }
  deliveriesStats(query: { filter?: string } = {}) {
    return this.client.fetch<Record<string, any>[]>("/api/webhooks/deliveries/stats", { query })
  }
  redeliver(id: string) {
    return this.client.fetch<any>(`/api/webhooks/deliveries/${enc(id)}/redeliver`, { method: "POST" })
  }
  truncateDeliveries() {
    return this.client.fetch("/api/webhooks/deliveries", { method: "DELETE" })
  }
}
