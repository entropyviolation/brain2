/**
 * lib/graph/color-groups.ts — Obsidian's graph color groups, for item graphs
 * (TN-O3, `docs/TEXT_NETWORK_PLAN.md`).
 *
 * A group is a query and an ink slot. The first group whose query matches a
 * node gives its ink. The slot is a number, not a color: each surface paints
 * it in its own inks (CRT lamps on BIM GRAPH, house plastics on the Atlas
 * paper). Pure. Docs keeps its own groups in `lib/doc-topics.ts`.
 *
 * Query words, all must hold (case ignored):
 * - a plain word: in the title, notes, or tags
 * - `#tag`: one of the item's tags
 * - `title:word`: in the title
 * - `is:person` (or project, place, item, list, date, note, …): the node kind
 */
import { matchesTopicQuery } from "@/lib/doc-topics"
import { itemTitle } from "@/lib/item-utils"
import type { ItemRecord } from "@/lib/types"

export interface ColorGroup {
  query: string
  /** 0 to `GROUP_INK_COUNT - 1`. */
  ink: number
}

export const GROUP_INK_COUNT = 4
export const GROUP_MAX = 8

export interface GroupSubject {
  title: string
  text: string
  tags: readonly string[]
  /** Node kind, or several (an Atlas item is `item` and its type, such as `person`). Read by `is:`. */
  kind?: string | readonly (string | undefined)[]
}

/** What a group query reads on an item. */
export function itemSubject(item: ItemRecord, kind?: GroupSubject["kind"]): GroupSubject {
  const log = (item.noteLog ?? []).map((n) => n.text).join(" ")
  return {
    title: itemTitle(item) || "",
    text: [item.notes ?? "", item.taskDescription ?? "", log].join(" "),
    tags: (item.tags ?? []).map((t) => t.replace(/^#/, "")),
    kind,
  }
}

export function matchesGroupQuery(query: string, subject: GroupSubject): boolean {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const kinds = words.filter((w) => /^is:/i.test(w)).map((w) => w.slice(3).toLowerCase())
  const own = new Set((Array.isArray(subject.kind) ? subject.kind : [subject.kind]).filter(Boolean).map((k) => String(k).toLowerCase()))
  if (kinds.some((k) => !own.has(k))) return false
  const rest = words.filter((w) => !/^is:/i.test(w)).join(" ")
  return matchesTopicQuery(rest, subject)
}

/** The ink slot of the first group that matches, or undefined. Blank queries never match. */
export function groupInkFor(subject: GroupSubject, groups: readonly ColorGroup[]): number | undefined {
  for (const g of groups) {
    if (!g.query.trim()) continue
    if (matchesGroupQuery(g.query, subject)) return clampInk(g.ink)
  }
  return undefined
}

export function clampInk(ink: number): number {
  const n = Math.floor(Number(ink) || 0)
  return ((n % GROUP_INK_COUNT) + GROUP_INK_COUNT) % GROUP_INK_COUNT
}
