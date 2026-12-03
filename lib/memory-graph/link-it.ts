/**
 * lib/memory-graph/link-it.ts — Obsidian's unlinked-mention **Link**, for items
 * (TN-O1, `docs/TEXT_NETWORK_PLAN.md`).
 *
 * On BIM GRAPH an item that names the center in its title or notes is drawn
 * with the edge "mentions it" (`itemGraph`, `unlinked: true`). Link it writes
 * one recorded `mentioned` link from that item to the center, through
 * `commitItemEdit`, as one undo step. Nothing else changes; the words stay.
 */
import { commitItemEdit } from "@/lib/commit-item-edit"
import { runAsAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { registerItemWriteSurface } from "@/lib/item-write-source"
import { addLink } from "@/lib/links"
import type { ItemLink, ItemRecord } from "@/lib/types"

registerItemWriteSurface({ id: "bim-graph-link-it", label: "BIM GRAPH link it" })

export const MENTION_RELATION = "mentioned"

/** The new links array, or null when the link is already there or would point at itself. */
export function mentionLinks(from: Pick<ItemRecord, "id" | "links">, toId: string): ItemLink[] | null {
  const next = addLink(from.links, MENTION_RELATION, toId, from.id)
  return next.length === (from.links ?? []).length ? null : next
}

/** Write `from` mentioned `to`. Returns false when nothing was written. */
export function linkMention(from: ItemRecord, to: ItemRecord): boolean {
  const links = mentionLinks(from, to.id)
  if (!links) return false
  runAsAction(`Link ${itemTitle(from) || "item"} to ${itemTitle(to) || "item"}`, () =>
    commitItemEdit(from.id, { links }, { surface: "bim-graph-link-it" }),
  )
  return true
}
