import { useCollections } from "@/hooks/api/collections"
import { useWebhookTopics } from "@/hooks/api/webhooks"
import type { Collection } from "@/lib/js-sdk"

export const splitTopic = (topic: string) => {
  const index = topic.indexOf(".")
  return index <= 0 ? [topic, ""] : [topic.slice(0, index), topic.slice(index + 1)]
}

const findCollection = (collections: Collection[] | undefined, topic: string) => {
  const [namespace] = splitTopic(topic)
  return collections?.find((c) => c.id === namespace || c.name === namespace)
}

/** Topics helpers: the collection topics are stored with the id of the collection and shown with its name. */
export const useTopics = () => {
  const { collections } = useCollections()
  const { data } = useWebhookTopics()

  const topicLabel = (topic: string) => {
    const collection = findCollection(collections, topic)
    return collection ? `${collection.name}.${splitTopic(topic)[1]}` : topic
  }

  const options = [
    ...(data?.wildcards ?? []),
    ...(data?.collections.flatMap((c) => c.topics) ?? []),
    ...(data?.custom ?? []),
  ].map(({ topic, label }: { topic: string; label: string }) => ({ value: topic, label }))

  /** Scope that the linked OAuth2 client must have in order to receive the topic. */
  const requiredScope = (topic: string) => {
    const [namespace] = splitTopic(topic)
    return namespace === "*" ? "webhooks:*" : `${findCollection(collections, topic)?.name ?? namespace}:read`
  }

  /** Explicit topics that could be sent as a test. */
  const testTopics = (topics: string[]) => {
    const result = new Set<string>()
    for (const topic of topics) {
      const [namespace, op] = splitTopic(topic)
      if (namespace !== "*" && op !== "*") {
        result.add(topic)
        continue
      }
      for (const collection of data?.collections ?? []) {
        if (namespace === "*" ? collection.name.startsWith("_") : collection.id !== namespace) {
          continue
        }
        for (const item of collection.topics) {
          const itemOp = splitTopic(item.topic)[1]
          if (itemOp !== "*" && (op === "*" || op === itemOp)) {
            result.add(item.topic)
          }
        }
      }
    }
    return [...result].map((value) => ({ value, label: topicLabel(value) }))
  }

  return {
    options,
    topicLabel,
    requiredScope,
    testTopics,
    topicCollection: (topic: string) => findCollection(collections, topic),
  }
}
