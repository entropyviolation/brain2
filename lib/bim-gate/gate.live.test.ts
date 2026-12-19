/**
 * Opt-in: G0, G1, and G1.5 of the learned gate on the person's real labelled lines. Run with `npm run bim:gate-data`
 * or `npm run bim:gate-score` (`scripts/bim-gate.mjs`), or by hand:
 *
 *   BIM_GATE=data  npx vitest run lib/bim-gate/gate.live.test.ts
 *   BIM_GATE=score npx vitest run lib/bim-gate/gate.live.test.ts
 *   BIM_GATE=replay npx vitest run lib/bim-gate/gate.live.test.ts
 *
 * `score` appends G1.5's offline two-level table (kept winner, hidden labelled chat lane, open line). `replay` is the
 * live half of G1.5: the gate trained on older days picks each held-out line's kind, and the line is replayed through
 * the real BIM chat turn three ways: today's order, the order with lanes of other kinds skipped (`filter`), and
 * that plus the kind's prefix (`prefix`). `BIM_GATE_LIMIT` keeps the first N held-out lines; `BIM_GATE_MODES`
 * (comma list) picks the ways.
 *
 * Reads (all gitignored): `data/bim-log-export/real-lines.labelled.jsonl`, every `data/bim-test-sets/*.jsonl` (not
 * `drafts/`), and every card in `data/bim-scorecards/`. Writes `data/bim-gate/rows.jsonl` (data) or
 * `data/bim-gate/<stamp>-score.md` (score) or `data/bim-gate/<stamp>-two-level.md` (replay). Nothing asserts a score; CI is `gate.test.ts`.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import { scoreLine, type LabelledLine, type LineScore } from "@/lib/bim-scorecard/score"
import { replayLine, resetLaneMemory, SKIPPED_LANES } from "@/lib/bim-scorecard/replay"
import { vaultReset } from "@/lib/bim-scorecard/vault"
import { setEvalLaneFilter } from "@/lib/ingest/bim-chat"
import { splitLastDays } from "./data"
import { trainGate } from "./score"
import { twoLevelPlan, type TwoLevelMode } from "./two-level"
import { cardSet, countRows, dedupe, orderFromCards, rowsOf, withOrder, type CardFile, type CardRow, type GateRow } from "./data"
import { formatSweep, formatTable, scoreFolds, scoreLastDays, tally, type ScoreOptions, type Target } from "./score"
import { formatTwoLevel, scoreTwoLevelFolds, scoreTwoLevelLastDays, twoLevelSummary } from "./two-level-score"
import { formatSwitchTable, HOLDOUT_SALT } from "./switch"
import { switchCheck } from "./switch-score"

const mode = process.env.BIM_GATE
const OUT = "data/bim-gate"
const LABELLED = "data/bim-log-export/real-lines.labelled.jsonl"
const SETS = "data/bim-test-sets"
const CARDS = "data/bim-scorecards"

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

const lineKey = (text: string, lane: string, chatLane?: string) => `${text}\u0000${lane}\u0000${chatLane ?? ""}`

function loadRows(): { rows: GateRow[]; files: string[]; cards: number; lineOf: Map<string, LabelledLine> } {
  const files = [LABELLED, ...(fs.existsSync(SETS) ? fs.readdirSync(SETS).filter((f) => f.endsWith(".jsonl")).sort().map((f) => path.join(SETS, f)) : [])]
  const lines = files.map((f) => ({ f, lines: readJsonl(f) }))
  const lineOf = new Map<string, LabelledLine>()
  for (const { lines: ls } of lines) for (const l of ls) if (l?.text && l.expectedLane) lineOf.set(lineKey(l.text, l.expectedLane, l.expectedChatLane), l)
  const raw = lines.flatMap(({ f, lines: ls }) => rowsOf(ls, path.basename(f, ".jsonl")))
  const cards: CardFile[] = fs.existsSync(CARDS)
    ? fs
        .readdirSync(CARDS)
        .filter((f) => f.endsWith(".json"))
        .flatMap((f) => {
          try {
            const d = JSON.parse(fs.readFileSync(path.join(CARDS, f), "utf8")) as { at?: string; source?: string; variant?: string; rows?: CardRow[] }
            return d.rows?.length ? [{ name: f, at: d.at ?? f, source: cardSet(d.source ?? ""), variant: d.variant ?? "", rows: d.rows }] : []
          } catch {
            return []
          }
        })
    : []
  return { rows: withOrder(dedupe(raw), orderFromCards(cards)), files, cards: cards.length, lineOf }
}

const table = (t: Record<string, number>) => Object.entries(t).map(([k, v]) => `${k} ${v}`).join(", ")

describe.skipIf(!mode)("learned gate, live", () => {
  it(`runs ${mode}`, async () => {
    const { rows, files, cards, lineOf } = loadRows()
    fs.mkdirSync(OUT, { recursive: true })
    const c = countRows(rows)
    const head = [
      `Rows: ${c.rows} lines (${c.dated} dated over ${c.days} days), ${c.withChatLane} with a chat lane, ${c.withOrder} that a scorecard card holds (${cards} cards).`,
      `Files: ${files.map((f) => path.basename(f)).join(", ")}`,
    ]

    if (mode === "replay") {
      await twoLevelReplay(rows, lineOf, head)
      return
    }

    if (mode === "data") {
      fs.writeFileSync(path.join(OUT, "rows.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
      console.log(
        [...head, "", `Coarse lanes: ${table(c.byLane)}`, "", `Chat lanes: ${table(c.byChatLane)}`, "", `Sources: ${table(c.bySource)}`, "", `Wrote ${OUT}/rows.jsonl`].join("\n"),
      )
      return
    }

    const parts: string[] = [`# Learned gate G1, ${new Date().toISOString().slice(0, 16)}`, "", ...head, ""]
    const run = (target: Target, label: string, rowsFor: GateRow[]) => {
      for (const orderHint of [false, true]) {
        const o: ScoreOptions = { target, orderHint }
        const name = `${label}${orderHint ? ", with the order's pick as a feature (G2 preview)" : ""}`
        const last = scoreLastDays(rowsFor, o)
        const folds = scoreFolds(rowsFor, o)
        const lt = tally(last.results)
        const ft = tally(folds)
        console.log(`${name}: last days ${lt.order}/${lt.n} order, ${lt.gate} gate, ${lt.mixed} mixed · folds ${ft.order}/${ft.n} order, ${ft.gate} gate, ${ft.mixed} mixed`)
        parts.push(
          `## ${name}`,
          "",
          formatTable(`Held out: the last 20% of days (${last.testDays[0]} to ${last.testDays[last.testDays.length - 1]})`, last.results),
          "",
          formatTable("Five folds of whole days (every dated line tested once)", folds),
          "",
          "Mixed rule at each sureness floor, five folds:",
          "",
          formatSweep(folds, target),
          "",
        )
      }
    }
    run("lane", "Coarse lane", rows)
    run("chatLane", "Chat lane", rows.filter((r) => r.chatLane))
    const twoLast = scoreTwoLevelLastDays(rows)
    const twoFolds = scoreTwoLevelFolds(rows)
    console.log(`G1.5 two-level, offline: last days ${twoLevelSummary(twoLast.results)} · folds ${twoLevelSummary(twoFolds)}`)
    parts.push(
      "## G1.5 two-level, offline",
      "",
      "The gate picks the coarse kind. Lanes of other kinds are skipped only when it is sure. A line whose winning chat lane is still offered scores as today's order. A labelled chat lane the filter would hide is a chat miss. An open line is left to `bim:gate-replay`. Prefix mode is not in this table.",
      "",
      formatTwoLevel(`Held out: the last 20% of days (${twoLast.testDays[0]} to ${twoLast.testDays[twoLast.testDays.length - 1]})`, twoLast.results),
      "",
      formatTwoLevel("Five folds of whole days (every dated line tested once)", twoFolds),
      "",
    )
    const sw = switchCheck(rows)
    const swAll = (g: { group: string; t: { n: number; negative: number; positive: number; p: number } }[]) =>
      `${g[0].t.n} lines, −${g[0].t.negative} +${g[0].t.positive}, p ${g[0].t.p.toFixed(3)}`
    console.log(`L2 switch check (frozen holdout): coarse ${swAll(sw.coarse)} · chat ${swAll(sw.chat)} · two-level ${swAll(sw.twoLevel)}`)
    parts.push(
      "## L2 switch check, frozen holdout",
      "",
      `Trained on ${sw.trainRows} rows outside the frozen holdout (salt \`${HOLDOUT_SALT}\`), judged on ${sw.holdoutRows} rows over ${sw.holdoutDays.length} days. Old is today's first-come order; new is the mixed rule or G1.5. A flip is old right, new wrong. Pinned lines have full label confidence. Rule: \`docs/LEARN_AND_PRUNE_PLAN.md\` §7. Live disagreements are not measured yet, so no row can pass.`,
      "",
      "### Coarse kind, mixed rule",
      "",
      formatSwitchTable(sw.coarse),
      "",
      "### Chat lane, mixed rule",
      "",
      formatSwitchTable(sw.chat),
      "",
      "### Chat lane, G1.5 two-level filter",
      "",
      formatSwitchTable(sw.twoLevel),
      "",
    )
    const file = path.join(OUT, `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}-score.md`)
    fs.writeFileSync(file, parts.join("\n"))
    console.log(`Wrote ${file}`)
  }, 4 * 60 * 60_000)
})

interface Replayed {
  mode: TwoLevelMode
  row: GateRow
  score: LineScore
  acted: boolean
  kind: string | null
  sent: string
}

async function twoLevelReplay(rows: GateRow[], lineOf: Map<string, LabelledLine>, head: string[]): Promise<void> {
  const split = splitLastDays(rows)
  const model = trainGate(split.train, { target: "lane" })
  const limit = Number(process.env.BIM_GATE_LIMIT ?? 0)
  const modes = (process.env.BIM_GATE_MODES ?? "order,filter,prefix").split(",").map((m) => m.trim()) as TwoLevelMode[]
  let test = split.test.filter((r) => !SKIPPED_LANES.has(r.lane) && lineOf.has(lineKey(r.text, r.lane, r.chatLane)))
  if (limit > 0) test = test.slice(0, limit)
  const { reset, loaded } = await vaultReset(true)
  console.log(`G1.5 replay: ${test.length} held-out lines (${split.testDays[0]} to ${split.testDays.at(-1)}), modes ${modes.join(", ")}, vault ${loaded ? "loaded" : "empty"}`)

  const out: Replayed[] = []
  const t0 = Date.now()
  for (const mode of modes) {
    let n = 0
    for (const row of test) {
      const line = lineOf.get(lineKey(row.text, row.lane, row.chatLane))!
      const plan = twoLevelPlan(model, row.text, row.hour, mode)
      reset()
      resetLaneMemory()
      setEvalLaneFilter(plan.allow)
      let observed
      try {
        observed = await replayLine({ ...line, text: plan.text }, { llm: false })
      } finally {
        setEvalLaneFilter(null)
      }
      out.push({ mode, row, score: scoreLine(line, observed), acted: plan.pick.acted, kind: plan.pick.kind, sent: plan.text })
      if (++n % 25 === 0) console.log(`  ${mode} ${n}/${test.length} · ${Math.round((Date.now() - t0) / 1000)} s`)
    }
  }

  const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")
  const of = (m: TwoLevelMode) => out.filter((r) => r.mode === m)
  const summary = modes.map((m) => {
    const rs = of(m)
    const chat = rs.filter((r) => r.row.chatLane)
    return {
      m,
      n: rs.length,
      lane: rs.filter((r) => r.score.laneRight).length,
      chatN: chat.length,
      chat: chat.filter((r) => r.score.chatLaneRight).length,
      action: rs.filter((r) => r.score.actionRight).length,
      invented: rs.filter((r) => r.score.invented.length).length,
      drops: rs.filter((r) => r.score.silentDrop).length,
      acted: rs.filter((r) => r.acted).length,
    }
  })
  const parts = [
    `# Learned gate G1.5, two levels, ${new Date().toISOString().slice(0, 16)}`,
    "",
    ...head,
    "",
    `Held out: ${test.length} lines from ${split.testDays[0]} to ${split.testDays.at(-1)}. The gate trained on the days before. Take ${0.6}, gap ${0.15}. Code only (LLM off), on the vault copy.`,
    "",
    "| Way | Lines | Lane right | Chat lane right | Action right | Invented write | Silent drop | Gate narrowed |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...summary.map((s) => `| ${s.m} | ${s.n} | ${pct(s.lane, s.n)} | ${pct(s.chat, s.chatN)} (${s.chatN}) | ${pct(s.action, s.n)} | ${s.invented} | ${s.drops} | ${s.m === "order" ? "–" : pct(s.acted, s.n)} |`),
    "",
    "## Lane right, by kind",
    "",
    `| Kind | Lines | ${modes.join(" | ")} |`,
    `|---|---:|${modes.map(() => "---:").join("|")}|`,
  ]
  const kinds = [...new Set(test.map((r) => r.lane))].sort((a, b) => test.filter((r) => r.lane === b).length - test.filter((r) => r.lane === a).length)
  for (const k of kinds) {
    const cells = modes.map((m) => {
      const rs = of(m).filter((r) => r.row.lane === k)
      return `${rs.filter((r) => r.score.laneRight).length}/${rs.length}`
    })
    parts.push(`| ${k} | ${test.filter((r) => r.lane === k).length} | ${cells.join(" | ")} |`)
  }
  for (const m of modes.filter((x) => x !== "order")) {
    const base = new Map(of("order").map((r) => [r.row.key, r.score.laneRight]))
    const gained = of(m).filter((r) => r.score.laneRight && base.get(r.row.key) === false)
    const lost = of(m).filter((r) => !r.score.laneRight && base.get(r.row.key) === true)
    parts.push("", `## ${m}: ${gained.length} gained, ${lost.length} lost against order`, "")
    for (const r of lost) parts.push(`- LOST · ${r.row.lane} read as ${r.kind} (${r.acted ? "narrowed" : "unsure"}) → ${r.score.lane}${r.score.chatLane ? ` via ${r.score.chatLane}` : ""}: ${r.sent.slice(0, 120)}`)
    for (const r of gained) parts.push(`- gained · ${r.row.lane} → ${r.score.lane}${r.score.chatLane ? ` via ${r.score.chatLane}` : ""}: ${r.sent.slice(0, 120)}`)
  }
  fs.mkdirSync(OUT, { recursive: true })
  const file = path.join(OUT, `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}-two-level.md`)
  fs.writeFileSync(file, parts.join("\n") + "\n")
  for (const s of summary) console.log(`${s.m}: lane ${pct(s.lane, s.n)}, chat lane ${pct(s.chat, s.chatN)}, action ${pct(s.action, s.n)}, invented ${s.invented}, drops ${s.drops}, narrowed ${s.acted}`)
  console.log(`Wrote ${file}`)
}
