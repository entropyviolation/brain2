/**
 * lib/agents/bimby-misses.ts — One row per BIMBY chat request, so misses can be counted (soft parse plan S0)
 *
 * A BIMBY chat reads each new request as a tool or as nothing. Every such request becomes one small row: which
 * BIMBY, the line's id, what it was read as, the list in focus, the day. No words of the line: they stay in the
 * chat and its Trace, found by the line id. A row whose `read` is `none` or `error` is a miss. The chat sends
 * rows through `lib/bim-flow/archive.ts` (kind `bimby-turn`); the hub files them in `data/bimby-misses/`.
 * `npm run bimby:misses` prints the miss rate per BIMBY per week. Pure.
 * Plan: `docs/BIMBY_SOFT_PARSE_PLAN.md` S0.
 */

export interface BimbyTurnRow {
  /** The BIMBY's short name, as in its Blueprint id (`lists-helper`). */
  bimby: string
  /** Where the line lives: `<chat id>:<turn id>`. */
  lineId: string
  /** The tool the line was read as, or the intent kind (`none`, `error`, `help`, `focus`, `undo`). */
  read: string
  /** The list the chat was working in, if any. */
  focusList?: string
  /** What the soft parse made of a code miss: the tool it read, `ask` for a question, `none` when it could not. */
  soft?: string
  /** Local day, `YYYY-MM-DD`. */
  day: string
}

export const MISS_READS = new Set(["none", "error"])

export const isMiss = (row: Pick<BimbyTurnRow, "read">): boolean => MISS_READS.has(row.read)

const pad = (n: number) => String(n).padStart(2, "0")
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function bimbyTurnRow(bimby: string, chatId: string, turnId: number | string, read: string, focusList: string | undefined, at: Date, soft?: string): BimbyTurnRow {
  return { bimby, lineId: `${chatId}:${turnId}`, read, ...(focusList ? { focusList } : {}), ...(soft ? { soft } : {}), day: localDay(at) }
}
