/**
 * lib/item-expert-bimby/facts.ts — Everything the vault knows about one item, as numbered facts
 *
 * Pure. The Item Expert BIMBY reads only these lines, so every answer can cite
 * where it came from. Each fact has a short id (`A2`, `N1`) the model quotes
 * back and the chat shows as a source chip. Sections follow the item detail
 * tabs: item, lists, tags, attributes, body, notes, resources, links, history.
 */

import { resolveItemSchema } from "@/lib/item-types"
import { itemTitle } from "@/lib/item-utils"
import { inverseRelationLabel, relationLabel } from "@/lib/links"
import type { AttributeDefinition, AttributeValue, ItemTypeDefinition, List, Task } from "@/lib/types"

export type FactSection = "Item" | "Lists" | "Tags" | "Attributes" | "Body" | "Notes" | "Resources" | "Links" | "History"

/** The name a section goes by in the prompt. "Links" alone read as web links to a small model. */
export const SECTION_WORD: Record<FactSection, string> = {
  Item: "Item",
  Lists: "On list",
  Tags: "Tag",
  Attributes: "Attribute",
  Body: "Body",
  Notes: "Note",
  Resources: "Resource",
  Links: "Connected item",
  History: "History",
}

export interface ItemFact {
  /** Short id the model cites: section letter + number. */
  id: string
  section: FactSection
  /** What the line is about: an attribute name, a note's day, a linked item. */
  label: string
  text: string
}

export interface FactSources {
  lists: readonly Pick<List, "id" | "name">[]
  /** Lists with their attribute schemas, for `resolveItemSchema`. */
  schemaLists?: readonly List[]
  types: readonly ItemTypeDefinition[]
  /** Other items, for link titles and backlinks. Secret ones already removed. */
  tasks: readonly Task[]
  /** History lines, newest first, already formatted. */
  history: readonly string[]
}

const LETTER: Record<FactSection, string> = {
  Item: "I",
  Lists: "L",
  Tags: "T",
  Attributes: "A",
  Body: "B",
  Notes: "N",
  Resources: "R",
  Links: "K",
  History: "H",
}

const empty = (v: AttributeValue | undefined) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

function valueText(v: AttributeValue): string {
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? ((x as { name?: string }).name ?? JSON.stringify(x)) : String(x))).join(", ")
  if (typeof v === "boolean") return v ? "yes" : "no"
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (v && typeof v === "object") return JSON.stringify(v)
  return String(v)
}

const day = (d: Date | string | undefined | null) => {
  if (!d) return ""
  const date = d instanceof Date ? d : new Date(d)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10)
}

/** Every fact about `item`, in tab order. */
export function itemFacts(item: Task, src: FactSources): ItemFact[] {
  const out: ItemFact[] = []
  const count: Partial<Record<FactSection, number>> = {}
  const add = (section: FactSection, label: string, text: string) => {
    const t = text.trim()
    if (!t) return
    const n = (count[section] = (count[section] ?? 0) + 1)
    out.push({ id: `${LETTER[section]}${n}`, section, label, text: t })
  }

  // Item
  add("Item", "Title", itemTitle(item) || "(untitled)")
  const typeName = src.types.find((t) => t.id === item.type)?.name ?? item.type
  if (typeName) add("Item", "Type", String(typeName))
  add("Item", "Stage", item.completed ? `completed${item.completedDate ? ` ${day(item.completedDate)}` : ""}` : String(item.stage ?? ""))
  if (item.createdAt) add("Item", "Created", day(item.createdAt))
  if (item.scheduledDate) add("Item", "Scheduled", day(item.scheduledDate))
  if (item.deadline) add("Item", "Deadline", day(item.deadline))
  if (item.notes) add("Item", "Standing note", clip(item.notes, 600))

  // Lists and tags
  for (const id of item.lists ?? []) {
    const name = src.lists.find((l) => l.id === id)?.name
    if (name) add("Lists", "List", name)
  }
  for (const tag of item.tags ?? []) add("Tags", "Tag", tag)

  // Attributes: the schema (type, lists, own) in order, then orphan values.
  const defs: AttributeDefinition[] = [...resolveItemSchema(item, (src.schemaLists ?? []) as List[], src.types as ItemTypeDefinition[])]
  for (const d of item.itemAttributeDefinitions ?? []) if (!defs.some((x) => x.id === d.id)) defs.push(d)
  const vals = item.attributes ?? {}
  for (const d of defs) {
    const name = item.attributeLabels?.[d.id] || d.name || d.id
    const v = vals[d.id]
    add("Attributes", name, empty(v) ? "(empty)" : clip(valueText(v!), 300))
  }
  for (const [id, v] of Object.entries(vals)) {
    if (!empty(v) && !defs.some((d) => d.id === id)) add("Attributes", id, clip(valueText(v), 300))
  }

  // Body
  if (item.body?.trim()) add("Body", "Body", clip(item.body, 1500))

  // Notes, newest first
  const notes = [...(item.noteLog ?? [])].sort((a, b) => `${b.date} ${b.time ?? ""}`.localeCompare(`${a.date} ${a.time ?? ""}`))
  for (const n of notes) add("Notes", `${n.date}${n.time ? ` ${n.time}` : ""}`, clip(n.text, 400))

  // Resources: name, caption, what it is for, and any text read out of the file.
  for (const r of item.resources ?? []) {
    const bits = [r.caption, r.useNote, r.url, r.extractedText ? `text: ${clip(r.extractedText, 500)}` : ""].filter(Boolean)
    add("Resources", r.name, bits.length ? `${r.name} — ${bits.join(" · ")}` : r.name)
  }

  // Links, both ways
  const byId = new Map(src.tasks.map((t) => [t.id, t]))
  for (const link of item.links ?? []) {
    const other = byId.get(link.targetId)
    if (!other) continue
    add("Links", itemTitle(other), `this item ${relationLabel(link.relation)} "${itemTitle(other)}"${link.stance ? ` (${link.stance})` : ""}`)
  }
  for (const other of src.tasks) {
    if (other.id === item.id) continue
    for (const link of other.links ?? []) {
      if (link.targetId !== item.id) continue
      add("Links", itemTitle(other), `this item ${inverseRelationLabel(link.relation)} "${itemTitle(other)}"`)
    }
  }

  // History, newest first
  for (const line of src.history) add("History", "History", clip(line, 200))
  return out
}

/**
 * The facts as prompt lines, cut to `maxChars`. History and old notes go first
 * when it is too long; the item, its attributes and its lists stay.
 */
export function factSheet(facts: readonly ItemFact[], maxChars = 6000): string {
  const line = (f: ItemFact) => `[${f.id}] ${SECTION_WORD[f.section]} · ${f.label}: ${f.text}`
  const keep = [...facts]
  const size = () => keep.reduce((n, f) => n + line(f).length + 1, 0)
  const dropOrder: FactSection[] = ["History", "Resources", "Notes", "Links", "Body"]
  for (const section of dropOrder) {
    while (size() > maxChars) {
      const at = keep.map((f) => f.section).lastIndexOf(section)
      if (at < 0) break
      keep.splice(at, 1)
    }
  }
  while (size() > maxChars && keep.length > 1) keep.pop()
  return keep.map(line).join("\n")
}
