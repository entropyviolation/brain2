/**
 * Soft parse against the real local model, on the probe set. Off unless SOFT_PARSE_LIVE=1:
 *   SOFT_PARSE_LIVE=1 npx vitest run lib/lists-helper/soft-parse.live.test.ts
 * Prints misses before and after, wrong tools, and the time added per line.
 */
import { describe, expect, it } from "vitest"
import { RESIDENT_MODEL } from "@/lib/bim-flow/crew"
import { embedScores, ollamaCall } from "@/lib/bim-flow/ollama"
import { parseIntent } from "./parse"
import { PROBE_NOW, probeWorld } from "./probe-world"
import { PROBES, SOFT_HOLDOUT, SOFT_SEEN } from "./probe-lines"
import { closestByWords, closestTools, softParse } from "./soft-parse"

const run = async (probes: typeof SOFT_HOLDOUT) => {
  const model = { call: ollamaCall(RESIDENT_MODEL, undefined, { fresh: true }), ladder: [RESIDENT_MODEL] }
  const rows: { out: string; ms: number; line: string }[] = []
  let top3 = 0
  let words3 = 0
  for (const p of probes) {
    const ctx = { listId: p.listId, now: PROBE_NOW }
    if (parseIntent(probeWorld, p.line, ctx).kind !== "none") continue
    const t0 = Date.now()
    const soft = await softParse(probeWorld, p.line, ctx, { model, embed: embedScores })
    const ms = Date.now() - t0
    const got = soft.read
    const out = !got ? (p.tool === null ? "right-none" : "miss") : got.tool !== p.tool ? (got.intent.kind === "tool" ? "wrong" : "wrong-ask") : got.intent.kind === "tool" ? "hit" : "ask"
    rows.push({ out, ms, line: p.line })
    if (p.tool) {
      if ((await closestTools(p.line, embedScores)).includes(p.tool)) top3++
      if (closestByWords(p.line).includes(p.tool)) words3++
    }
    console.log(`${out.padEnd(10)} ${String(ms).padStart(5)} ms  ${p.line}\n      ${got ? `${got.tool} ${JSON.stringify(got.intent.kind === "tool" ? got.intent.call : got.intent)}` : soft.guesses.join(", ")}\n      ${soft.trace.at(-2) ?? ""}`)
  }
  const n = (o: string) => rows.filter((r) => r.out === o).length
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b)
  console.log(`lines ${rows.length}: hit ${n("hit")}, right-none ${n("right-none")}, ask ${n("ask")}, miss ${n("miss")}, wrong ${n("wrong")}, wrong-ask ${n("wrong-ask")}; median ${ms[ms.length >> 1]} ms, max ${ms.at(-1)} ms; guess top 3: meaning ${top3}, words ${words3}`)
  return { rows, n, median: ms[ms.length >> 1]! }
}

describe.skipIf(!process.env.SOFT_PARSE_LIVE)("soft parse, live", () => {
  it("halves the misses on the probe set in under 2 s", async () => {
    const { rows, n, median } = await run(PROBES)
    expect(n("hit")).toBeGreaterThanOrEqual(rows.length / 2)
    expect(median).toBeLessThan(2000)
  }, 600_000)
  it.skipIf(!process.env.SOFT_PARSE_HOLDOUT)("holds on the first holdout, since seen", async () => {
    const { n } = await run(SOFT_SEEN)
    expect(n("wrong")).toBe(0)
  }, 600_000)
  it.skipIf(!process.env.SOFT_PARSE_HOLDOUT)("holds on wordings the prompts were not tuned on", async () => {
    const { n } = await run(SOFT_HOLDOUT)
    expect(n("wrong")).toBe(0)
  }, 600_000)
})
