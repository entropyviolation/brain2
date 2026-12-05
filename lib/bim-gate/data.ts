/**
 * lib/bim-gate/data.ts — Labelled lines as gate rows: dedupe, weight, split by day, and today's order beside them
 *
 * Pure. The live run (`gate.live.test.ts`) reads the gitignored sets and scorecards and hands them here; CI hands
 * the committed famous-name fixtures. Real lines never leave `data/`.
 *
 * - A line in several sets is one row. The row with a chat lane wins, then the newer one.
 * - A row's weight is its label confidence, halved every `HALF_LIFE_DAYS` before the newest training day.
 * - Splits are by day, never by line, so a line and its resend never sit on both sides.
 */

import { normLine } from "@/lib/verdict-replay/find"
import type { LabelledLine } from "@/lib/bim-scorecard/score"

export const HALF_LIFE_DAYS = 60

/** What today's first-come order did with the line, from the newest scorecard card that holds it. */
export interface OrderResult {
  lane: string
  laneRight: boolean
  chatLane?: string
  chatLaneRight?: boolean
  card: string
}

export interface GateRow {
  text: string
  key: string
  /** The coarse lane (`expectedLane`): `todo`, `ask`, `shopping`… */
  lane: string
  /** The BIM chat lane (`expectedChatLane`), when the set names one. */
  chatLane?: string
  confidence: number
  source: string
  /** Local `YYYY-MM-DD` the line was sent; missing for undated lines, which always train. */
  day?: string
  hour?: number
  order?: OrderResult
}

/** One scorecard row, as saved in `data/bim-scorecards/*.json`. */
export interface CardRow {
  text: string
  expected: string
  observed: string
  laneRight: boolean
  expectedChatLane?: string
  chatLane?: string
  chatLaneRight?: boolean
}

export interface CardFile {
  name: string
  at: string
  source: string
  variant: string
  rows: CardRow[]
}

function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Labelled lines from one set as rows. Lines with no text or no lane are left out. */
export function rowsOf(lines: LabelledLine[], source: string): GateRow[] {
  const out: GateRow[] = []
  for (const l of lines) {
    if (!l?.text?.trim() || !l.expectedLane) continue
    const at = l.ts ? new Date(l.ts) : null
    const dated = at && !Number.isNaN(at.getTime())
    out.push({
      text: l.text,
      key: normLine(l.text),
      lane: l.expectedLane,
      ...(l.expectedChatLane ? { chatLane: l.expectedChatLane } : {}),
      confidence: typeof l.labelConfidence === "number" ? l.labelConfidence : 1,
      source: l.source || source,
      ...(dated ? { day: localDay(at), hour: at.getHours() } : {}),
    })
  }
  return out
}

/** One row per line. The row with a chat lane wins, then the newer day, then the later set given. */
export function dedupe(rows: GateRow[]): GateRow[] {
  const best = new Map<string, GateRow>()
  for (const r of rows) {
    const had = best.get(r.key)
    if (!had) {
      best.set(r.key, r)
      continue
    }
    const score = (x: GateRow) => (x.chatLane ? 2 : 0) + ((x.day ?? "") >= (had.day ?? "") ? 1 : 0)
    if (score(r) >= score(had)) best.set(r.key, r)
  }
  return [...best.values()]
}

/** Label confidence, halved every `halfLife` days before `asOf`. Undated rows keep their confidence. */
export function weightOf(row: GateRow, asOf?: string, halfLife = HALF_LIFE_DAYS): number {
  if (!asOf || !row.day) return row.confidence
  const age = (Date.parse(asOf) - Date.parse(row.day)) / 86_400_000
  return row.confidence * Math.pow(0.5, Math.max(0, age) / halfLife)
}

export interface Split {
  train: GateRow[]
  test: GateRow[]
  testDays: string[]
}

/** The last `share` of days are the test; every other row, undated ones too, trains. */
export function splitLastDays(rows: GateRow[], share = 0.2): Split {
  const days = [...new Set(rows.flatMap((r) => (r.day ? [r.day] : [])))].sort()
  const testDays = days.slice(days.length - Math.max(1, Math.ceil(days.length * share)))
  const held = new Set(testDays)
  return { train: rows.filter((r) => !r.day || !held.has(r.day)), test: rows.filter((r) => r.day && held.has(r.day)), testDays }
}

/** `k` folds of whole, neighbouring days. Each fold is tested once and trained on the rest. */
export function dayFolds(rows: GateRow[], k = 5): Split[] {
  const days = [...new Set(rows.flatMap((r) => (r.day ? [r.day] : [])))].sort()
  const size = Math.ceil(days.length / k)
  const out: Split[] = []
  for (let i = 0; i < k; i++) {
    const testDays = days.slice(i * size, (i + 1) * size)
    if (!testDays.length) continue
    const held = new Set(testDays)
    out.push({ train: rows.filter((r) => !r.day || !held.has(r.day)), test: rows.filter((r) => r.day && held.has(r.day)), testDays })
  }
  return out
}

/** The card's set file name: "2026-12-04-since-nov-21.jsonl · vault" → "2026-12-04-since-nov-21.jsonl". */
export const cardSet = (source: string) => source.split(" · ")[0].trim()

/**
 * What today's order did with each line: from the newest code-only card of each set. Cards are read newest first,
 * and the first card that holds a line wins.
 */
export function orderFromCards(cards: CardFile[]): Map<string, OrderResult> {
  const out = new Map<string, OrderResult>()
  const newest = [...cards].filter((c) => c.variant === "code").sort((a, b) => b.at.localeCompare(a.at))
  for (const c of newest) {
    for (const r of c.rows) {
      const key = normLine(r.text ?? "")
      if (!key || out.has(key)) continue
      out.set(key, {
        lane: r.observed,
        laneRight: !!r.laneRight,
        ...(r.chatLane ? { chatLane: r.chatLane } : {}),
        ...(typeof r.chatLaneRight === "boolean" ? { chatLaneRight: r.chatLaneRight } : {}),
        card: c.name,
      })
    }
  }
  return out
}

/** Rows with today's order joined on, where a card holds the line. */
export function withOrder(rows: GateRow[], order: Map<string, OrderResult>): GateRow[] {
  return rows.map((r) => {
    const o = order.get(r.key)
    return o ? { ...r, order: o } : r
  })
}

export interface RowCounts {
  rows: number
  dated: number
  withChatLane: number
  withOrder: number
  days: number
  byLane: Record<string, number>
  byChatLane: Record<string, number>
  bySource: Record<string, number>
}

export function countRows(rows: GateRow[]): RowCounts {
  const tally = (pick: (r: GateRow) => string | undefined) => {
    const t: Record<string, number> = {}
    for (const r of rows) {
      const k = pick(r)
      if (k) t[k] = (t[k] ?? 0) + 1
    }
    return Object.fromEntries(Object.entries(t).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
  }
  return {
    rows: rows.length,
    dated: rows.filter((r) => r.day).length,
    withChatLane: rows.filter((r) => r.chatLane).length,
    withOrder: rows.filter((r) => r.order).length,
    days: new Set(rows.flatMap((r) => (r.day ? [r.day] : []))).size,
    byLane: tally((r) => r.lane),
    byChatLane: tally((r) => r.chatLane),
    bySource: tally((r) => r.source),
  }
}
