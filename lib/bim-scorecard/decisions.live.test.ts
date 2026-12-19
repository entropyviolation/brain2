/**
 * Opt-in: the decision log (L0, `docs/LEARN_AND_PRUNE_PLAN.md`) over every live BIM chat turn in the disk archive.
 * Run with `npm run bim:decisions`. Reads gitignored `data/bim-flow-runs/*.jsonl` (kinds `trace` and
 * `route-verdict`) and writes `data/bim-decisions/<stamp>-decisions.md` and `.jsonl`. `BIM_DECISIONS_SINCE=YYYY-MM-DD`
 * keeps newer turns only.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import type { Trace } from "@/lib/agents/trace"
import { decisionOf, decisionReport, formatDecisionReport, judgeDecisions, type RouteVerdictRecord } from "./decisions"

const RUNS = "data/bim-flow-runs"
const OUT = "data/bim-decisions"

describe.skipIf(!process.env.BIM_DECISIONS)("decision log, live", () => {
  it("joins every live turn to its outcome", () => {
    const since = process.env.BIM_DECISIONS_SINCE ?? ""
    const files = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) >= since).sort() : []
    const traces = new Map<string, Trace>()
    const verdicts: RouteVerdictRecord[] = []
    for (const f of files) {
      for (const line of fs.readFileSync(path.join(RUNS, f), "utf8").split("\n")) {
        if (!line.trim()) continue
        let o: { kind?: string; record?: unknown }
        try {
          o = JSON.parse(line)
        } catch {
          continue
        }
        if (o.kind === "trace") {
          const t = o.record as Trace
          if (t?.run?.blueprint?.id === "bim-chat" && t.run.origin === "app") traces.set(t.run.id, t)
        } else if (o.kind === "route-verdict") {
          const r = o.record as { text?: string; at?: number | string }
          const at = typeof r?.at === "number" ? r.at : Date.parse(String(r?.at ?? ""))
          if (r?.text && Number.isFinite(at)) verdicts.push({ text: r.text, at })
        }
      }
    }
    const judged = judgeDecisions([...traces.values()].map(decisionOf), verdicts)
    const rep = decisionReport(judged)
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")
    fs.mkdirSync(OUT, { recursive: true })
    const head = [`Run ${new Date().toISOString().slice(0, 16)}. ${judged.length} live turns from ${files.length} archive days${since ? ` since ${since}` : ""}, ${verdicts.length} route verdicts.`]
    fs.writeFileSync(path.join(OUT, `${stamp}-decisions.md`), formatDecisionReport(rep, head))
    fs.writeFileSync(path.join(OUT, `${stamp}-decisions.jsonl`), judged.map((j) => JSON.stringify(j)).join("\n") + "\n")
    const a = rep.all
    console.log(`decisions: ${a.turns} turns · ${a.corrected} corrected · ${a.rephrased} rephrased · ${a.left} left alone · ${a.pending} pending → ${OUT}/${stamp}-decisions.md`)
  })
})
