/**
 * lib/open-loops/loops.ts — Open loops: what you set going and has not come back yet (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §10, slice S3. A loop is an arrow from the row that opened it to the row that closes
 * it. Its kind says what opens it and what may close it (`kinds.ts`): a plan of yours, a promise in a text, a
 * request someone texted you, a want, a wait on someone, a wonder, an expectation. Saying it again renews it. A
 * later Stream row that closes it is kept as the reason. One that never closes fades after its kind's lifespan.
 *
 * This is the Zeigarnik effect and Lewin's tension systems made into records: an unfinished act keeps a tension
 * until it is closed, and the open ones are what come back to mind (`cues.ts`). Expectations close with a verdict,
 * right or wrong, so your own forecasts can be scored against what happened (`calibration`).
 *
 * Compiled on read: the Stream is the truth and this is a view of it. What you decide about a loop (not a loop,
 * done, right, wrong) is a told row of its own (`keep.ts`), passed in as `decisions`. Machine rows (law 11) are
 * never read.
 */
import { contentWords, overlap } from "@/lib/follow-through/read"
import type { Hedge } from "@/lib/follow-through/types"
import type { StreamRow } from "@/lib/stream/stream"
import { KINDS, openingsIn, sameThing, type LoopKind, type Opening } from "./kinds"

export { closeByOf, closes, intentionsIn, type CloseBy, type LoopKind } from "./kinds"

const DAY_MS = 86_400_000

export interface LoopMention {
  /** The row's address, a reason you can open (law 2). */
  address: string
  at: string
  day: string
  /** The sentence as said. */
  said: string
}

export type Verdict = "right" | "wrong"

export interface OpenLoop {
  /** Stable: the first mention's address and the opening's place in it. */
  id: string
  /** Kind and words, for decisions kept across reads. */
  key: string
  kind: LoopKind
  /** The thing, in your words, plan words removed. */
  what: string
  /** The firmest way it was ever said. */
  hedge: Hedge
  /** Said with "now", "about to", "tonight": a loop for today only, unless said again another day. */
  soon: boolean
  closeBy: import("./kinds").CloseBy
  /** The person on the other side: who you promised, who asked, who you wait on. */
  with?: string
  mentions: LoopMention[]
  /** Distinct days it was said on. */
  days: number
  status: "open" | "closed" | "faded"
  /** The row that closed it, or your own word (`told`). */
  closedBy?: { address: string; at: string; text: string; source: StreamRow["source"] | "told" }
  /** Expectations: how sure you said you were (0–1), the day it should hold by, and how it came out. */
  confidence?: number
  due?: string
  verdict?: Verdict
  /** Days from the first mention to now. */
  age: number
  /** Days since the last mention. */
  quiet: number
}

/** What you decided about a loop, by its `key`. A told row of its own (`keep.ts`). */
export interface LoopDecision {
  decision: "not-a-loop" | "done" | "right" | "wrong" | "keep"
  at: string
  /** The claim item that holds it. */
  itemId?: string
}

/** The same thing said in other words keys the same: content words, sorted. */
export function loopKey(kind: LoopKind, what: string): string {
  return `${kind}|${contentWords(what).sort().join(" ")}`
}

const HEDGE_RANK: Record<Hedge, number> = { maybe: 0, will: 1, must: 2 }

type Working = OpenLoop & { lastAt: string }

function close(loop: Working, row: StreamRow, verdict?: Verdict) {
  loop.status = "closed"
  loop.closedBy = { address: row.address, at: row.at, text: row.text, source: row.source }
  if (verdict) loop.verdict = verdict
}

/**
 * Read loops from Stream rows of any number of days (`rows` need not be sorted), with their status at `now`.
 * Newest mention first. `decisions` are yours and win over the rows.
 */
export function readLoops(rows: readonly StreamRow[], now: Date, decisions: ReadonlyMap<string, LoopDecision> = new Map()): OpenLoop[] {
  const sorted = [...rows].filter((r) => !r.machine).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  // Learning II: a loop you said was not one teaches the reader. The same words never open a loop again.
  const refused = [...decisions].filter(([, d]) => d.decision === "not-a-loop").map(([key]) => key)
  const isRefused = (o: Opening) => refused.some((key) => key.startsWith(`${o.kind}|`) && sameThing(key.slice(o.kind.length + 1), contentWords(o.what).sort().join(" ")))
  const loops: Working[] = []
  for (const row of sorted) {
    for (const loop of loops) {
      if (loop.status !== "open" || row.at <= loop.mentions[0]!.at) continue
      const shut = KINDS[loop.kind].closes(row, loop)
      if (shut) close(loop, row, shut === true ? undefined : shut)
    }
    // An expectation with a day passes or fails on that day (`kinds.ts`, expect).
    for (const loop of loops) if (loop.status === "open" && loop.due && row.day > loop.due) settleDue(loop, row.at)
    for (const o of openingsIn(row)) {
      if (isRefused(o)) continue
      const mention: LoopMention = { address: row.address, at: row.at, day: row.day, said: o.said }
      const live = loops.find((l) => l.kind === o.kind && l.status === "open" && !expired(l, row.at) && sameThing(l.what, o.what))
      if (live) {
        if (!live.mentions.some((m) => m.address === mention.address)) live.mentions.push(mention)
        if (HEDGE_RANK[o.hedge] > HEDGE_RANK[live.hedge]) live.hedge = o.hedge
        live.soon = live.soon && o.soon
        live.lastAt = row.at
        continue
      }
      const n = loops.filter((l) => l.mentions[0]!.address === row.address).length
      loops.push({
        id: `${row.address}#${n}`,
        key: loopKey(o.kind, o.what),
        kind: o.kind,
        what: o.what,
        hedge: o.hedge,
        soon: o.soon,
        closeBy: o.closeBy,
        ...(o.with ? { with: o.with } : {}),
        ...(o.confidence != null ? { confidence: o.confidence } : {}),
        ...(o.due ? { due: o.due } : {}),
        mentions: [mention],
        days: 1,
        status: "open",
        age: 0,
        quiet: 0,
        lastAt: row.at,
      })
    }
  }
  const nowIso = now.toISOString()
  const t = now.getTime()
  return loops
    .map(({ lastAt, ...loop }) => {
      const days = new Set(loop.mentions.map((m) => m.day)).size
      const soon = loop.soon && days === 1
      const working = { ...loop, soon, days, lastAt } as Working
      if (working.status === "open" && working.due && localDay(now) > working.due) settleDue(working, nowIso)
      if (working.status === "open" && expired(working, nowIso)) working.status = "faded"
      applyDecision(working, decisions.get(working.key))
      const { lastAt: last, ...out } = working
      return {
        ...out,
        age: Math.max(0, Math.floor((t - Date.parse(loop.mentions[0]!.at)) / DAY_MS)),
        quiet: Math.max(0, Math.floor((t - Date.parse(last)) / DAY_MS)),
      } satisfies OpenLoop
    })
    .filter((l) => decisions.get(l.key)?.decision !== "not-a-loop")
    .sort((a, b) => (a.mentions.at(-1)!.at < b.mentions.at(-1)!.at ? 1 : -1))
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** A dated expectation about something to be done: done by then is right; the day passing first is wrong. */
function settleDue(loop: Working, at: string) {
  if (loop.kind !== "expect" || !KINDS.expect.doing?.(loop.what)) return
  loop.status = "closed"
  loop.verdict = "wrong"
  loop.closedBy = { address: `day:${loop.due}`, at, text: `${loop.due} passed`, source: "told" }
}

function applyDecision(loop: Working, d: LoopDecision | undefined) {
  if (!d) return
  if (d.decision === "done" || d.decision === "right" || d.decision === "wrong") {
    loop.status = "closed"
    loop.closedBy = { address: d.itemId ?? `told:${loop.key}`, at: d.at, text: d.decision === "done" ? "you said done" : `you said ${d.decision}`, source: "told" }
    if (d.decision !== "done") loop.verdict = d.decision
  }
  if (d.decision === "keep" && loop.status === "faded") loop.status = "open"
}

function expired(loop: Pick<Working, "kind" | "hedge" | "soon" | "lastAt" | "due">, at: string): boolean {
  const life = KINDS[loop.kind].life(loop)
  return Date.parse(at) - Date.parse(loop.lastAt) > life * DAY_MS
}

/** Kinds that are yours to do: they can be put off and forgotten. Wants, waits, wonders and expectations cannot. */
export const DUTY_KINDS: ReadonlySet<LoopKind> = new Set(["intend", "promise", "asked"])
const duty = (l: OpenLoop) => DUTY_KINDS.has(l.kind)

/** Still open and said on two or more days, the oldest and most said first: what you keep putting off. */
export function puttingOff(loops: readonly OpenLoop[]): OpenLoop[] {
  return loops.filter((l) => duty(l) && l.status === "open" && l.days >= 2 && l.age >= 3).sort((a, b) => b.days - a.days || b.age - a.age)
}

/**
 * What you may be forgetting: duties that went quiet without closing. Open ones not said for a week first, then
 * faded ones (most firmly said, then most said). Promises and asks lead their group: someone is waiting.
 * Same-day "soon" loops said once are left out: they were moments.
 */
export function forgetting(loops: readonly OpenLoop[]): OpenLoop[] {
  const owed = (l: OpenLoop) => (l.kind === "intend" ? 0 : 100)
  const firm = (l: OpenLoop) => owed(l) + HEDGE_RANK[l.hedge] * 10 + l.days
  const faded = loops.filter((l) => duty(l) && l.status === "faded" && !l.soon).sort((a, b) => firm(b) - firm(a) || a.quiet - b.quiet)
  const quiet = loops.filter((l) => duty(l) && l.status === "open" && !l.soon && l.quiet >= 7).sort((a, b) => owed(b) - owed(a) || b.quiet - a.quiet)
  return [...quiet, ...faded]
}

/** Loops whose words, sayings, or person name `about` ("Ada", "the merch"). */
export function loopsAbout(loops: readonly OpenLoop[], about: string): OpenLoop[] {
  const words = contentWords(about)
  if (!words.length) return [...loops]
  return loops.filter((l) => {
    const have = new Set(contentWords([l.what, l.with ?? "", ...l.mentions.map((m) => m.said)].join(" ")))
    return words.every((w) => have.has(w))
  })
}

// ── Calibration: your forecasts against what happened ───────────────────

export interface CalibrationBand {
  /** The words that set this confidence ("probably", "pretty sure"). */
  label: string
  confidence: number
  scored: number
  right: number
}

export interface Calibration {
  bands: CalibrationBand[]
  scored: number
  right: number
  /** Mean squared gap between how sure you said you were and what happened (Brier). 0 is perfect; 0.25 is a coin. */
  brier: number | null
  /** Said, not scored yet. */
  open: number
}

/**
 * How often what you expected came true, by how sure you said you were. Metacognition as a count: "probably" right
 * 5 of 8 says what your "probably" means. Nothing is judged; the bands are your own words.
 */
export function calibration(loops: readonly OpenLoop[]): Calibration {
  const expects = loops.filter((l) => l.kind === "expect")
  const scored = expects.filter((l) => l.verdict && l.confidence != null)
  const byBand = new Map<number, CalibrationBand>()
  let sq = 0
  for (const l of scored) {
    const c = l.confidence!
    const band = byBand.get(c) ?? { label: confidenceLabel(c), confidence: c, scored: 0, right: 0 }
    band.scored += 1
    if (l.verdict === "right") band.right += 1
    byBand.set(c, band)
    sq += Math.pow(c - (l.verdict === "right" ? 1 : 0), 2)
  }
  return {
    bands: [...byBand.values()].sort((a, b) => a.confidence - b.confidence),
    scored: scored.length,
    right: scored.filter((l) => l.verdict === "right").length,
    brier: scored.length ? sq / scored.length : null,
    open: expects.filter((l) => l.status === "open").length,
  }
}

export function confidenceLabel(c: number): string {
  return c <= 0.25 ? "doubt" : c <= 0.5 ? "maybe" : c <= 0.62 ? "guess" : c <= 0.68 ? "think" : c <= 0.75 ? "probably" : c <= 0.87 ? "pretty sure" : "sure"
}

/** Overlap either way, for callers that match a loop to a line. */
export const mentionsLoop = (loop: Pick<OpenLoop, "what">, text: string) => overlap(loop.what, text) >= 0.6
