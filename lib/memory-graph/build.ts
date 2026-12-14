/**
 * lib/memory-graph/build.ts — The graph BIM draws, read from what Brain2 already keeps
 *
 * Pure. No second store: every node is an item, a list, a note, a date or a chat turn that already exists
 * somewhere (the Item graph, `useBimChatStore`).
 *
 * `itemGraph(centerId, …)`: one item and everything around it. Parent, children and steps, links (read with
 * `egoEdges`, so a backlink counts), needs / waits on / resources, the lists it sits in, its deadline and
 * schedule, its newest notes, items that mention it by name, and the chat turns that named it. A name match is
 * only a suggestion (`unlinked`, LINK IT), and a title found in a large share of the vault ("Done", "Coffee")
 * suggests nothing (`isCommonTitle`). `vault.ts` grows this into two hops over the whole-vault knowledge graph.
 *
 * `nameIndex` / `namedIn` find item names in a line of chat (the evidence fold uses them).
 * The view is `components/Bim/graph/memory-graph.tsx`.
 */

import { egoEdges } from "@/lib/link-graph"
import { stripSecretsDeep } from "@/lib/secrets"
import { itemTitle } from "@/lib/item-utils"
import { isSelfPerson } from "@/lib/people-self"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord, List } from "@/lib/types"

export type GraphNodeKind =
  | "hub"
  | "item"
  | "project"
  | "person"
  | "step"
  | "list"
  | "note"
  | "date"
  | "resource"
  | "lane"
  | "turn"
  | "evidence"
  | "place"
  /** A change BIM proposes and you have not accepted yet (`lib/graph-bimby/ghosts.ts`). */
  | "proposal"
  /** A belief Brain2 holds (a Self-image or moda claim, `lib/modas/claim.ts`). */
  | "claim"

export interface GraphNode {
  id: string
  kind: GraphNodeKind
  label: string
  /** The item this node is, so it can be opened, asked about, or made the center. */
  itemId?: string
  /** Facts shown in the inspector, one per line. Built in code; no model. */
  facts: string[]
  /** Done or past: drawn dim. */
  dim?: boolean
  /** A line BIM can be asked, put in the compose well (never sent on its own). */
  ask?: string
  /** On a turn: the reply's Trace, for the Thought popup. */
  traceId?: string
  /** On a date node: the local day (YYYY-MM-DD), so you can tell BIM about that day. */
  day?: string
  /** On a proposal node: the card and the change, so it can be accepted from the graph. */
  proposal?: { planId: string; effectId: string }
  /** How many records this node stands for, when recorded `same-as` links joined more than one. */
  records?: number
  /** Distance from the center along the drawn edges (0 is the center). Set by `vault.ts`. */
  hop?: number
  /** On a claim: its strength after fade, 0 to 1 (0.5 is no lean). Drawn as size. */
  strength?: number
  /** Brain2 keeps a page (a moda) on this: how many claims sit on it. */
  page?: { modaId: string; claims: number }
}

export interface GraphEdge {
  a: string
  b: string
  label?: string
  /** To a proposal node: drawn dashed. */
  proposed?: boolean
  /** The other item names the center in its words but has no link to it yet. BIM GRAPH offers Link it. */
  unlinked?: boolean
  /** How the line is drawn (KNOWLEDGE_GRAPH_PLAN KG-V2). Absent reads as `link`. */
  line?: EdgeLine
  /** `derived`: worked out by a rule or a transitive relation, not stored. Absent reads as recorded. */
  order?: "recorded" | "derived"
  /** On a derived edge: the rule id or trait that made it. */
  proof?: string
}

/**
 * Line grammar. part: part-of / parts. depends: needs, waits on, depends on. evidence: supports / refutes.
 * about: a claim and what it is about. list: sits in a list. attr: the center's own dates, steps, notes, files. same: a recorded `same-as`.
 * maybe: two records with the same name and kind, not joined yet. mention: names it, no link. link: any other relation.
 */
export type EdgeLine = "part" | "depends" | "evidence" | "list" | "attr" | "same" | "maybe" | "mention" | "about" | "link"

export interface MemoryGraph {
  centerId: string
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const CAP = { children: 14, steps: 10, links: 16, notes: 4, mentions: 10, chatMentions: 4, turns: 12, namedPerTurn: 4, evidencePerTurn: 3 }

const cut = (text: string, n: number) => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat
}

const dayOf = (value: unknown): string | undefined => {
  if (!value) return undefined
  const d = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(d.getTime())) return undefined
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" })
}

/** The local day of a date value, YYYY-MM-DD. */
const isoDay = (value: unknown): string | undefined => {
  if (!value) return undefined
  const d = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(d.getTime())) return undefined
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

const isPast = (value: unknown, now: Date) => {
  const d = value instanceof Date ? value : value ? new Date(String(value)) : null
  return !!d && !Number.isNaN(d.getTime()) && d.getTime() < now.getTime()
}

/** Person, project (has children or steps), or a plain item. */
export function kindOfItem(item: ItemRecord, all: readonly ItemRecord[]): GraphNodeKind {
  if (item.type === "claim") return "claim"
  if (item.personProfile || item.type === "person") return "person"
  if (item.type === "location") return "place"
  if (item.subtasks?.length || all.some((t) => t.parentTaskId === item.id)) return "project"
  return "item"
}

/** A question BIM can take for this kind of node. The person edits it before sending. */
export function askFor(kind: GraphNodeKind, label: string): string {
  switch (kind) {
    case "person":
      return `When did I last see ${label}, and is there anything I owe them?`
    case "place":
      return `Who and what is at ${label}?`
    case "project":
      return `What is the state of ${label}: what is done, what is left, and what should I do next?`
    case "hub":
      return "What have we talked about today?"
    default:
      return `Tell me about ${label}.`
  }
}

/** The code brief for one item: status, due, steps done, notes. */
export function itemFacts(item: ItemRecord, all: readonly ItemRecord[], now = new Date()): string[] {
  const facts: string[] = []
  const kids = all.filter((t) => t.parentTaskId === item.id)
  const steps = item.subtasks ?? []
  facts.push(item.completed ? `done${item.completedDate ? ` ${dayOf(item.completedDate)}` : ""}` : item.status ? `status: ${item.status}` : `stage: ${item.stage}`)
  if (item.deadline) facts.push(`due ${dayOf(item.deadline)}${!item.completed && isPast(item.deadline, now) ? " · overdue" : ""}`)
  if (item.scheduledDate) facts.push(`scheduled ${dayOf(item.scheduledDate)}${item.scheduledTime ? ` ${item.scheduledTime}` : ""}`)
  if (kids.length) facts.push(`${kids.filter((k) => k.completed).length} of ${kids.length} parts done`)
  if (steps.length) facts.push(`${steps.filter((s) => s.completed).length} of ${steps.length} steps done`)
  if (item.estimatedDuration) facts.push(`about ${item.estimatedDuration} min`)
  if (item.why) facts.push(`why: ${cut(item.why, 90)}`)
  const p = item.personProfile
  if (p?.relation) facts.push(`relation: ${p.relation}`)
  if (p?.dateMet) facts.push(`met ${p.dateMetEstimated ? "about " : ""}${p.dateMet}`)
  if (p?.address?.text) facts.push(`lives: ${cut(p.address.text, 70)}`)
  const lastSeen = (p?.interactions ?? []).filter((i) => i.saw).map((i) => i.date).sort().at(-1)
  if (lastSeen) facts.push(`last seen ${dayOf(`${lastSeen}T12:00:00`)}`)
  const placeAddress = item.type === "location" ? item.attributes?.address : undefined
  if (typeof placeAddress === "string" && placeAddress) facts.push(`address: ${cut(placeAddress, 70)}`)
  // A person's standing notes (the Notes attribute): the facts told about them, one per line.
  const standing = item.attributes?.notes
  if (typeof standing === "string") for (const row of standing.split("\n").map((r) => r.trim()).filter(Boolean).slice(0, 4)) facts.push(`· ${cut(row, 90)}`)
  const lastNote = item.noteLog?.length ? item.noteLog[item.noteLog.length - 1] : undefined
  if (lastNote) facts.push(`note ${lastNote.date}: ${cut(lastNote.text, 90)}`)
  else if (item.notes) facts.push(`note: ${cut(item.notes, 90)}`)
  return stripSecretsDeep(facts)
}

/** One item and everything around it. Unknown center: an empty graph. */
export function itemGraph(
  centerId: string,
  all: readonly ItemRecord[],
  lists: readonly Pick<List, "id" | "name">[] = [],
  now = new Date(),
  lines: readonly BimLine[] = [],
): MemoryGraph {
  // `\secret` spans never become a node, a fact, or a "mentions" link (`docs/SECRETS.md`).
  all = stripSecretsDeep(all)
  lines = stripSecretsDeep(lines)
  const byId = new Map(all.map((t) => [t.id, t]))
  const center = byId.get(centerId)
  if (!center) return { centerId, nodes: [], edges: [] }
  const nodes = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  const seen = new Set<string>()

  const itemNode = (item: ItemRecord): GraphNode => {
    const kind = kindOfItem(item, all)
    const label = itemTitle(item) || "Untitled"
    return { id: item.id, kind, label, itemId: item.id, facts: itemFacts(item, all, now), dim: item.completed, ask: askFor(kind, label) }
  }
  const add = (node: GraphNode, label: string | undefined, line: EdgeLine, extra?: Pick<GraphEdge, "unlinked">) => {
    if (!nodes.has(node.id)) nodes.set(node.id, node)
    const key = `${centerId}>${node.id}`
    if (node.id === centerId || seen.has(key)) return
    seen.add(key)
    edges.push({ a: centerId, b: node.id, label, line, ...extra })
  }

  nodes.set(center.id, itemNode(center))

  const parent = center.parentTaskId ? byId.get(center.parentTaskId) : undefined
  if (parent) add(itemNode(parent), "part of", "part")

  for (const kid of all.filter((t) => t.parentTaskId === center.id).slice(0, CAP.children)) add(itemNode(kid), "part", "part")

  for (const step of (center.subtasks ?? []).slice(0, CAP.steps))
    add({ id: `step:${center.id}:${step.id}`, kind: "step", label: cut(step.description || "step", 40), facts: [step.completed ? "done" : "open", ...(step.estimatedDuration ? [`about ${step.estimatedDuration} min`] : [])], dim: step.completed }, "step", "attr")

  for (const edge of egoEdges(center, all).slice(0, CAP.links)) {
    const other = byId.get(edge.otherId)
    if (other) add(itemNode(other), edge.relation.replace(/-/g, " "), edge.family === "evidence" ? "evidence" : edge.relation === "same-as" ? "same" : "link")
  }

  const refs: [string[] | undefined, string, EdgeLine][] = [
    [center.dependencies, "needs", "depends"],
    [center.awaitIds, "waits on", "depends"],
    [center.resourceIds, "resource", "link"],
  ]
  for (const [ids, label, line] of refs)
    for (const id of ids ?? []) {
      const other = byId.get(id)
      if (other) add(itemNode(other), label, line)
    }

  const listName = new Map(lists.map((l) => [l.id, l.name]))
  for (const id of center.lists ?? []) {
    const name = listName.get(id)
    if (name) add({ id: `list:${id}`, kind: "list", label: name, facts: [`${all.filter((t) => t.lists?.includes(id)).length} items in this list`] }, "in", "list")
  }

  if (center.deadline) add({ id: `date:due:${center.id}`, kind: "date", label: `due ${dayOf(center.deadline)}`, facts: [isPast(center.deadline, now) && !center.completed ? "overdue" : "deadline"], dim: center.completed, day: isoDay(center.deadline) }, "deadline", "attr")
  if (center.scheduledDate) add({ id: `date:sched:${center.id}`, kind: "date", label: `${dayOf(center.scheduledDate)}${center.scheduledTime ? ` ${center.scheduledTime}` : ""}`, facts: ["scheduled"], day: isoDay(center.scheduledDate) }, "scheduled", "attr")

  // A person's address, unless a Location item linked to them already says it; and the days you saw them.
  const profile = center.personProfile
  const address = profile?.address?.text?.trim()
  if (address && ![...nodes.values()].some((n) => n.kind === "place" && n.label.toLowerCase() === address.toLowerCase()))
    add({ id: `place:${center.id}`, kind: "place", label: cut(address, 34), facts: [`address (${profile!.address!.precision})`, address] }, "lives at", "attr")
  const sightings = (profile?.interactions ?? []).filter((i) => i.saw).sort((a, b) => b.date.localeCompare(a.date)).slice(0, CAP.notes)
  for (const s of sightings) add({ id: `seen:${center.id}:${s.id}`, kind: "date", label: `saw ${dayOf(`${s.date}T12:00:00`)}`, facts: [s.date, ...(s.text ? [s.text] : [])], day: s.date }, "saw", "attr")

  const notes = (center.noteLog ?? []).slice(-CAP.notes).reverse()
  for (const note of notes) add({ id: `note:${center.id}:${note.id}`, kind: "note", label: cut(note.text, 34), facts: [`${note.date}${note.time ? ` ${note.time}` : ""}`, note.text] }, "note", "attr")
  if (!notes.length && center.notes) add({ id: `note:${center.id}:notes`, kind: "note", label: cut(center.notes, 34), facts: [center.notes] }, "note", "attr")

  for (const res of (center.resources ?? []).slice(0, 4)) {
    const name = (res as { name?: string; caption?: string }).caption || (res as { name?: string }).name || "file"
    add({ id: `res:${center.id}:${name}:${res.addedAt}`, kind: "resource", label: cut(name, 30), facts: [`attached ${dayOf(res.addedAt) ?? ""}`.trim()] }, "file", "attr")
  }

  // Items that name this one in their title, notes or description ("Mail Foxtide CDs" → Foxtide CDs).
  // A title found all over the vault ("Done", "Coffee") is a word, not a name: it suggests nothing.
  const title = itemTitle(center).trim()
  // Your own person's title is a word for you ("self", "me"), not a name: it suggests nothing either.
  if (title.length >= 4 && !isSelfPerson(center) && !isCommonTitle(title, all)) {
    const self = [{ name: title.toLowerCase(), id: center.id }]
    let n = 0
    for (const t of all) {
      if (n >= CAP.mentions) break
      if (t.id === center.id || nodes.has(t.id)) continue
      const text = [itemTitle(t), t.notes ?? "", t.taskDescription ?? ""].join("\n")
      if (!namedIn(text, self, 1).length) continue
      add(itemNode(t), "mentions it", "mention", { unlinked: true })
      n++
    }
    // Chat turns of yours that named it, newest first.
    const turns = lines.filter((l) => l.who === "you" && namedIn(l.text, self, 1).length).slice(-CAP.chatMentions).reverse()
    for (const you of turns)
      add({ id: `turn:${you.id}`, kind: "turn", label: cut(you.text, 28), facts: [`you said: ${cut(you.text, 200)}`, dayOf(you.at) ?? ""].filter(Boolean), ask: `About what I said ("${cut(you.text, 80)}"): ` }, "said in chat", "mention")
  }

  return { centerId, nodes: [...nodes.values()], edges }
}

/** Names to look for in chat: titles of 3 to 40 characters, and a person's first name when no other person shares it. */
export function nameIndex(all: readonly ItemRecord[]): { name: string; id: string }[] {
  const out: { name: string; id: string }[] = []
  const firsts = new Map<string, string[]>()
  for (const t of all) {
    const title = itemTitle(t).trim()
    if (title.length < 3 || title.length > 40) continue
    if (t.completed && !t.personProfile) continue
    out.push({ name: title.toLowerCase(), id: t.id })
    if (t.personProfile && !t.personProfile.self) {
      const first = title.split(/\s+/)[0].toLowerCase()
      if (first.length >= 3 && first !== title.toLowerCase()) firsts.set(first, [...(firsts.get(first) ?? []), t.id])
    }
  }
  for (const [name, ids] of firsts) if (ids.length === 1) out.push({ name, id: ids[0] })
  // Longest first, so "Foxtide CDs" wins over "Foxtide".
  return out.sort((a, b) => b.name.length - a.name.length)
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Item ids named in `text`, longest names first, at most `cap`. Whole words only. */
export function namedIn(text: string, index: readonly { name: string; id: string }[], cap = CAP.namedPerTurn): string[] {
  const low = text.toLowerCase()
  const ids: string[] = []
  for (const { name, id } of index) {
    if (ids.length >= cap) break
    if (ids.includes(id) || !low.includes(name)) continue
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}($|[^\\p{L}\\p{N}])`, "u").test(low)) ids.push(id)
  }
  return ids
}

/** Share of items whose words hold a title, past which the title reads as a common word and names nothing. */
export const COMMON_TITLE_SHARE = 0.02
/** Fewer hits than this never count as common, so a small vault still gets suggestions. */
export const COMMON_TITLE_MIN = 6

/**
 * True when `title` turns up, as a whole word, in more than `COMMON_TITLE_SHARE` of the other items'
 * titles, notes and descriptions (and in at least `COMMON_TITLE_MIN`). A frequency rule, not a word list.
 */
export function isCommonTitle(title: string, all: readonly ItemRecord[]): boolean {
  const low = title.trim().toLowerCase()
  if (!low) return true
  const limit = Math.max(COMMON_TITLE_MIN, Math.floor(all.length * COMMON_TITLE_SHARE))
  const self = [{ name: low, id: "_" }]
  let hits = 0
  for (const t of all) {
    if (itemTitle(t).trim().toLowerCase() === low) continue
    const text = [itemTitle(t), t.notes ?? "", t.taskDescription ?? ""].join("\n")
    if (!text.toLowerCase().includes(low) || !namedIn(text, self, 1).length) continue
    if (++hits >= limit) return true
  }
  return false
}

/** Items whose title holds the query, for the graph's search. People and projects first. */
export function searchItems(query: string, all: readonly ItemRecord[], cap = 8): ItemRecord[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const rank = (t: ItemRecord) => (t.personProfile ? 0 : t.subtasks?.length ? 1 : 2) + (t.completed ? 3 : 0) + (itemTitle(t).toLowerCase().startsWith(q) ? 0 : 0.5)
  return all
    .filter((t) => itemTitle(t).toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, cap)
}
