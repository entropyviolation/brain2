/**
 * lib/operation-bimby/rename.ts — "Change the name of the operation to 'Holiday Reel'"
 *
 * Pure. Reads a rename said to one operation's BIMBY, or said in BIM chat with
 * the old name ("rename christmas cards to holiday reel"). Returns the new name
 * as said (quotes off), or null.
 */

const LEAD =
  /^(?:please\s+|can you\s+|could you\s+)?(?:change|update|set|switch)\s+(?:the\s+)?(?:operation(?:'s)?\s+|project(?:'s)?\s+|its\s+|this\s+operation(?:'s)?\s+)?name(?:\s+of\s+(?:the\s+|this\s+)?(?:operation|project|op))?\s+(?:to|as)\s+(.+)$|^(?:please\s+)?(?:rename|retitle|call)\s+(?:the\s+|this\s+)?(?:operation|project|op|it)\s+(?:to\s+|as\s+)?(.+)$|^(?:please\s+)?rename\s+(.+?)\s+(?:operation\s+|project\s+)?(?:to|as)\s+(.+)$/i

function unquote(text: string): string {
  return text
    .trim()
    .replace(/[.!]+$/, "")
    .replace(/\s+(?:or something like that|or similar|please|instead)$/i, "")
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .trim()
}

export interface RenameAsk {
  /** The old name, when it was said ("rename X to Y"). */
  from?: string
  to: string
}

export function readRename(said: string): RenameAsk | null {
  const line = said.trim()
  if (!line || line.length > 160 || line.includes("\n")) return null
  const m = LEAD.exec(line)
  if (!m) return null
  if (m[2] && /\s+to\s+/i.test(m[2]) && !/^["'“‘]/.test(m[2].trim())) {
    const cut = m[2].toLowerCase().lastIndexOf(" to ")
    const from = unquote(m[2].slice(0, cut))
    const to = unquote(m[2].slice(cut + 4))
    return from && to && to.length <= 80 ? { from, to } : null
  }
  if (m[1] || m[2]) {
    const to = unquote(m[1] ?? m[2]!)
    return to && to.length <= 80 ? { to } : null
  }
  const from = unquote(m[3]!).replace(/^(?:the\s+)?/i, "").replace(/\s+(?:operation|project)$/i, "")
  const to = unquote(m[4]!)
  return from && to && to.length <= 80 ? { from, to } : null
}

/** In an operation's own BIMBY tab: the new name, whatever the old name said. */
export function readRenameAsk(said: string): string | null {
  return readRename(said)?.to ?? null
}
