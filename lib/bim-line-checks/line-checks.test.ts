/**
 * lib/bim-line-checks/line-checks.test.ts — S2, S3 and S5 through the real BIM chat turn, code only
 *
 * Each case starts from reset stores plus its seed. A case on the known-miss list must still fail; every other
 * case must pass. `BIM_LINE_CHECKS_PRINT=1` prints every row. `BIM_LINE_CHECKS_REAL=1` also runs the real cases
 * from `data/bim-test-sets/2026-12-01-line-checks.jsonl` (gitignored) and prints their pass rate, no floor.
 */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { scoreAsk, scoreCollision, scoreSplit } from "./checks"
import { fieldTable, FIELDS, type Field } from "@/lib/bim-scorecard/fields"
import { KNOWN_MISSES } from "./known-misses"
import { SILENT_DROPS } from "./silent-drops"
import { applySeed, resetLedger } from "./seed"
import { ASK_CASES, COLLISION_CASES, SPLIT_CASES, type AskCase, type CollisionCase, type Seed, type SplitCase } from "./sets"
import { runTurn, type Turn } from "./turn"

const NOW = new Date("2026-11-28T15:00:00")
const PRINT = !!process.env.BIM_LINE_CHECKS_PRINT
const REAL = !!process.env.BIM_LINE_CHECKS_REAL

/** Every committed case's turn, by id, for the silent-drop ratchet and the field catch rates at the end. */
const TURNS = new Map<string, { turn: Turn; fields: Field[] }>()

async function turn(line: string, seed: Seed | undefined, c?: { id: string; fields?: Field[] }): Promise<Turn> {
  resetAllStores()
  resetLedger()
  useBimChatStore.setState({ lines: [], busy: false })
  applySeed(seed, NOW)
  const t = await runTurn(line, NOW)
  if (c) TURNS.set(c.id, { turn: t, fields: c.fields ?? [] })
  return t
}

function log(s: string) {
  if (PRINT || REAL) process.stdout.write(`${s}\n`)
}

/** The ratchet: a known miss must still miss, anything else must pass. */
function judge(id: string, pass: boolean, reason: string) {
  if (id in KNOWN_MISSES) expect(pass, `${id} is fixed: remove it from KNOWN_MISSES (${reason})`).toBe(false)
  else expect(pass, `${id}: ${reason}`).toBe(true)
}

beforeAll(() => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests")
  })
})
afterAll(() => vi.unstubAllGlobals())

describe("S2 multi-part: each part found, each part's write present", () => {
  const rows: string[] = []
  let passed = 0
  for (const c of SPLIT_CASES) {
    it(c.id, async () => {
      const r = scoreSplit(c, await turn(c.line, c.seed, c))
      if (r.pass) passed++
      rows.push(`  ${r.pass ? "pass" : "miss"} ${r.found}/${r.of} ${c.id}: ${r.parts.map((p) => `${p.lane} ${p.words.join(" ")} ${p.found}`).join("; ")}`)
      judge(c.id, r.pass, `${r.found}/${r.of} parts`)
    }, 30_000)
  }
  afterAll(() => log(`S2 split: ${passed}/${SPLIT_CASES.length}\n${rows.join("\n")}`))
})

describe("S3 ask or not: no question on a filing", () => {
  const rows: string[] = []
  let passed = 0
  for (const c of ASK_CASES) {
    it(c.id, async () => {
      const r = scoreAsk(c, await turn(c.line, c.seed, c))
      if (r.pass) passed++
      rows.push(`  ${r.pass ? "pass" : "miss"} ${c.id}: ${r.reason}`)
      judge(c.id, r.pass, r.reason)
    }, 30_000)
  }
  afterAll(() => log(`S3 ask: ${passed}/${ASK_CASES.length}\n${rows.join("\n")}`))
})

describe("S5 names that collide", () => {
  const rows: string[] = []
  let passed = 0
  for (const c of COLLISION_CASES) {
    it(c.id, async () => {
      const r = scoreCollision(c, await turn(c.line, c.seed, c))
      if (r.pass) passed++
      rows.push(`  ${r.pass ? "pass" : "miss"} ${c.id}: ${r.reason}`)
      judge(c.id, r.pass, r.reason)
    }, 30_000)
  }
  afterAll(() => log(`S5 names: ${passed}/${COLLISION_CASES.length}\n${rows.join("\n")}`))
})

/**
 * After every case above: the silent drops (a turn that kept only a plain Text log) against `SILENT_DROPS`, a
 * ratchet that only shrinks, and the field catch rates over the cases that name `fields`, printed.
 */
describe("silent drops and fields, over every committed case", () => {
  it("drops no line that is not on SILENT_DROPS, and every listed line still drops", () => {
    const all = [...SPLIT_CASES, ...ASK_CASES, ...COLLISION_CASES]
    expect(TURNS.size, "every case ran before this one").toBe(all.length)
    const drops = [...TURNS].filter(([, t]) => t.turn.silentDrop).map(([id]) => id)
    const stats = fieldTable([...TURNS.values()].map((t) => ({ fields: { expected: t.fields, caught: t.turn.fields } })))
    log(`silent drops: ${drops.length}/${TURNS.size}${drops.length ? ` (${drops.join(", ")})` : ""}`)
    log(`fields: ${FIELDS.filter((f) => stats[f]).map((f) => `${f} ${stats[f]!.caught}/${stats[f]!.of}`).join(" · ") || "none labelled"}`)
    for (const id of drops) expect(id in SILENT_DROPS, `${id} is a new silent drop: it kept only a plain Text log`).toBe(true)
    for (const id of Object.keys(SILENT_DROPS)) expect(drops.includes(id), `${id} no longer drops: remove it from SILENT_DROPS`).toBe(true)
  })
})

/** Real cases, gitignored. Printed, not judged: the labels are rougher and the set grows. */
const REAL_FILE = process.env.BIM_LINE_CHECKS_FILE ?? join(process.cwd(), "data/bim-test-sets/2026-12-01-line-checks.jsonl")
interface RealRow {
  set: "s2" | "s3" | "s5"
  case: SplitCase | AskCase | (Omit<CollisionCase, "notReply"> & { notReply?: string })
}
describe.runIf(REAL && existsSync(REAL_FILE))("real cases (gitignored)", () => {
  it("prints the pass rate per set", async () => {
    const rows = readFileSync(REAL_FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as RealRow)
    const tally: Record<string, [number, number]> = { s2: [0, 0], s3: [0, 0], s5: [0, 0] }
    for (const row of rows) {
      let pass: boolean
      let reason: string
      if (row.set === "s2") {
        const c = row.case as SplitCase
        const r = scoreSplit(c, await turn(c.line, c.seed))
        ;[pass, reason] = [r.pass, `${r.found}/${r.of}: ${r.parts.map((p) => `${p.words.join(" ")} ${p.found}`).join("; ")}`]
      } else if (row.set === "s3") {
        const c = row.case as AskCase
        const r = scoreAsk(c, await turn(c.line, c.seed))
        ;[pass, reason] = [r.pass, r.reason]
      } else {
        const raw = row.case as RealRow["case"] & { notReply?: string }
        const c = { ...raw, notReply: raw.notReply ? new RegExp(raw.notReply, "im") : undefined } as CollisionCase
        const r = scoreCollision(c, await turn(c.line, c.seed))
        ;[pass, reason] = [r.pass, r.reason]
      }
      tally[row.set]![1]++
      if (pass) tally[row.set]![0]++
      log(`  ${row.set} ${pass ? "pass" : "miss"} ${row.case.line.slice(0, 60)} | ${reason.slice(0, 120)}`)
    }
    log(`real: ${Object.entries(tally).map(([k, [p, n]]) => `${k} ${p}/${n}`).join(", ")}`)
  }, 600_000)
})
