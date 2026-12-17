/**
 * lib/follow-through/likely.ts — The Likely day (P1)
 *
 * Pure. A plan's forecast is the sum of each step's chance: a held `shownP` when the step has one,
 * otherwise the base-rate `pDone`. The steps most likely to slip each get one move (shrink, move to
 * the hour it usually gets done, pair, or drop it now on purpose). The hour is used only when the
 * ledger already has it; otherwise the step is shrunk. The move is said first. A step's own probability is not said:
 * showing "you will probably not do this" can make it true.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (P1).
 */
import { overlap } from "./read"
import type { PushBand, Rates } from "./predict"
import { allSteps, type Hedge, type Ledger } from "./types"

export type { PushBand }

/** A day tier, the same three the day plan uses. */
export type PlanTier = "must" | "important" | "rest"

const HEDGE: Record<PlanTier, Hedge> = { must: "must", important: "will", rest: "maybe" }

/** `must` stays must, important is said as will, if-time is maybe. */
export function hedgeForTier(tier: PlanTier): Hedge {
  return HEDGE[tier]
}

export type MoveKind = "shrink" | "move" | "pair" | "drop"

export type LikelyChoice = "keep" | "use" | "change"

export const LIKELY_CHOICES: { label: string; text: string; choice: LikelyChoice }[] = [
  { label: "Keep as is", text: "keep the plan as is", choice: "keep" },
  { label: "Use the likely day", text: "use the likely day", choice: "use" },
  { label: "Change", text: "change the plan", choice: "change" },
]

/** How small a shrunk step starts. The rest waits. */
export const SHRINK_MINUTES = 10

export interface LikelyItem {
  id: string
  title: string
  hedge: Hedge
  push: PushBand
  /** Minutes the plan gave it. */
  minutes?: number
  /** Minutes from midnight where the plan currently starts it. */
  startMin?: number
  /**
   * A chance already held for this step (`shownP`). Absent on a plan that has not been filed,
   * which uses the base-rate `pDone` instead.
   */
  p?: number
}

export interface Slip {
  itemId: string
  title: string
  move: MoveKind
  /** The move, with no probability on it. */
  line: string
  /** Set when the move is to place the step at an hour. */
  hour?: number
}

export interface LikelyDay {
  n: number
  /** Sum of each step's `pDone`. */
  expected: number
  /** `expected`, to the nearest step. */
  about: number
  slips: Slip[]
  /** The block for a reply. */
  text: string
  /** Empty when the plan already looks like a day that gets finished. */
  choices: { label: string; text: string }[]
}

export interface UsualHour {
  what: string
  hour: number
}

const round = (x: number) => Math.round(x * 1000) / 1000
const HEDGE_RANK: Record<Hedge, number> = { maybe: 0, will: 1, must: 2 }

/** Hours when this kind of step was confirmed done, from the person's own ledger. */
export function usualHours(l: Ledger): UsualHour[] {
  const atOf = new Map(l.actions.map((a) => [a.id, a.at]))
  const out: UsualHour[] = []
  for (const s of allSteps(l)) {
    if (s.standing !== "confirmed" || (s.verdict !== "done" && s.verdict !== "late") || !s.actionId) continue
    const at = atOf.get(s.actionId)
    if (!at) continue
    const hour = new Date(at).getHours()
    if (Number.isFinite(hour)) out.push({ what: s.what, hour })
  }
  return out
}

/** The hour this step usually gets done. Needs two matching past steps, so one day does not decide. */
export function usualHour(title: string, usual: readonly UsualHour[]): number | undefined {
  const hits = usual.filter((u) => overlap(title, u.what) >= 0.5 || overlap(u.what, title) >= 0.5)
  if (hits.length < 2) return undefined
  const hours = hits.map((h) => h.hour).sort((a, b) => a - b)
  return hours[Math.floor((hours.length - 1) / 2)]
}

const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`

function moveFor(item: LikelyItem, usual: readonly UsualHour[]): { move: MoveKind; hour?: number } {
  if (item.hedge === "maybe") return { move: "drop" }
  const hour = usualHour(item.title, usual)
  // The hour is used only when two past steps already say it, and it is still ahead.
  const ahead = hour !== undefined && (item.startMin === undefined || hour * 60 >= item.startMin + 90)
  if (ahead && hour !== undefined) return { move: "move", hour }
  // No past hour, or the usual hour has already passed: shrink anything that is still long or hard.
  // A step already at the small start is paired, since there is nothing left to cut.
  if (item.minutes !== undefined && item.minutes <= SHRINK_MINUTES && item.push !== "high") return { move: "pair" }
  return { move: "shrink" }
}

function slipLine(title: string, move: MoveKind, hour?: number): string {
  const name = `"${title}"`
  if (move === "drop") return `Drop ${name} now on purpose, so the rest of the day can happen.`
  if (move === "shrink") return `Start smaller on ${name}: the first ${SHRINK_MINUTES} minutes, then stop.`
  if (move === "move" && hour !== undefined) return `Put ${name} at ${clock(hour)}. That is the hour it usually gets done.`
  return `Pair ${name} with something you like.`
}

/**
 * The forecast for one plan. Null when there is nothing to sum (fewer than two steps).
 * Slips are named only when the expected count is short of the plan.
 */
export function likelyDay(items: readonly LikelyItem[], rates: Rates, usual: readonly UsualHour[] = []): LikelyDay | null {
  if (items.length < 2) return null
  const scored = items.map((item, i) => ({ item, i, p: round(item.p ?? rates.pDone(item.hedge, item.push)) }))
  const expected = round(scored.reduce((n, s) => n + s.p, 0))
  const about = Math.round(expected)
  const cap = items.length >= 5 ? 3 : items.length >= 3 ? 2 : 1
  const slips: Slip[] =
    about >= items.length
      ? []
      : [...scored]
          .sort((a, b) => a.p - b.p || HEDGE_RANK[a.item.hedge] - HEDGE_RANK[b.item.hedge] || b.i - a.i)
          .slice(0, cap)
          .map(({ item }) => {
            const picked = moveFor(item, usual)
            return { itemId: item.id, title: item.title, move: picked.move, ...(picked.hour !== undefined ? { hour: picked.hour } : {}), line: slipLine(item.title, picked.move, picked.hour) }
          })
  const count = `Likely day: about ${about} of ${items.length}.`
  const text = slips.length ? [count, ...slips.map((s) => s.line)].join("\n") : `${count} This one already looks like a day you finish.`
  return {
    n: items.length,
    expected,
    about,
    slips,
    text,
    choices: slips.length ? LIKELY_CHOICES.map(({ label, text: t }) => ({ label, text: t })) : [],
  }
}

const CHOICE_WORD: [RegExp, LikelyChoice][] = [
  [/^(?:keep(?:\s+it|\s+the\s+plan)?(?:\s+as\s+is)?|as\s+is)$/i, "keep"],
  [/^(?:use(?:\s+the\s+likely\s+day)?|likely\s+day)$/i, "use"],
  [/^(?:change(?:\s+the\s+plan)?)$/i, "change"],
]

/** The three keys, said back. Bare 1 / 2 / 3 count only where the reply numbered them. */
export function readLikelyChoice(text: string, opts?: { numbers?: boolean }): LikelyChoice | null {
  const t = text.trim().replace(/[.!]+$/, "")
  if (opts?.numbers && t === "1") return "keep"
  if (opts?.numbers && t === "2") return "use"
  if (opts?.numbers && t === "3") return "change"
  return CHOICE_WORD.find(([re]) => re.test(t))?.[1] ?? null
}

/** A line this module wrote. A second read of the plan skips these, so the moves are not new steps. */
export function isLikelyMoveLine(line: string): boolean {
  return /^(?:Drop ".+" now on purpose, so the rest of the day can happen\.|Start smaller on ".+": the first \d+ minutes, then stop\.|Put ".+" at \d{2}:00\. That is the hour it usually gets done\.|Pair ".+" with something you like\.)$/.test(line.trim())
}

/** The move lines under a plaintext plan, once. */
export function withLikelyMoves(text: string, day: LikelyDay): string {
  if (!day.slips.length) return text
  if (day.slips.some((s) => text.includes(s.line))) return text
  return `${text.trim()}\n\n${day.slips.map((s) => s.line).join("\n")}`
}
