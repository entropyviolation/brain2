/**
 * tests/test-run-reporter.ts — Keep every vitest run as stored test runs
 *
 * One TestRun (`lib/test-runs/types.ts`) per `vitest run` (live model tests, `*.live.test.ts`, as a second run of
 * their own source): a case per test by its full name, its state and its time. A failed test is kept whole, each error
 * a neuron; a passed or skipped one is packed as `[file, name, state, ms]` (`packed`), which
 * `scripts/test-runs-api.mjs` opens back into cases. A full suite of ten thousand tests is about 1 MB. Appended to
 * the disk archive the app keeps (`data/bim-flow-runs/YYYY-MM-DD.jsonl`, kind `test-run`), so the Tests page
 * (`/lab/tests`) shows them beside the lab benches. Off when there is no `data/` folder (CI, a fresh clone) or when
 * `BRAIN2_TEST_RECORD=0`. A write that fails never fails the run.
 */

import fs from "node:fs"
import path from "node:path"
import type { Reporter, TestModule } from "vitest/node"
import type { CaseStatus, TestCase, TestRun } from "../lib/test-runs/types"

const ROOT = path.resolve(__dirname, "..")
const CUT = 4000
const cut = (s: string | undefined) => (s && s.length > CUT ? `${s.slice(0, CUT)}…[+${s.length - CUT}]` : s)

function stateOf(s: string): CaseStatus {
  if (s === "passed") return "pass"
  if (s === "failed") return "fail"
  return "skip"
}

export function runOfModule(m: TestModule, batch: string, at: string): TestRun | null {
  const rel = path.relative(ROOT, m.moduleId)
  const live = /\.live\.test\.[jt]sx?$/.test(rel)
  const cases: TestCase[] = []
  for (const t of m.children.allTests()) {
    const r = t.result()
    const d = t.diagnostic()
    const errors = r.state === "failed" ? (r.errors ?? []) : []
    cases.push({
      id: t.fullName,
      input: t.fullName,
      expected: "passes",
      got: r.state,
      status: stateOf(r.state),
      ms: Math.round(d?.duration ?? 0),
      tags: [rel.split("/").slice(0, 2).join("/")],
      ...(errors[0] ? { note: String(errors[0].message ?? "").slice(0, 200) } : {}),
      neurons: errors.map((e, i) => ({
        id: `e${i}`,
        kind: "error",
        actor: "assert",
        t0: 0,
        t1: Math.round(d?.duration ?? 0),
        status: "error",
        note: String(e.message ?? "").slice(0, 200),
        data: cut([e.message, e.diff, e.stack].filter(Boolean).join("\n\n")),
      })),
    })
  }
  if (!cases.length) return null
  return {
    v: 1,
    id: `vitest-${batch}-${rel}`,
    source: live ? "live-test" : "vitest",
    set: `vitest:${rel}`,
    title: rel,
    variant: `batch ${batch}`,
    at,
    ms: Math.round(m.diagnostic().duration),
    models: [],
    tags: [live ? "live" : "unit", rel.split("/")[0] ?? ""],
    origin: "vitest",
    cases,
  }
}

/** Passed and skipped tests as tuples; failed ones whole, ids led by their file. One record per source. */
export function packBatch(files: TestRun[], batch: string, at: string): TestRun[] {
  const out: TestRun[] = []
  for (const source of ["vitest", "live-test"] as const) {
    const mine = files.filter((f) => f.source === source)
    if (!mine.length) continue
    const names = mine.map((f) => f.title).sort()
    const packed: [string, string, "p" | "s", number][] = []
    const cases: TestCase[] = []
    for (const f of mine)
      for (const c of f.cases) {
        if (c.status === "pass" || c.status === "skip") packed.push([f.title, c.input, c.status === "pass" ? "p" : "s", c.ms ?? 0])
        else cases.push({ ...c, id: `${f.title} > ${c.id}`, tags: [f.title] })
      }
    out.push({
      v: 1,
      id: `vitest-${batch}${source === "live-test" ? "-live" : ""}`,
      source,
      set: suiteSet(names),
      title: suiteTitle(names, source),
      variant: `batch ${batch} · ${names.length} file${names.length === 1 ? "" : "s"}`,
      at,
      ms: mine.reduce((a, f) => a + (f.ms ?? 0), 0),
      models: [],
      tags: [source === "live-test" ? "live" : "unit"],
      origin: "vitest",
      cases,
      packed,
    } as TestRun & { packed: typeof packed })
  }
  return out
}

/** A whole-suite run (50 files or more) is one set; a narrower run is keyed by its files, so like runs compare. */
export const suiteSet = (files: string[]) => (files.length >= 50 ? "vitest:suite" : `vitest:${files.join(",").slice(0, 240)}`)
export const suiteTitle = (files: string[], source: string) =>
  files.length >= 50 ? (source === "live-test" ? "Live model tests" : "Code tests, whole suite") : files.length === 1 ? files[0]! : `${files[0]} +${files.length - 1}`

export default class TestRunReporter implements Reporter {
  onTestRunEnd(modules: ReadonlyArray<TestModule>) {
    if (process.env.BRAIN2_TEST_RECORD === "0" || process.env.CI) return
    const dataDir = path.join(ROOT, "data")
    if (!fs.existsSync(dataDir)) return
    try {
      const at = new Date().toISOString()
      const batch = Date.now().toString(36)
      const files = modules.map((m) => runOfModule(m, batch, at)).filter((r): r is TestRun => !!r)
      const rows = packBatch(files, batch, at).map((record) => JSON.stringify({ archivedAt: at, kind: "test-run", record }) + "\n")
      if (!rows.length) return
      const dir = path.join(dataDir, "bim-flow-runs")
      fs.mkdirSync(dir, { recursive: true })
      fs.appendFileSync(path.join(dir, `${at.slice(0, 10)}.jsonl`), rows.join(""))
    } catch {}
  }
}
