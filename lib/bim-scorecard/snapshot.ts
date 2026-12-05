/**
 * lib/bim-scorecard/snapshot.ts — Store snapshots, their diff, and a write expectation graded against it (pure)
 *
 * `store-diff.ts` reads the live stores into a `StoreSnapshot`. Here: `diffSnapshots` (added, removed, changed per
 * store), `parseWriteExpect` (the short form a JSONL row carries), `gradeDiff` (did the turn write what the line
 * asked for, and only that) and `diffNeurons` (one `check` neuron per store, for the Test runs page).
 */

import type { Neuron } from "./card"

/** One item, block, cell, timer or chat, cut to what a diff reads. */
export interface StoreRecord {
  id: string
  label: string
  /** The list, stage, date, kind or collection it sits in. */
  where?: string
  done?: boolean
  /** Anything else that counts as a change (a block's minutes, a cell's value). */
  extra?: string
  /**
   * What a Tracking block carries besides its pen (`fieldTagsOf` in `store-diff.ts`): `mood`, `company`, `place`,
   * `intake`, `link`, and `text-log` for a block on the plain Text log pen. Read by `fields.ts`.
   */
  tags?: string[]
}

export type StoreSnapshot = Record<string, StoreRecord[]>

export interface StoreChange {
  added: StoreRecord[]
  removed: StoreRecord[]
  /** After-records whose label, place, done or extra changed. */
  changed: StoreRecord[]
}

/** Only the stores that changed. */
export type StoreDiff = Record<string, StoreChange>

const same = (a: StoreRecord, b: StoreRecord) =>
  a.label === b.label && a.where === b.where && !!a.done === !!b.done && a.extra === b.extra && (a.tags ?? []).join() === (b.tags ?? []).join()

/**
 * Stores that drop their oldest records as new ones come (the ingest log keeps a fixed number of events). A
 * removal there is the cap, not the turn, so it is not counted.
 */
const CAPPED = new Set(["log"])

export function diffSnapshots(before: StoreSnapshot, after: StoreSnapshot): StoreDiff {
  const out: StoreDiff = {}
  for (const store of new Set([...Object.keys(before), ...Object.keys(after)])) {
    // A store that could not be read on one side is not a change.
    if (!before[store] || !after[store]) continue
    const was = new Map(before[store]!.map((r) => [r.id, r]))
    const now = new Map(after[store]!.map((r) => [r.id, r]))
    const added = [...now.values()].filter((r) => !was.has(r.id))
    const removed = CAPPED.has(store) ? [] : [...was.values()].filter((r) => !now.has(r.id))
    const changed = [...now.values()].filter((r) => was.has(r.id) && !same(was.get(r.id)!, r))
    if (added.length || removed.length || changed.length) out[store] = { added, removed, changed }
  }
  return out
}

/**
 * What one store should show after the line. `op` `+` counts added records, `-` removed, `~` changed, `=` records
 * present after the turn (new or already there: "scallops is on the cooking list", whatever the vault held). `min`/`max`
 * bound the count of records that match `where` and `label` (lower-case substrings). `"none"` in the short form
 * is `{ store: "*", op: "+", min: 0, max: 0 }`: nothing added, removed or changed anywhere.
 */
export interface WriteExpect {
  store: string
  op: "+" | "-" | "~" | "="
  min: number
  max: number
  where?: string
  label?: string
}

/**
 * The short form a JSONL row carries, one expectation per string:
 * `"lists +1 grocery 'miso'"`, `"lists +4 grocery"`, `"timers +0-1"`, `"chats ~1 'grocery and cooking'"`,
 * `"todo +1 'book'"`, `"lists =1 cooking 'scallops'"`, `"none"`. The word after the count is `where`; a quoted part is `label`.
 */
export function parseWriteExpect(s: string): WriteExpect {
  const t = s.trim()
  if (/^none$/i.test(t)) return { store: "*", op: "+", min: 0, max: 0 }
  const m = t.match(/^([\w*-]+)\s+([+\-~=])(\d+)(?:-(\d+))?(?:\s+([^'"“]+?))?(?:\s*["'“](.+?)["'”])?\s*$/)
  if (!m) throw new Error(`bad write expectation: ${s}`)
  const min = Number(m[3])
  return { store: m[1]!, op: m[2] as WriteExpect["op"], min, max: m[4] ? Number(m[4]) : min, ...(m[5] ? { where: m[5].trim().toLowerCase() } : {}), ...(m[6] ? { label: m[6].toLowerCase() } : {}) }
}

export function formatWriteExpect(w: WriteExpect): string {
  if (w.store === "*") return "none"
  const n = w.min === w.max ? `${w.min}` : `${w.min}-${w.max}`
  return [w.store, `${w.op}${n}`, w.where, w.label ? `"${w.label}"` : undefined].filter(Boolean).join(" ")
}

const pick = (c: StoreChange, op: Exclude<WriteExpect["op"], "=">) => (op === "+" ? c.added : op === "-" ? c.removed : c.changed)

const matches = (w: WriteExpect) => (r: StoreRecord) => (!w.where || (r.where ?? "").toLowerCase().includes(w.where)) && (!w.label || r.label.toLowerCase().includes(w.label))

/** For `=` expectations: how many records match each one in a snapshot taken after the turn. Keyed by `formatWriteExpect`. */
export function presentCounts(after: StoreSnapshot, expects: WriteExpect[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const w of expects) if (w.op === "=") out[formatWriteExpect(w)] = (after[w.store] ?? []).filter(matches(w)).length
  return out
}

function countMatching(diff: StoreDiff, w: WriteExpect, present?: Record<string, number>): number {
  if (w.op === "=") return present?.[formatWriteExpect(w)] ?? 0
  const stores = w.store === "*" ? Object.keys(diff) : [w.store]
  let n = 0
  for (const s of stores) {
    const c = diff[s]
    if (!c) continue
    if (w.store === "*") {
      n += c.added.length + c.removed.length + c.changed.length
      continue
    }
    n += pick(c, w.op as Exclude<WriteExpect["op"], "=">).filter(matches(w)).length
  }
  return n
}

export interface WriteCheck {
  expect: string
  got: number
  ok: boolean
}

export interface WriteGrade {
  ok: boolean
  checks: WriteCheck[]
  /** The diff in one line per store: `lists +2 -0 ~0`. */
  summary: string[]
}

/** One line per changed store, its records named: `lists +1 (grocery) “miso”`. */
export function summarizeDiff(diff: StoreDiff): string[] {
  return Object.entries(diff).map(([s, c]) => {
    const parts: string[] = []
    const name = (r: StoreRecord) => `“${r.label.slice(0, 40)}”${r.where ? ` (${r.where.slice(0, 30)})` : ""}`
    if (c.added.length) parts.push(`+${c.added.length} ${c.added.slice(0, 4).map(name).join(", ")}`)
    if (c.removed.length) parts.push(`-${c.removed.length} ${c.removed.slice(0, 4).map(name).join(", ")}`)
    if (c.changed.length) parts.push(`~${c.changed.length} ${c.changed.slice(0, 4).map(name).join(", ")}`)
    return `${s} ${parts.join(" · ")}`
  })
}

/** Every expectation must hold. Stores the line said nothing about may change (a plain log beside a filing). */
export function gradeDiff(diff: StoreDiff, expects: WriteExpect[], present?: Record<string, number>): WriteGrade {
  const checks = expects.map((w) => {
    const got = countMatching(diff, w, present)
    return { expect: formatWriteExpect(w), got, ok: got >= w.min && got <= w.max }
  })
  return { ok: checks.every((c) => c.ok), checks, summary: summarizeDiff(diff) }
}

/**
 * One `check` neuron per store that changed or was expected to (`actor: "store · lists"`), placed at the end of the
 * turn. `ok` when the store met every expectation on it (or had none), `fail` when it did not.
 */
export function diffNeurons(diff: StoreDiff, expects: WriteExpect[] | undefined, at: number, present?: Record<string, number>): Neuron[] {
  const stores = new Set([...Object.keys(diff), ...(expects ?? []).map((w) => w.store)])
  const out: Neuron[] = []
  for (const s of stores) {
    const mine = (expects ?? []).filter((w) => w.store === s)
    const c = s === "*" ? undefined : diff[s]
    const g = mine.length ? gradeDiff(s === "*" ? diff : c ? { [s]: c } : {}, mine, present) : null
    const line = s === "*" ? (summarizeDiff(diff).join(" | ") || "nothing changed") : c ? summarizeDiff({ [s]: c })[0]!.slice(s.length + 1) : "nothing changed"
    out.push({
      id: `store:${s}`,
      kind: "check",
      actor: s === "*" ? "store · any" : `store · ${s}`,
      t0: at,
      t1: at,
      status: g ? (g.ok ? "ok" : "fail") : "ok",
      note: g ? `${line} · expected ${g.checks.map((x) => `${x.expect} (got ${x.got})`).join(", ")}` : line,
      ...(c ? { data: JSON.stringify(c).slice(0, 4000) } : {}),
    })
  }
  return out
}
