/**
 * lib/topic-ask-bimby/save.ts — Save a topic as a `topic` item, and notes and ideas onto it
 *
 * A topic item is found again by its key (the sorted top words), so saving
 * the same topic twice updates it. Its title is the name the model gave, else
 * the top words. It links `about` each page its paragraphs came from. A saved
 * answer is appended to the item's markdown body under a dated heading, with
 * its ideas as a list and the pages it cited.
 *
 * `topicNoteMarkdown` and `topicItemFor` are pure; the two `save…` calls write
 * through `useTaskStore`.
 */
import { useTaskStore } from "@/lib/task-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import { TOPIC_ATTR, TOPIC_TYPE_ID, topicKeyOf } from "@/lib/topic-types"
import type { Task } from "@/lib/types"
import type { TopicAskLine } from "./ask"


/** G1: every write this BIMBY makes names it. */
const SOURCE = { surface: "bim", name: "Topic Ask BIMBY" } as const
export interface TopicToSave {
  words: string[]
  /** Model name for the topic; empty falls back to the words. */
  name?: string
  /** 0..1 share of betweenness, when the topic came from one network. */
  influence?: number
  /** "Shown docs", "All docs", a page title. */
  scope: string
  /** Pages the topic's paragraphs came from. */
  sourceIds: readonly string[]
  summary?: string
}

const genId = () => `topic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

export function topicTitle(t: Pick<TopicToSave, "words" | "name">): string {
  return t.name?.trim() || t.words.slice(0, 3).join(" · ") || "Topic"
}

/** The item for this topic: the existing one updated, or a new one. Pure. */
export function topicItemFor(t: TopicToSave, existing: Task | undefined, now = new Date()): Task {
  const key = topicKeyOf(t.words)
  const aboutIds = new Set((existing?.links ?? []).filter((l) => l.relation === "about").map((l) => l.targetId))
  const newLinks = [...new Set(t.sourceIds)].filter((id) => !aboutIds.has(id)).slice(0, 40)
  const links = [...(existing?.links ?? []), ...newLinks.map((id, i) => ({ id: `link-${now.getTime().toString(36)}-${i}`, relation: "about", targetId: id }))]
  const attributes = {
    ...(existing?.attributes ?? {}),
    [TOPIC_ATTR.words]: t.words.slice(0, 8),
    [TOPIC_ATTR.key]: key,
    [TOPIC_ATTR.scope]: t.scope,
    ...(typeof t.influence === "number" ? { [TOPIC_ATTR.influence]: Math.round(t.influence * 100) } : {}),
    ...(t.summary ? { [TOPIC_ATTR.summary]: t.summary.slice(0, 400) } : {}),
  }
  if (existing) {
    // A name the person or model already gave stays unless a new one comes.
    return { ...existing, description: t.name?.trim() || existing.description, attributes, links }
  }
  return {
    id: genId(),
    description: topicTitle(t),
    type: TOPIC_TYPE_ID,
    stage: "list",
    createdAt: now,
    completed: false,
    lists: [],
    body: "",
    attributes,
    links,
    tags: ["topic"],
  } as Task
}

export function findTopicItem(tasks: readonly Task[], words: readonly string[]): Task | undefined {
  const key = topicKeyOf(words)
  return tasks.find((x) => x.type === TOPIC_TYPE_ID && x.attributes?.[TOPIC_ATTR.key] === key)
}

/** Save (or update) the topic. Returns the item. */
export function saveTopic(t: TopicToSave): Task {
  const store = useTaskStore.getState()
  const existing = findTopicItem(store.tasks, t.words)
  const item = topicItemFor(t, existing)
  withItemWriteSource(SOURCE, () => (existing ? store.updateTask(item) : store.addTask(item)))
  return item
}

/** One saved answer as markdown. Pure. */
export function topicNoteMarkdown(question: string, line: TopicAskLine, at = new Date()): string {
  const day = at.toISOString().slice(0, 10)
  const pages = [...new Set((line.citeFacts ?? []).map((f) => f.sourceTitle))]
  return [
    `### ${day} · ${question.trim() || "Note"}`,
    "",
    line.text.trim(),
    ...(line.ideas?.length ? ["", "**Ideas**", "", ...line.ideas.map((i) => `- ${i}`)] : []),
    ...(pages.length ? ["", `_From: ${pages.join(", ")}_`] : []),
  ].join("\n")
}

/** Save the topic if needed, then append this answer to its body. Returns the item. */
export function saveTopicNote(t: TopicToSave, question: string, line: TopicAskLine): Task {
  const sourceIds = [...new Set([...t.sourceIds, ...(line.citeFacts ?? []).map((f) => f.sourceId)])]
  const item = saveTopic({ ...t, name: t.name || line.name, sourceIds, summary: t.summary })
  const store = useTaskStore.getState()
  const latest = store.tasks.find((x) => x.id === item.id) ?? item
  const note = topicNoteMarkdown(question, line)
  const body = latest.body?.trim() ? `${latest.body.trim()}\n\n${note}` : note
  withItemWriteSource(SOURCE, () => store.updateTask({ ...latest, body }))
  return { ...latest, body }
}
