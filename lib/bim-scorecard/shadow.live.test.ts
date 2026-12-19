/**
 * Opt-in: the lane shadow check (R1, `docs/RULE_LADDER_PLAN.md`) on the person's labelled lines. Run with
 * `npm run bim:shadow`, or by hand:
 *
 *   BIM_SHADOW=1 npx vitest run lib/bim-scorecard/shadow.live.test.ts
 *
 * Every labelled line that names `expectedChatLane` is replayed through the real BIM chat turn, code only (LLM off),
 * on the vault copy. The lane that took it is kept out and the line is replayed again, from the same stores, until
 * the ladder answers (`claimChain`, `shadow.ts`). `BIM_SHADOW_LIMIT` keeps the first N lines;
 * `BIM_SHADOW_ONLY` (comma list) keeps lines labelled for those lanes. `BIM_SHADOW_FILE` reads one set only. Each
 * line replays on its sender's own vault when the hub keeps one (`vaultReset`).
 *
 * Reads (all gitignored): `data/bim-log-export/real-lines.labelled.jsonl` and every `data/bim-test-sets/*.jsonl`
 * (not `drafts/`). Writes `data/bim-shadow/<stamp>-shadow.md` and `.json`. Nothing asserts a count.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import { formatOverlap, overlapReport } from "./overlap"
import { setEvalLaneFilter } from "@/lib/ingest/bim-chat"
import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import { caseId, replayLine, resetLaneMemory, SKIPPED_LANES } from "./replay"
import { observedChatLane, type LabelledLine } from "./score"
import { claimChain, formatShadowReport, shadowReport, type ShadowLine } from "./shadow"
import { vaultReset } from "./vault"

const on = !!process.env.BIM_SHADOW
const OUT = "data/bim-shadow"
const LABELLED = "data/bim-log-export/real-lines.labelled.jsonl"
const SETS = "data/bim-test-sets"

function readJsonl(file: string): LabelledLine[] {
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as LabelledLine]
      } catch {
        return []
      }
    })
}

/** Every labelled line with a chat lane, once per text and lane. */
function loadLines(): { lines: LabelledLine[]; files: string[] } {
  // `BIM_SHADOW_FILE`: one set only (the nightly loop passes its own set, so every scored line has a claim chain).
  const one = process.env.BIM_SHADOW_FILE
  const files = one ? [one] : [LABELLED, ...(fs.existsSync(SETS) ? fs.readdirSync(SETS).filter((f) => f.endsWith(".jsonl")).sort().map((f) => path.join(SETS, f)) : [])]
  const seen = new Set<string>()
  const lines: LabelledLine[] = []
  for (const f of files) {
    for (const l of readJsonl(f)) {
      if (!l?.text || !l.expectedChatLane || SKIPPED_LANES.has(l.expectedLane)) continue
      const k = `${l.text}\u0000${l.expectedChatLane}`
      if (seen.has(k)) continue
      seen.add(k)
      lines.push(l)
    }
  }
  return { lines, files: files.filter((f) => fs.existsSync(f)) }
}

describe.skipIf(!on)("lane shadow check, live", () => {
  it("replays each line until the ladder answers", async () => {
    const limit = Number(process.env.BIM_SHADOW_LIMIT ?? 0)
    const { lines: all, files } = loadLines()
    const only = new Set((process.env.BIM_SHADOW_ONLY ?? "").split(",").map((l) => l.trim()).filter(Boolean))
    const picked = only.size ? all.filter((l) => only.has(l.expectedChatLane!)) : all
    const lines = limit > 0 ? picked.slice(0, limit) : picked
    const { reset, loaded } = await vaultReset(true)
    console.log(`shadow: ${lines.length} lines with a chat lane, vault ${loaded ? "loaded" : "empty"}`)

    const out: ShadowLine[] = []
    let turns = 0
    const t0 = Date.now()
    for (const line of lines) {
      const chain = await claimChain(async (blocked) => {
        await reset(line)
        resetLaneMemory()
        setEvalLaneFilter(blocked.size ? (lane: ChatLaneId) => !blocked.has(lane) : null)
        turns++
        try {
          return observedChatLane((await replayLine(line, { llm: false })).trace)
        } finally {
          setEvalLaneFilter(null)
        }
      })
      out.push({ id: caseId(line), text: line.text, expected: line.expectedChatLane!, chain })
      if (out.length % 25 === 0) console.log(`  ${out.length}/${lines.length} · ${turns} turns · ${Math.round((Date.now() - t0) / 1000)} s`)
    }

    const rep = shadowReport(out)
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")
    const head = [
      `Run ${new Date().toISOString().slice(0, 16)}. ${lines.length} lines, ${turns} turns, ${Math.round((Date.now() - t0) / 1000)} s. Code only (LLM off), vault ${loaded ? "copy" : "empty"}.`,
      `From: ${files.map((f) => `\`${f}\``).join(", ")}.`,
    ]
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, `${stamp}-shadow.md`), formatShadowReport(rep, head))
    fs.writeFileSync(path.join(OUT, `${stamp}-shadow.json`), JSON.stringify({ at: new Date().toISOString(), counts: rep.counts, edges: rep.edges, rows: rep.rows }, null, 1))
    const overlap = overlapReport(rep.rows)
    fs.writeFileSync(path.join(OUT, `${stamp}-overlap.md`), formatOverlap(overlap, head))
    console.log(`overlap: ${overlap.verdict}. ${overlap.why}`)
    const c = rep.counts
    console.log(`shadow: ${c.right} right, ${c.shadowed} shadowed, ${c.unclaimed} unclaimed, ${c.contested} contested of ${c.lines} → ${OUT}/${stamp}-shadow.md`)
  }, 3 * 60 * 60 * 1000)
})
