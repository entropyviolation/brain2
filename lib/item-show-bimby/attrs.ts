/**
 * lib/item-show-bimby/attrs.ts — Item attribute questions, answered in code
 *
 * Lane `item-attrs`. "Which of my items has the most attributes?" counts the filled
 * attribute values on every item (named by its schema: lists, type and the item's own
 * fields) and says the top ones. "What are its attributes?" right after, or
 * "what attributes does Brain2 have?", lists that item's fields and values.
 * A small model guessed both from log rows; counting is code's job.
 */

import { resolveItemSchema } from "@/lib/item-types"
import { itemTitle } from "@/lib/item-utils"
import { withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { ListShow } from "@/lib/list-show-bimby/run"
import type { AttributeDefinition, AttributeValue, ItemTypeDefinition, List, Task } from "@/lib/types"

export interface ItemAttrsReply {
  text: string
  route: string
  show: ListShow
  openItemId?: string
}

export interface ItemAttrsDeps {
  tasks: () => readonly Task[]
  lists: () => readonly List[]
  types: () => readonly ItemTypeDefinition[]
}

const storeDeps: ItemAttrsDeps = {
  tasks: () => withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat")),
  lists: () => useTaskStore.getState().lists,
  types: () => useItemTypeStore.getState().types,
}

/** The item the last attribute or item answer was about, for "its" / "it". */
let lastItemId: string | null = null
/** The item BIM last opened or talked about, for "pull it up" (`run.ts`). */
export function notedItem(): string | null {
  return lastItemId
}
export function noteItem(id: string | null): void {
  lastItemId = id
}

const LEAD = /^(?:(?:hey|hi|ok(?:ay)?|so|also|and|but|wait|bim)\b[\s,:-]*)*/i
const MOST = /\b(?:which|what)\b.*\bitems?\b.*\b(?:most|fewest|least|more)\b.*\b(?:attributes?|fields?|properties)\b/i
const MOST_ALT = /\b(?:items?|which one)\b.*\b(?:has|have|with)\b.*\bmost\b.*\b(?:attributes?|fields?|properties)\b/i
const LIST_IT = /^(?:what|which|list|show(?: me)?|tell me)\b.*\b(?:attributes?|fields?|properties)\b/i
const IT_WORDS = /\b(?:its|it|that one|that item|this item|that|this)\b/i

const empty = (v: AttributeValue | undefined) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)

function show(v: AttributeValue): string {
  let s: string
  if (Array.isArray(v)) s = v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ")
  else if (typeof v === "boolean") s = v ? "yes" : "no"
  else if (typeof v === "object") s = JSON.stringify(v)
  else s = String(v)
  s = s.replace(/\s+/g, " ").trim()
  return s.length > 70 ? `${s.slice(0, 67)}…` : s
}

interface Field {
  name: string
  value?: string
}

/** Every field the item has: its schema (lists, type, own) in order, the value when set. */
function fieldsOf(item: Task, lists: readonly List[], types: readonly ItemTypeDefinition[]): Field[] {
  const defs: AttributeDefinition[] = [...resolveItemSchema(item, lists as List[], types as ItemTypeDefinition[])]
  for (const d of item.itemAttributeDefinitions ?? []) if (!defs.some((x) => x.id === d.id)) defs.push(d)
  const vals = item.attributes ?? {}
  const label = (d: AttributeDefinition) => item.attributeLabels?.[d.id] || d.name || d.id
  const out: Field[] = defs.map((d) => (empty(vals[d.id]) ? { name: label(d) } : { name: label(d), value: show(vals[d.id]!) }))
  // A value whose definition is gone still counts as one the item has.
  for (const [id, v] of Object.entries(vals)) {
    if (!empty(v) && !defs.some((d) => d.id === id)) out.push({ name: id, value: show(v) })
  }
  return out
}

const filled = (f: Field[]) => f.filter((x) => x.value !== undefined).length

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** An item named in the text by its exact title (longest wins), else in quotes in the last BIM line. */
function namedItem(text: string, lastBim: string | undefined, tasks: readonly Task[]): Task | null {
  const t = text.toLowerCase()
  let best: Task | null = null
  for (const task of tasks) {
    const title = itemTitle(task)
    if (!title || title.length < 3) continue
    const re = new RegExp(`(?:^|[^a-z0-9])${title.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`)
    if (re.test(t) && (!best || title.length > itemTitle(best).length)) best = task
  }
  if (best) return best
  if (!lastBim) return null
  const quoted = [...lastBim.matchAll(/['‘“"]([^'’”"]{3,80})['’”"]/g)].map((m) => m[1]!)
  for (const q of quoted) {
    const hit = tasks.find((task) => same(itemTitle(task), q))
    if (hit) return hit
  }
  return null
}

function listAnswer(item: Task, fields: Field[]): ItemAttrsReply {
  const title = itemTitle(item)
  const set = fields.filter((f) => f.value !== undefined)
  const blank = fields.filter((f) => f.value === undefined)
  noteItem(item.id)
  if (!fields.length) {
    return { text: `${title} has no attributes yet.`, route: "ITEM · attributes · code", show: { title, itemIds: [item.id] }, openItemId: item.id }
  }
  const lines = set.map((f) => `· ${f.name}: ${f.value}`)
  let text = set.length ? `${title} has ${set.length} filled attribute${set.length === 1 ? "" : "s"}:\n${lines.join("\n")}` : `${title} has no filled attributes.`
  if (blank.length) text += `\nEmpty: ${blank.map((f) => f.name).join(", ")}.`
  return { text, route: "ITEM · attributes · code", show: { title, itemIds: [item.id] }, openItemId: item.id }
}

/** The lane body. Null leaves the line for the next lane. */
export function tryItemAttrs(raw: string, lastBim?: string, deps: ItemAttrsDeps = storeDeps): ItemAttrsReply | null {
  const text = raw.replace(LEAD, "").trim()
  if (!/\b(?:attributes?|fields?|properties)\b/i.test(text)) return null
  const tasks = deps.tasks()
  const lists = deps.lists()
  const types = deps.types()

  if (MOST.test(text) || MOST_ALT.test(text)) {
    const fewest = /\b(?:fewest|least)\b/i.test(text)
    const ranked = tasks
      .filter((t) => itemTitle(t))
      .map((t) => ({ t, n: filled(fieldsOf(t, lists, types)) }))
      .filter((r) => fewest || r.n > 0)
      .sort((a, b) => (fewest ? a.n - b.n : b.n - a.n) || itemTitle(a.t).localeCompare(itemTitle(b.t)))
    if (!ranked.length) return { text: "None of your items has a filled attribute yet.", route: "ITEM · most attributes · code", show: { title: "Items", itemIds: [] } }
    const top = ranked[0]!
    const tied = ranked.filter((r) => r.n === top.n)
    noteItem(top.t.id)
    const word = fewest ? "fewest" : "most"
    const head =
      tied.length > 1
        ? `${tied.length} items tie for the ${word}, ${top.n} filled attribute${top.n === 1 ? "" : "s"} each: ${tied.slice(0, 5).map((r) => `“${itemTitle(r.t)}”`).join(", ")}${tied.length > 5 ? "…" : ""}.`
        : `“${itemTitle(top.t)}” has the ${word}: ${top.n} filled attribute${top.n === 1 ? "" : "s"}.`
    const next = ranked.filter((r) => r.n !== top.n).slice(0, 4)
    const tail = next.length ? `\nNext: ${next.map((r) => `${itemTitle(r.t)} (${r.n})`).join(", ")}.` : ""
    return {
      text: `${head}${tail}\nAsk “what are its attributes?” to see them.`,
      route: "ITEM · most attributes · code",
      show: { title: `Items by attributes`, itemIds: [...tied.slice(0, 5), ...next].map((r) => r.t.id) },
    }
  }

  if (!LIST_IT.test(text) && !/\b(?:attributes?|fields?|properties)\b\s+(?:of|on|for|does)\b/i.test(text)) return null
  const named = namedItem(text, undefined, tasks)
  const item = named ?? (IT_WORDS.test(text) ? (tasks.find((t) => t.id === lastItemId) ?? namedItem("", lastBim, tasks)) : null)
  if (!item) return null
  return listAnswer(item, fieldsOf(item, lists, types))
}
