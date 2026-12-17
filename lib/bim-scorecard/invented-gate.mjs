/**
 * lib/bim-scorecard/invented-gate.mjs — G10: a BIM loop fix may not raise the invented-write rate
 *
 * Graph integrity G10 (`docs/GRAPH_INTEGRITY_PLAN.md`). An invented write is a write to a room the line did not ask
 * for: `scoreLine` in `score.ts` puts it in each row's `invented`, and every saved scorecard keeps those rows
 * (`data/bim-scorecards/*.json`). The gate compares two cards of the same saved lines, the night's card on the code
 * before the fix and the card on the fix branch, over the lines both scored. More lines with an invented write,
 * and the fix is rejected with both numbers. Plain JS, so `scripts/bim-loop.mjs` can run it without a build.
 */

/**
 * @typedef {{ id?: string, text?: string, invented?: string[] }} CardRow
 * @typedef {{ source?: string, variant?: string, at?: string, rows?: CardRow[] }} Card
 * @typedef {{ n: number, invented: number, rate: number }} Side
 * @typedef {{ ok: boolean, before: Side, after: Side, newly: string[], line: string }} GateResult
 */

/** @param {CardRow} r */
const keyOf = (r) => r.text ?? r.id ?? ""

/**
 * The invented-write rate on one card's rows.
 * @param {readonly CardRow[]} rows
 * @returns {Side}
 */
export function inventedRate(rows) {
  const n = rows.length
  const invented = rows.filter((r) => (r.invented ?? []).length > 0).length
  return { n, invented, rate: n ? invented / n : 0 }
}

/** @param {Side} s */
const show = (s) => `${s.invented}/${s.n} (${(s.rate * 100).toFixed(1)}%)`

/**
 * Before and after, over the lines both cards scored.
 * @param {Card} before
 * @param {Card} after
 * @returns {GateResult}
 */
export function inventedGate(before, after) {
  const was = new Map((before.rows ?? []).map((r) => [keyOf(r), r]))
  const both = (after.rows ?? []).filter((r) => was.has(keyOf(r)))
  const b = inventedRate(both.map((r) => /** @type {CardRow} */ (was.get(keyOf(r)))))
  const a = inventedRate(both)
  const newly = both.filter((r) => (r.invented ?? []).length && !(was.get(keyOf(r))?.invented ?? []).length).map((r) => `${keyOf(r)} → ${(r.invented ?? []).join(", ")}`)
  const ok = a.invented <= b.invented
  return { ok, before: b, after: a, newly, line: `invented writes ${show(b)} → ${show(a)}: ${ok ? "passed" : "rejected"}` }
}

/**
 * Several comparisons at once (the loop set, and the same lines on the test account's vault).
 * Rejected when any one of them invents more writes.
 * @param {readonly { name: string, before: Card, after: Card }[]} sides
 */
export function inventedGates(sides) {
  const gates = sides.map((s) => ({ name: s.name, ...inventedGate(s.before, s.after) }))
  const ok = gates.every((g) => g.ok)
  const line = gates.map((g) => `${g.name}: ${g.line}`).join("; ") || "nothing to compare"
  const newly = gates.flatMap((g) => g.newly.map((l) => `${g.name}: ${l}`))
  return { ok, gates, line, newly }
}
