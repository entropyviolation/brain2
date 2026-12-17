/**
 * lib/graph/source-node.ts — One address for a source (idea 1, idea 10)
 *
 * A saved link, a PDF or other item, a message, and a painted block each get
 * one address a formulation can cite. The same address is what the source
 * page lists under "what still reads this".
 */
import { FORMULATION_ATTR, type FormulationItem } from "@/lib/graph/formulation"

export interface SourceRef {
  messageId?: string
  blockId?: string
  /** A saved URL. Scheme and host are lowercased; the path keeps its case. No trailing slash. */
  url?: string
  /** A Source item, a PDF item, or any other item the sentence cites. */
  itemId?: string
}

function prefix(id: string, kind: string): string {
  const trimmed = id.trim()
  return trimmed.startsWith(`${kind}:`) ? trimmed : `${kind}:${trimmed}`
}

/** Scheme and host lowercased, path as written, trailing slashes dropped. Paths can be case-sensitive. */
function normalUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)(.*)$/i.exec(trimmed)
  return match ? `${match[1].toLowerCase()}${match[2]}` : trimmed.toLowerCase()
}

/** The address a formulation cites. Message, then block, then URL, then item. */
export function sourceAddress(ref: SourceRef): string {
  if (ref.messageId?.trim()) return prefix(ref.messageId, "message")
  if (ref.blockId?.trim()) return prefix(ref.blockId, "block")
  if (ref.url?.trim()) return `url:${normalUrl(ref.url)}`
  if (ref.itemId?.trim()) return prefix(ref.itemId, "source")
  return ""
}

/** `source:<id>` and the bare item id are the same node. */
export function sameSource(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  const bare = (value: string) => value.replace(/^source:/, "")
  return bare(a) === bare(b)
}

export interface SourceReader {
  id: string
  title: string
  how: string
  /** Stated, last seen, or ended date, when the item has one. */
  last?: string
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/**
 * Formulations, beliefs, claims, and any other item whose link cites this
 * address. Order is derived from the links you stored. Nothing is written.
 */
export function whatReadsSource(items: readonly FormulationItem[], address: string): SourceReader[] {
  if (!address) return []
  const out: SourceReader[] = []
  for (const item of items) {
    const hits = (item.links ?? []).filter((link) => sameSource(link.targetId, address) || link.targetId === address)
    if (!hits.length) continue
    const attrs = item.attributes ?? {}
    const last = text(attrs[FORMULATION_ATTR.until]) || text(attrs.seenLast) || text(attrs[FORMULATION_ATTR.stated]) || undefined
    out.push({
      id: item.id,
      title: item.title?.trim() || text(attrs[FORMULATION_ATTR.statement]) || item.id,
      how: hits.map((link) => link.relation).join(", "),
      ...(last ? { last } : {}),
    })
  }
  out.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  return out
}
