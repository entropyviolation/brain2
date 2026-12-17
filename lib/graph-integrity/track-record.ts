/**
 * lib/graph-integrity/track-record.ts — Each writer's track record, and the tripwire that turns auto-apply off (G5)
 *
 * Graph integrity G5 (`docs/GRAPH_INTEGRITY_PLAN.md`). One row per writer (a BIMBY's name, the Gardener) per week:
 * structural writes made, Accepts and Nos on its proposals, writes the person reverted (G4), and writes kept.
 * The tripwire reads that table and says which writer must stop applying by itself, and why:
 *
 *   floor  kept over (written + No) for the last `floorWeeks` weeks fell under the floor
 *   spike  this week's reverts are at least `spikeMin` and `spikeFactor` times the weeks before
 *   cap    the last night's writes passed the writer's cap (G8's "a night's unseen writes", folded in here)
 *
 * Floors and caps are the person's settings (`settings.ts`), never code numbers. Pure: the caller reads the ledger.
 */
import type { GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { machineWrites, type ReversalRow } from "./reversal"

const DAY_MS = 86_400_000

/** The person's tripwire settings. Defaults live in `settings.ts`. */
export interface TripwireSettings {
  /** Kept share under which auto-apply turns off (0–1). */
  floor: number
  /** Weeks the floor reads. */
  floorWeeks: number
  /** Fewer writes than this in those weeks is too little to judge. */
  minWritten: number
  /** A week needs at least this many reverts to count as a spike. */
  spikeMin: number
  /** …and this many times the mean of the weeks before. */
  spikeFactor: number
  /** Most writes one writer may make in one night. */
  nightCap: number
  /** Per-writer caps that override `nightCap`. */
  caps?: Record<string, number>
}

export interface WriterWeek {
  writer: string
  /** Local Monday, `YYYY-MM-DD`. */
  week: string
  /** Structural writes made (lists, links, types placed, items made). */
  written: number
  /** Proposals the person accepted (the Gardener's card). */
  accepted: number
  /** Proposals the person said No to. */
  no: number
  /** Writes the person undid inside the window (G4). */
  reverted: number
  /** Written and not reverted. */
  kept: number
}

export type TripWhy = "floor" | "spike" | "cap"

export interface Trip {
  writer: string
  why: TripWhy
  at: string
  /** The plain line the morning card shows. */
  line: string
}

/** Monday of the local week `iso` falls in. */
export function weekOf(iso: string): string {
  const d = new Date(iso)
  const back = (d.getDay() + 6) % 7
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back)
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(m.getDate()).padStart(2, "0")}`
}

/** The Gardener's proposals are filed under its writer name, the same name its writes carry. */
export const GARDENER_WRITER = "Gardener"

/**
 * The weekly table, newest week last. `ledger` is the item history (all items); `reversals` the G4 rows;
 * `verdicts` the Gardener's card verdicts. Weeks with nothing for a writer are left out.
 */
export function trackRecord(
  ledger: Record<string, readonly ItemActivityEntry[]>,
  reversals: readonly ReversalRow[],
  verdicts: readonly GardenerVerdictRow[],
): WriterWeek[] {
  const rows = new Map<string, WriterWeek>()
  const row = (writer: string, week: string) => {
    const key = `${writer}|${week}`
    let r = rows.get(key)
    if (!r) rows.set(key, (r = { writer, week, written: 0, accepted: 0, no: 0, reverted: 0, kept: 0 }))
    return r
  }
  // Week by week: machineWrites counts since a time; split the ledger by week first.
  const byWeek = new Map<string, Record<string, ItemActivityEntry[]>>()
  for (const [itemId, list] of Object.entries(ledger)) {
    if (!Array.isArray(list)) continue
    for (const r of list) {
      if (!r?.at) continue
      const w = weekOf(r.at)
      const bucket = byWeek.get(w) ?? {}
      ;(bucket[itemId] ??= []).push(r)
      byWeek.set(w, bucket)
    }
  }
  for (const [week, part] of byWeek) for (const [writer, n] of machineWrites(part)) row(writer, week).written += n
  for (const r of reversals) row(r.writer, weekOf(r.at)).reverted += 1
  for (const v of verdicts) {
    if (v.verdict === "accept") row(GARDENER_WRITER, weekOf(v.at)).accepted += 1
    else if (v.verdict === "dismiss") row(GARDENER_WRITER, weekOf(v.at)).no += 1
  }
  for (const r of rows.values()) r.kept = Math.max(0, r.written - r.reverted)
  return [...rows.values()].sort((a, b) => (a.week === b.week ? a.writer.localeCompare(b.writer) : a.week < b.week ? -1 : 1))
}

/** Kept over (written + No): what the person let stand, out of everything the writer did or asked. Null when idle. */
export function keptRate(weeks: readonly Pick<WriterWeek, "written" | "no" | "reverted">[]): number | null {
  let written = 0
  let no = 0
  let reverted = 0
  for (const w of weeks) {
    written += w.written
    no += w.no
    reverted += w.reverted
  }
  const of = Math.max(written, reverted) + no
  return of ? (of - no - reverted) / of : null
}

const pct = (x: number) => `${Math.round(x * 100)}%`

/**
 * Which writers trip tonight. `auto` names the writers that apply by themselves now: a writer that only proposes
 * has nothing to turn off. `nightWrites` is each writer's writes in the last night. `now` sets this week.
 */
export function tripwires(
  table: readonly WriterWeek[],
  nightWrites: ReadonlyMap<string, number>,
  auto: ReadonlySet<string>,
  settings: TripwireSettings,
  now: Date,
): Trip[] {
  const at = now.toISOString()
  const thisWeek = weekOf(at)
  const out: Trip[] = []
  for (const writer of auto) {
    const mine = table.filter((r) => r.writer === writer)
    const cap = settings.caps?.[writer] ?? settings.nightCap
    const night = nightWrites.get(writer) ?? 0
    if (night > cap) {
      out.push({ writer, why: "cap", at, line: `${writer} wrote ${night} times last night, over its cap of ${cap}.` })
      continue
    }
    const current = mine.find((r) => r.week === thisWeek)
    const before = mine.filter((r) => r.week < thisWeek).slice(-3)
    const usual = before.length ? before.reduce((n, r) => n + r.reverted, 0) / before.length : 0
    if (current && current.reverted >= settings.spikeMin && current.reverted >= settings.spikeFactor * Math.max(usual, 1)) {
      out.push({ writer, why: "spike", at, line: `${writer}: you undid ${current.reverted} of its writes this week (usually ${Math.round(usual * 10) / 10}).` })
      continue
    }
    const since = weekOf(new Date(now.getTime() - (settings.floorWeeks - 1) * 7 * DAY_MS).toISOString())
    const recent = mine.filter((r) => r.week >= since)
    const done = recent.reduce((n, r) => n + r.written + r.no, 0)
    const rate = keptRate(recent)
    if (done >= settings.minWritten && rate !== null && rate < settings.floor)
      out.push({ writer, why: "floor", at, line: `${writer}: you kept ${pct(rate)} of its work over ${settings.floorWeeks} weeks, under your floor of ${pct(settings.floor)}.` })
  }
  return out
}
