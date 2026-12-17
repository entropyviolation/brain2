/**
 * lib/memory-graph/about.ts — "Tell me everything you know about X", answered from the graph (pure)
 *
 * The GRAPH tab asks this of any node. It is a question, never a log line. The answer is read, not guessed: the
 * item's own facts, the beliefs Brain2 holds about it (the moda page and its claims, strongest first), what it
 * is linked to (by the line's own label), and how often you name it in chat. A gap is said as a gap.
 */

import { itemTitle } from "@/lib/item-utils"
import type { RelationDef } from "@/lib/links"
import type { RelationRule } from "@/lib/graph/relation-rules"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord, List } from "@/lib/types"
import { isCommonTitle, namedIn } from "./build"
import { vaultGraph } from "./vault"

/** The words after "tell me everything you know about", or null. */
export function readAboutWords(text: string): string | null {
  const t = text.trim()
  if (!/\babout\b/i.test(t)) return null
  const m = /(?:tell me|show me|what do (?:you|we) know|remind me)[^?.!]*?\babout\s+(.{2,60}?)[?.!\s]*$/i.exec(t)
  return m ? m[1]!.trim() : null
}

/** The one item whose title is `words`, or null when none, several, or the title is a common word. */
export function itemNamed(words: string, items: readonly ItemRecord[]): ItemRecord | null {
  const q = words.trim().toLowerCase().replace(/^(?:the|my)\s+/, "")
  if (q.length < 2) return null
  const pool = items.filter((t) => t.type !== "moda" && t.type !== "sensor" && !t.personProfile?.self)
  const hits = pool.filter((t) => itemTitle(t).trim().toLowerCase() === q)
  if (hits.length !== 1) return null
  return isCommonTitle(q, pool) ? null : hits[0]!
}

export interface AboutInput {
  item: ItemRecord
  items: readonly ItemRecord[]
  lists?: readonly Pick<List, "id" | "name">[]
  defs?: readonly RelationDef[]
  rules?: readonly RelationRule[]
  lines?: readonly BimLine[]
  now?: Date
}

export function aboutAnswer(input: AboutInput): { text: string; evidence: string[]; itemIds: string[] } {
  const { item } = input
  const title = itemTitle(item) || "Untitled"
  const g = vaultGraph({ centerId: item.id, items: input.items, lists: input.lists, defs: input.defs, rules: input.rules, lines: input.lines, now: input.now })
  const center = g.nodes.find((n) => n.id === g.centerId)
  const near = new Set(g.edges.filter((e) => e.a === item.id || e.b === item.id).flatMap((e) => [e.a, e.b]))
  const label = (a: string, b: string) => g.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.label
  const claims = g.nodes.filter((n) => n.kind === "claim" && near.has(n.id)).sort((a, b) => Math.abs((b.strength ?? 0.5) - 0.5) - Math.abs((a.strength ?? 0.5) - 0.5))
  const linked = g.nodes.filter((n) => n.id !== item.id && n.kind !== "claim" && n.kind !== "proposal" && near.has(n.id))
  const index = [{ name: title.toLowerCase(), id: item.id }]
  const said = (input.lines ?? []).filter((l) => l.who === "you" && namedIn(l.text, index, 1).length).length

  const out = [`■ ${title.toUpperCase()}${center ? ` · ${center.kind}` : ""}`]
  if (center?.facts.length) out.push(center.facts.join(" · "))
  if (claims.length) out.push(`What Brain2 believes about it:\n${claims.slice(0, 6).map((c) => `· ${c.facts[0]} (${Math.round((c.strength ?? 0.5) * 100)}%)`).join("\n")}`)
  if (linked.length) out.push(`Linked to:\n${linked.slice(0, 12).map((n) => `· ${n.label}${label(item.id, n.id) ? ` (${label(item.id, n.id)})` : ""}`).join("\n")}`)
  if (said) out.push(`You have named it in ${said} line${said === 1 ? "" : "s"} of chat.`)
  if (!claims.length && !linked.length) out.push(`I hold nothing linked to it yet. Say "tell BIM about ${title}: …" to teach me.`)
  return { text: out.join("\n\n"), evidence: [`item ${item.id}`, ...claims.map((c) => `claim ${c.id}`)], itemIds: [item.id, ...linked.map((n) => n.itemId ?? n.id)] }
}
