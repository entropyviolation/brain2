/**
 * lib/thought-see/line-text.ts — The words of a line, found again after the chat cap
 *
 * The night stores the text on the point. A book from before that looks the line up by id,
 * then by the time it was sent: the device chat drops lines past its cap, and a line that
 * was given a new id still carries the same time. Secret spans are cut here.
 */

import { stripSecretSpans } from "@/lib/secrets"

export type HeldLine = { id: string; at: string; text: string }

export function holdLines(lines: readonly { id?: string; at?: string; who?: string; text?: string }[]): {
  byId: Map<string, HeldLine>
  byAt: Map<string, HeldLine>
} {
  const byId = new Map<string, HeldLine>()
  const byAt = new Map<string, HeldLine>()
  for (const line of lines) {
    if (line.who && line.who !== "you") continue
    const text = stripSecretSpans(line.text ?? "").replace(/\s+/g, " ").trim()
    if (!line.id || !text) continue
    const held: HeldLine = { id: line.id, at: line.at ?? "", text }
    byId.set(line.id, held)
    if (held.at && !byAt.has(held.at)) byAt.set(held.at, held)
  }
  return { byId, byAt }
}

/** The first book that has this line, by id and then by the time it was sent. */
export function heldText(books: readonly { byId: Map<string, HeldLine>; byAt: Map<string, HeldLine> }[], id: string, at: string): string {
  for (const book of books) {
    const hit = book.byId.get(id) || (at ? book.byAt.get(at) : undefined)
    if (hit?.text) return hit.text
  }
  return ""
}
