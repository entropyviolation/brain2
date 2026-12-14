/**
 * lib/memory-graph/top-mentions.ts — what you bring up most
 *
 * Pure. Counts, across every line of yours in the chat log, how many lines name each item (titles and a
 * person's unique first name, whole words: `nameIndex` / `namedIn`). Code counts; no model. Machinery items
 * (moda, sensor) and your own person are skipped, and so is a title that reads as a common word.
 */

import { itemTitle } from "@/lib/item-utils"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord } from "@/lib/types"
import { isCommonTitle, nameIndex, namedIn } from "./build"

export interface TopMention {
  id: string
  label: string
  /** Lines of yours that named it. */
  count: number
  kind: "person" | "place" | "project" | "item"
}

export function topMentions(lines: readonly BimLine[], items: readonly ItemRecord[], limit = 12): TopMention[] {
  const pool = items.filter((t) => t.type !== "moda" && t.type !== "sensor" && !t.personProfile?.self)
  const index = nameIndex(pool)
  const counts = new Map<string, number>()
  for (const l of lines) {
    if (l.who !== "you" || !l.text.trim()) continue
    for (const id of namedIn(l.text, index, 8)) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const byId = new Map(pool.map((t) => [t.id, t]))
  const out: TopMention[] = []
  for (const [id, count] of [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const t = byId.get(id)
    if (!t || count < 2) continue
    const label = itemTitle(t).trim()
    if (isCommonTitle(label, pool)) continue
    out.push({ id, label, count, kind: t.personProfile ? "person" : t.type === "location" ? "place" : t.subtasks?.length ? "project" : "item" })
    if (out.length >= limit) break
  }
  return out
}
