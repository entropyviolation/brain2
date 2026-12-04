/**
 * lib/topic-types.ts — Built-in **Topic** item type
 *
 * A topic is a cluster of words that sit together in the person's writing, as
 * the Docs text network finds it (`lib/text-network/`). Saving one from the
 * Network face makes a `topic` item: its top words, its influence when saved,
 * the scope it came from, and a short summary. The body holds the notes and
 * ideas the Topic BIMBY wrote about it (`lib/topic-ask-bimby/`). The item
 * links `about` each page its paragraphs came from.
 *
 * Pure + serializable. Registered via `withTopicType()` in `lib/item-types.ts`.
 */
import type { AttributeDefinition, ItemTypeDefinition } from "@/lib/types"

export const TOPIC_TYPE_ID = "topic"

export const TOPIC_ATTR = {
  words: "topicWords",
  /** Sorted top words joined by "|": finds the same topic again. */
  key: "topicKey",
  influence: "topicInfluence",
  scope: "topicScope",
  summary: "topicSummary",
} as const

const TOPIC_ATTRIBUTES: AttributeDefinition[] = [
  { id: TOPIC_ATTR.words, name: "Words", type: "multistring" },
  { id: TOPIC_ATTR.summary, name: "Summary", type: "string" },
  { id: TOPIC_ATTR.influence, name: "Influence %", type: "number" },
  { id: TOPIC_ATTR.scope, name: "Found in", type: "string" },
  { id: TOPIC_ATTR.key, name: "Topic key", type: "string" },
]

export function getTopicTypeDefinition(): ItemTypeDefinition {
  return {
    id: TOPIC_TYPE_ID,
    name: "Topic",
    pluralName: "Topics",
    itemLabel: "topic",
    description: "A cluster of words that sit together in your writing, saved from the Docs text network, with notes and ideas about it.",
    builtin: true,
    color: "#2f9e8c",
    attributes: TOPIC_ATTRIBUTES,
    displayedAttributes: [TOPIC_ATTR.words, TOPIC_ATTR.summary, TOPIC_ATTR.influence],
    detailPanels: ["details", "body", "dependencies"],
    capabilities: { completable: false },
  }
}

/** Idempotent: appends Topic when missing. */
export function withTopicType(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  if (existing.some((t) => t.id === TOPIC_TYPE_ID)) return existing
  return [...existing, getTopicTypeDefinition()]
}

/** The same words in any order give the same key. */
export function topicKeyOf(words: readonly string[]): string {
  return [...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))].sort().join("|")
}
