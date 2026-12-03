/**
 * lib/test-runs/ops.ts — Read test runs: heads, flips between two runs, pass rate over time (pure)
 */

import { NEURON_DATA, type CaseStatus, type TestCase, type TestNeuron, type TestRun, type TestRunHead } from "./types"

/** Text for a neuron's `data`: strings as they are, objects as JSON, cut to `cap`. */
export function cut(value: unknown, cap = NEURON_DATA): string | undefined {
  if (value === undefined || value === null || value === "") return undefined
  let s: string
  if (typeof value === "string") s = value
  else {
    try {
      s = JSON.stringify(value)
    } catch {
      s = String(value)
    }
  }
  return s.length > cap ? `${s.slice(0, cap)}…[+${s.length - cap}]` : s
}

export function headOf(run: TestRun): TestRunHead {
  const { cases, ...rest } = run
  let pass = 0
  let fail = 0
  let neurons = 0
  for (const c of cases) {
    if (c.status === "pass") pass++
    else if (c.status === "fail" || c.status === "error") fail++
    neurons += c.neurons.length
  }
  return { ...rest, n: cases.length, pass, fail, other: cases.length - pass - fail, neurons }
}

/** Pass share over the cases that had a right answer (pass + fail + error + decline). `null` when none did. */
export function passRate(h: Pick<TestRunHead, "pass" | "fail" | "n" | "other">): number | null {
  const judged = h.pass + h.fail
  return judged ? h.pass / judged : null
}

export type Flip = "gained" | "lost" | "same-pass" | "same-fail" | "changed" | "new" | "gone"

export interface CaseDiff {
  id: string
  input: string
  before?: TestCase
  after?: TestCase
  flip: Flip
}

const right = (s: CaseStatus) => s === "pass"
const judged = (s: CaseStatus) => s === "pass" || s === "fail" || s === "error" || s === "decline"

/** Lines two runs up by case id (or, failing that, exact wording) and names the cases that flipped. */
export function diffRuns(before: TestRun, after: TestRun): CaseDiff[] {
  const key = (c: TestCase) => c.id
  const byId = new Map(before.cases.map((c) => [key(c), c]))
  const byInput = new Map(before.cases.map((c) => [c.input, c]))
  const used = new Set<TestCase>()
  const out: CaseDiff[] = []
  for (const a of after.cases) {
    const b = byId.get(key(a)) ?? byInput.get(a.input)
    if (b) used.add(b)
    let flip: Flip
    if (!b) flip = "new"
    else if (judged(a.status) && judged(b.status)) flip = right(a.status) === right(b.status) ? (right(a.status) ? "same-pass" : "same-fail") : right(a.status) ? "gained" : "lost"
    else flip = (a.got ?? "") === (b.got ?? "") && a.status === b.status ? "same-pass" : "changed"
    out.push({ id: a.id, input: a.input, before: b, after: a, flip })
  }
  for (const b of before.cases) if (!used.has(b)) out.push({ id: b.id, input: b.input, before: b, flip: "gone" })
  const order: Record<Flip, number> = { lost: 0, gained: 1, changed: 2, new: 3, gone: 4, "same-fail": 5, "same-pass": 6 }
  return out.sort((x, y) => order[x.flip] - order[y.flip])
}

export interface SetSeries {
  set: string
  title: string
  source: TestRun["source"]
  runs: number
  /** Oldest first. */
  points: { id: string; at: string; rate: number | null; n: number }[]
  last: TestRunHead
}

/** Every set, its runs oldest first with a pass rate each. Newest set first. */
export function seriesOf(heads: TestRunHead[]): SetSeries[] {
  const by = new Map<string, TestRunHead[]>()
  for (const h of heads) by.set(h.set, [...(by.get(h.set) ?? []), h])
  const out: SetSeries[] = []
  for (const [set, hs] of by) {
    const sorted = [...hs].sort((a, b) => a.at.localeCompare(b.at))
    const last = sorted[sorted.length - 1]!
    out.push({ set, title: last.title, source: last.source, runs: sorted.length, last, points: sorted.map((h) => ({ id: h.id, at: h.at, rate: passRate(h), n: h.n })) })
  }
  return out.sort((a, b) => b.last.at.localeCompare(a.last.at))
}

/** Neurons as a tree in time order, each with its depth. Same rule as the scorecard's `neuronTree`. */
export function neuronTree(neurons: TestNeuron[]): { n: TestNeuron; depth: number }[] {
  const ids = new Set(neurons.map((n) => n.id))
  const kids = new Map<string | undefined, TestNeuron[]>()
  for (const n of neurons) {
    const key = n.parent && ids.has(n.parent) ? n.parent : undefined
    kids.set(key, [...(kids.get(key) ?? []), n])
  }
  const out: { n: TestNeuron; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (parent: string | undefined, depth: number) => {
    for (const n of [...(kids.get(parent) ?? [])].sort((a, b) => a.t0 - b.t0)) {
      if (seen.has(n.id)) continue
      seen.add(n.id)
      out.push({ n, depth })
      walk(n.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return out
}

export interface HeadFilter {
  q?: string
  sources?: Set<string>
  agent?: string
  model?: string
  tag?: string
  /** Runs with at least one failing case, or with none. */
  result?: "any" | "fails" | "clean"
  from?: string
  to?: string
}

export function filterHeads(heads: TestRunHead[], f: HeadFilter): TestRunHead[] {
  const q = f.q?.trim().toLowerCase()
  return heads.filter((h) => {
    if (f.sources?.size && !f.sources.has(h.source)) return false
    if (f.agent && h.agent !== f.agent) return false
    if (f.model && !h.models.includes(f.model)) return false
    if (f.tag && !h.tags.includes(f.tag)) return false
    if (f.result === "fails" && !h.fail) return false
    if (f.result === "clean" && h.fail) return false
    if (f.from && h.at.slice(0, 10) < f.from) return false
    if (f.to && h.at.slice(0, 10) > f.to) return false
    if (q && !`${h.title} ${h.set} ${h.variant ?? ""} ${h.models.join(" ")} ${h.tags.join(" ")}`.toLowerCase().includes(q)) return false
    return true
  })
}
