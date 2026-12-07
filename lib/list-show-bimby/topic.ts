/**
 * lib/list-show-bimby/topic.ts — "What (else) do I have (left) to do for X?" (pure)
 *
 * X is found, in this order:
 * 1. **A list** whose name is X ("foxtide" → a list named "foxtide stuff": stuff, things and list are filler).
 * 2. **An operation** whose name holds every word of X: its To do list.
 * 3. **The open items named for X**: every open item whose title holds every word of X, with their open children
 *    (items under them, and an item's steps kept as items). "the CD design" → "Ada CD Design", "Carl CD Design".
 * Lists and operations that share a word with X but were not the answer are named after it, with their open counts,
 * so a project kept in more than one place is still seen.
 *
 * Words of two letters count here ("CD", "TV"): `contentWords` drops them, so before 2026-12-06 "what else do i
 * have left to do for the CD design?" read as "else left design", matched nothing, and was turned away as a
 * question for the model. "else", "left", "still" and "remaining" are ask words, not part of a name.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { isOperation } from "@/lib/operations"
import type { Task } from "@/lib/types"

/** The ask, with the thing after "for" / "on" / "with". "in" is left to the rooms ("what's left in the kitchen"). */
const ASK =
  /^(?:(?:so|ok(?:ay)?|and|hey|bim)[\s,]+)*(?:what|whats|what's|what\s+is|what\s+are|which|show\s+me|tell\s+me|list)\b(.*?)\b(?:for|on|with)\s+(?:the\s+|my\s+|our\s+|this\s+|that\s+)?([^?!.]{2,60}?)\s*[?!.]*$/i
/** The middle must ask what is left to do. */
const TODO_ASK = /\b(?:to\s*-?\s*do|todo|left|remaining|still|else|next|needs?\s+(?:to|doing)|needed|be\s+done|have\s+to|got\s+to|gotta|open)\b/i
/** A window of time is a period ask (`readPeriod`), not a thing. */
const PERIOD = /^(?:today|tonight|tomorrow|(?:this|next|the)\s+(?:week|month|weekend)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/i

const STOP = new Set(
  `a an the and or of to in on at by for from with my our your this that these those it its i me we is are was be
  do does did have has had what whats which left else still remaining open next stuff thing things list lists item items
  project projects work`.split(/\s+/),
)
/** Words too plain to tie a list to the thing on their own ("work" in "foxtide work"). */
const PLAIN = new Set("new old big small my the work stuff thing things list project projects plan plans ideas idea".split(" "))

const fold = (w: string) => (w.length >= 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
export const topicWords = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .map(fold)
const same = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))
const holds = (title: string[], words: string[]) => words.every((w) => title.some((t) => same(t, w)))

/** "what else do i have left to do for the CD design?" → "CD design". Null when the line is not this ask. */
export function readTopicAsk(text: string): string | null {
  const t = text.trim().replace(/[‘’]/g, "'")
  if (t.length > 140) return null
  const m = ASK.exec(t)
  if (!m) return null
  const mid = m[1] ?? ""
  if (!TODO_ASK.test(mid) || /\b(?:for|on|with)\b/i.test(mid)) return null
  const topic = m[2]!.replace(/\s+(?:stuff|things|project|list)$/i, "").trim()
  if (!topic || PERIOD.test(topic) || topicWords(topic).length === 0) return null
  return topic
}

export interface TopicHit {
  title: string
  listIds?: string[]
  itemIds?: string[]
  /** "list", "operation" or "items": what X turned out to be. */
  kind: "list" | "operation" | "items"
  /** Other lists and operations named for it, with how many are open on each. */
  also: { name: string; kind: "list" | "operation"; open: number }[]
}

const openOn = (listId: string, tasks: readonly Task[]) => tasks.filter((t) => (t.lists ?? []).includes(listId) && !isClearedFromWork(t) && itemTitle(t)).length
const NOT_WORK = new Set(["person", "log", "note", "doc", "tracking-entry", "place"])

export function findTopic(topic: string, lists: readonly { id: string; name: string }[], tasks: readonly Task[], skip: Set<string> = new Set()): TopicHit | null {
  const words = topicWords(topic)
  if (!words.length) return null
  const ops = tasks.filter((t) => isOperation(t) && !t.completed)
  const opListIds = new Set(ops.map((o) => String(o.attributes?.[OPERATION_ATTR.taskListId] ?? "")).filter(Boolean))

  // 1. A list named X: every word of X in the name, and every word of the name said.
  let list: { ids: string[]; name: string; n: number } | null = null as { ids: string[]; name: string; n: number } | null
  for (const l of lists) {
    if (skip.has(l.id) || opListIds.has(l.id) || !l.name.trim()) continue
    const name = topicWords(l.name)
    if (!name.length || !holds(name, words) || !holds(words, name)) continue
    if (list && list.name.toLowerCase() === l.name.trim().toLowerCase()) list.ids.push(l.id)
    else if (!list || name.length > list.n) list = { ids: [l.id], name: l.name.trim(), n: name.length }
  }

  // 2. An operation whose name holds every word of X; the fewest extra words wins. A list and an operation with
  // the same name: the one with more open on it.
  const opHits = ops
    .map((o) => ({ o, name: topicWords(itemTitle(o)), lid: String(o.attributes?.[OPERATION_ATTR.taskListId] ?? "") }))
    .filter((x) => x.name.length && x.lid && holds(x.name, words))
    .sort((a, b) => a.name.length - b.name.length)
  const exactOp = opHits.find((x) => holds(words, x.name))
  if (list && exactOp && openOn(exactOp.lid, tasks) > list.ids.reduce((n, id) => n + openOn(id, tasks), 0)) list = null
  const op = list ? null : opHits[0]?.o

  // 3. Open items named for X, and their open children.
  let itemIds: string[] = []
  if (!list && !op) {
    const open = tasks.filter((t) => !isClearedFromWork(t) && !isOperation(t) && !NOT_WORK.has(String(t.type ?? "")) && !t.id.startsWith("tracking-entry") && itemTitle(t))
    const named = open.filter((t) => itemTitle(t).length <= 160 && holds(topicWords(itemTitle(t)), words))
    const ids = new Set(named.map((t) => t.id))
    const kids = open.filter((t) => !ids.has(t.id) && ((t.parentTaskId && ids.has(t.parentTaskId)) || (t.stepOf && ids.has(t.stepOf.taskId))))
    itemIds = [...named, ...kids].map((t) => t.id)
    if (!itemIds.length) return null
  }

  // Others named for it: a list or an operation that shares a word of X that is not plain.
  const strong = words.filter((w) => !PLAIN.has(w))
  const shares = (name: string) => topicWords(name).some((n) => strong.some((w) => same(n, w)))
  const taken = new Set([...(list?.ids ?? []), String(op?.attributes?.[OPERATION_ATTR.taskListId] ?? "")])
  const also: TopicHit["also"] = []
  for (const o of ops) {
    const lid = String(o.attributes?.[OPERATION_ATTR.taskListId] ?? "")
    if (o === op || taken.has(lid) || !shares(itemTitle(o))) continue
    also.push({ name: itemTitle(o), kind: "operation", open: lid ? openOn(lid, tasks) : 0 })
  }
  const seen = new Set(also.map((a) => a.name.toLowerCase()))
  for (const l of lists) {
    if (skip.has(l.id) || opListIds.has(l.id) || taken.has(l.id) || seen.has(l.name.trim().toLowerCase()) || !shares(l.name)) continue
    seen.add(l.name.trim().toLowerCase())
    also.push({ name: l.name.trim(), kind: "list", open: openOn(l.id, tasks) })
  }
  // The most words of X first ("Foxtide TV Show" before "Foxtide CDs" for "foxtide tv show"), then the most open.
  const overlap = (name: string) => topicWords(name).filter((n) => words.some((w) => same(n, w))).length
  also.sort((a, b) => overlap(b.name) - overlap(a.name) || b.open - a.open)

  if (list) return { title: list.name, listIds: list.ids, kind: "list", also: also.slice(0, 4) }
  if (op) return { title: itemTitle(op), listIds: [String(op.attributes![OPERATION_ATTR.taskListId])], kind: "operation", also: also.slice(0, 4) }
  return { title: topic.replace(/^./, (c) => c.toUpperCase()), itemIds, kind: "items", also: also.slice(0, 4) }
}

/** "Also: Foxtide CDs (operation, 14 open), foxtide work (list, 3 open)." Empty when there are none. */
export function alsoSay(also: TopicHit["also"]): string {
  const open = also.filter((a) => a.open > 0)
  if (!open.length) return ""
  return `Also named for it: ${open.map((a) => `${a.name} (${a.kind}, ${a.open} open)`).join(", ")}.`
}
