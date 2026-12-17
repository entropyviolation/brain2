/**
 * lib/context-bimby/brief.ts — What a long chat shows a model
 *
 * A short chat is read whole. Past the recent turns, your older lines are quoted as you said them and the
 * long replies in the middle are left out. Nothing is rewritten and nothing is written to the vault: a
 * summary a model composed would be a new memory, and this is only a shorter view of the chat.
 */

export interface BriefTurn {
  who: "you" | "bim"
  text: string
}

export interface EarlierBlock {
  /** The prompt block, or "" when there are no turns. */
  block: string
  /** Your older lines quoted in the block. */
  held: number
  /** Turns at the end, read as they are. */
  recent: number
  /** Turns not quoted and not in the recent window. */
  dropped: number
}

/** Recent turns kept whole. Matches the chat lane's usual thread. */
export const BRIEF_RECENT = 8
/** Your older lines quoted, nearest the recent window first in the count, oldest first in the block. */
export const BRIEF_HELD = 8
/** A BIM line longer than this, outside the recent window, is left out. A short one may be a question still open. */
const BIM_KEEP = 140

export interface BriefOpts {
  recent?: number
  held?: number
  /** Clip for a recent line, the same cut the chat lane used before. */
  clip?: number
  you?: string
  bim?: string
  title?: string
}

/**
 * The block a model reads in place of the whole thread. Pure.
 * Eight turns or fewer come back in the old shape, so a short chat's prompt does not change.
 */
export function earlierBlock(turns: readonly BriefTurn[], opts: BriefOpts = {}): EarlierBlock {
  const recentN = opts.recent ?? BRIEF_RECENT
  const heldN = opts.held ?? BRIEF_HELD
  const clip = opts.clip ?? 300
  const you = opts.you ?? "THEM"
  const bim = opts.bim ?? "BIM"
  const title = opts.title ?? "EARLIER IN THIS CHAT"
  if (!turns.length) return { block: "", held: 0, recent: 0, dropped: 0 }
  const line = (t: BriefTurn, n = clip) => `${t.who === "you" ? you : bim}: ${t.text.slice(0, n)}`
  if (turns.length <= recentN) {
    return { block: `${title}:\n${turns.map((t) => line(t)).join("\n")}`, held: 0, recent: turns.length, dropped: 0 }
  }
  const older = turns.slice(0, -recentN)
  const recent = turns.slice(-recentN)
  const yours: number[] = []
  const asked: number[] = []
  older.forEach((t, i) => {
    if (t.who === "you") yours.push(i)
    else if (t.text.trim().length > 0 && t.text.trim().length <= BIM_KEEP) asked.push(i)
  })
  const room = heldN - Math.min(yours.length, heldN)
  const keep = new Set<number>([...yours.slice(-heldN), ...(room ? asked.slice(-room) : [])])
  const heldLines = older.filter((_, i) => keep.has(i))
  const dropped = older.length - heldLines.length
  const parts = [
    heldLines.length ? `HELD FROM EARLIER (quoted, not rewritten):\n${heldLines.map((t) => line(t, t.who === "you" ? 220 : BIM_KEEP)).join("\n")}` : "",
    `${title}:\n${recent.map((t) => line(t)).join("\n")}`,
    dropped ? `(${dropped} earlier turn${dropped === 1 ? "" : "s"} left out)` : "",
  ].filter(Boolean)
  return { block: parts.join("\n"), held: heldLines.filter((t) => t.who === "you").length, recent: recent.length, dropped }
}

/** One line for the evidence fold. Empty when the chat was short enough to read whole. */
export function briefNote(block: Pick<EarlierBlock, "held" | "recent" | "dropped">): string {
  if (!block.dropped) return ""
  const held = block.held ? `${block.held} of your older lines quoted, ` : ""
  return `Earlier chat: ${held}the last ${block.recent} turns read, ${block.dropped} left out.`
}
