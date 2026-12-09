/**
 * Opt-in (`BIM_LOOP=report` or `BIM_LOOP=confirm`): the file side of the nightly BIM loop. Run by `npm run bim:loop`
 * (`scripts/bim-loop.mjs`), which first runs `bim:health -- --json`, `bim:new-lines` and the scorecard.
 *
 * - report: numbers the drafts file (`BIM_LOOP_DRAFTS`), carries proposals from earlier drafts files, reads the
 *   health turns (`BIM_LOOP_HEALTH`) and the newest two cards of the loop set, and writes
 *   `data/bim-loop/reports/<day>.md` and `data/bim-loop/latest.md`. It also merges tonight's suggestions into
 *   `data/bim-loop/suggestions.json` (`suggestions.ts`) and writes the week per user to `data/bim-loop/weekly/<day>.md`.
 * - report also writes the coverage map (`coverage.ts`) to `data/bim-loop/coverage.json`, numbers the drafts in the
 *   order to label them (`labelOrder`: told first, then the areas used most and tested least), and lists tonight's
 *   conversation drafts (`<day>-convos.jsonl`).
 * - confirm-convos: adds the picked conversation drafts (`BIM_LOOP_PICK`) to `data/bim-test-sets/convos/loop.jsonl`.
 * - confirm: adds the picked drafts (`BIM_LOOP_PICK`: `all` or `1,3,4`) to `data/bim-test-sets/loop.jsonl` and marks
 *   them confirmed in the drafts file. A pick with no label or a bad one is refused and printed.
 *
 * Every file it touches is under gitignored `data/`. Real lines never leave it.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { carryConvoProposals, carryProposals, confirmConvos, confirmRows, CONVO_SET, convoSection, laneSlips, LOOP_DIR, LOOP_SET, loopReport, mergeLoopSet, type CardRow, type HealthTurn, type LoopConvoDraft, type LoopDraft, type LoopLine } from "./loop"
import { coverageMap, formatCoverage, labelOrder } from "./coverage"
import type { SavedCard } from "./card"
import type { Conversation } from "./convo"
import { FIXTURE_CONVOS } from "./fixture-convos"
import { LABEL_LANES } from "./regressions"
import { freshSuggestions, mergeSuggestions, weekByUser, weekReport, type Suggestion } from "./suggestions"

const SUGGESTIONS = path.join(LOOP_DIR, "suggestions.json")

const MODE = process.env.BIM_LOOP ?? ""
const DAY = process.env.BIM_LOOP_DAY ?? new Date().toISOString().slice(0, 10)
const SINCE = process.env.BIM_LOOP_SINCE ?? DAY
const DRAFTS = process.env.BIM_LOOP_DRAFTS ?? ""
const HEALTH = process.env.BIM_LOOP_HEALTH ?? ""
/** The waiting proposals as a line set, replayed by `bim-loop.mjs` before the report; empty when it did not run. */
const CHECK = process.env.BIM_LOOP_CHECK ?? ""
const CARDS = "data/bim-scorecards"

const jsonl = <T,>(file: string): T[] =>
  file && fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((l) => l.trim())
        .flatMap((l) => {
          try {
            return [JSON.parse(l) as T]
          } catch {
            return []
          }
        })
    : []
const writeJsonl = (file: string, rows: readonly unknown[]) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""))
}

/** The newest two cards that ran the loop set (or `file`), newest first. */
function loopCards(file = LOOP_SET, max = 2): { path: string; at: string; rows: CardRow[] }[] {
  if (!fs.existsSync(CARDS)) return []
  const out: { path: string; at: string; rows: CardRow[] }[] = []
  for (const f of fs.readdirSync(CARDS).filter((f) => f.endsWith(".json")).sort().reverse()) {
    try {
      const card = JSON.parse(fs.readFileSync(path.join(CARDS, f), "utf8"))
      if (card.file && path.resolve(card.file) === path.resolve(file)) out.push({ path: path.join(CARDS, f), at: card.at, rows: card.rows ?? [] })
    } catch {}
    if (out.length === max) break
  }
  return out
}

describe.skipIf(!MODE)("BIM loop (live, opt-in)", () => {
  it("does the loop's file step", () => {
    expect(DRAFTS && fs.existsSync(DRAFTS), `no drafts file ${DRAFTS}`).toBeTruthy()
    const draftsDir = path.dirname(DRAFTS)
    const earlier = fs
      .readdirSync(draftsDir)
      .filter((f) => f.endsWith("-new-lines.jsonl") && path.join(draftsDir, f) !== DRAFTS)
      .flatMap((f) => jsonl<LoopDraft>(path.join(draftsDir, f)))
    const SETS = "data/bim-test-sets"
    const setLines = fs.existsSync(SETS)
      ? fs.readdirSync(SETS).filter((f) => f.endsWith(".jsonl")).flatMap((f) => jsonl<{ expectedLane: string; user?: string }>(path.join(SETS, f)))
      : []
    const convoDir = path.dirname(CONVO_SET)
    const convoSets = fs.existsSync(convoDir) ? fs.readdirSync(convoDir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => jsonl<Conversation>(path.join(convoDir, f))) : []
    const newest = (pred: (c: SavedCard) => boolean) => {
      if (!fs.existsSync(CARDS)) return null
      for (const f of fs.readdirSync(CARDS).filter((f) => f.endsWith(".json")).sort().reverse()) {
        try {
          const c = JSON.parse(fs.readFileSync(path.join(CARDS, f), "utf8")) as SavedCard
          if (pred(c)) return c
        } catch {}
      }
      return null
    }
    const raw = jsonl<LoopDraft>(DRAFTS)
    const coverage = coverageMap({
      lines: setLines,
      convos: [...FIXTURE_CONVOS, ...convoSets],
      drafts: raw,
      cards: [newest((c) => c.kind !== "convo" && !c.llm), newest((c) => c.kind === "convo" && !c.llm)].filter((c): c is SavedCard => !!c),
      lanes: LABEL_LANES,
    })
    // Tonight's numbers follow the label order; a confirm keeps the order the report wrote.
    let drafts = carryProposals(MODE === "report" ? labelOrder(raw, coverage) : raw, earlier)
    const convoFile = DRAFTS.replace(/-new-lines\.jsonl$/, "-convos.jsonl")
    const earlierConvos = fs.readdirSync(draftsDir).filter((f) => f.endsWith("-convos.jsonl") && path.join(draftsDir, f) !== convoFile).flatMap((f) => jsonl<LoopConvoDraft>(path.join(draftsDir, f)))
    let convoDrafts = carryConvoProposals(jsonl<LoopConvoDraft>(convoFile), earlierConvos)

    if (MODE === "confirm-convos") {
      const rawPick = process.env.BIM_LOOP_PICK ?? ""
      const pick = rawPick === "all" ? "all" : rawPick.split(/[,\s]+/).map(Number).filter((n) => n > 0)
      const at = new Date().toISOString()
      const { convos, refused, skipped } = confirmConvos(convoDrafts, pick, at)
      const set = jsonl<Conversation>(CONVO_SET)
      const have = new Set(set.map((c) => c.id))
      writeJsonl(CONVO_SET, [...set, ...convos.filter((c) => !have.has(c.id))])
      const done = new Set(convos.map((c) => c.id))
      convoDrafts = convoDrafts.map((d) => (done.has(d.id) || skipped.includes(d.n ?? 0) ? { ...d, confirmedAt: at } : d))
      process.stdout.write(`\nconfirmed ${convos.length} conversations → ${CONVO_SET}; ${skipped.length} skipped\n`)
      for (const r of refused) process.stdout.write(`  #${r.n} not saved: ${r.problems.join(" ")}\n`)
    }
    if (fs.existsSync(convoFile)) writeJsonl(convoFile, convoDrafts)
    fs.mkdirSync(LOOP_DIR, { recursive: true })
    fs.writeFileSync(path.join(LOOP_DIR, "coverage.json"), JSON.stringify(coverage, null, 1))

    if (MODE === "confirm") {
      const raw = process.env.BIM_LOOP_PICK ?? ""
      const pick = raw === "all" ? "all" : raw.split(/[,\s]+/).map(Number).filter((n) => n > 0)
      const at = new Date().toISOString()
      const { lines, refused, skipped } = confirmRows(drafts, pick, at)
      const set = jsonl<LoopLine>(LOOP_SET)
      const merged = mergeLoopSet(set, lines)
      writeJsonl(LOOP_SET, merged)
      const done = new Set(lines.map((l) => `${l.user ?? "1"}|${l.ts}|${l.text}`))
      drafts = drafts.map((d) => (done.has(`${d.user ?? "1"}|${d.ts}|${d.text}`) || skipped.includes(d.n ?? 0) ? { ...d, confirmedAt: at } : d))
      process.stdout.write(`\nconfirmed ${lines.length} → ${LOOP_SET} (${merged.length} lines); ${skipped.length} skipped as not test lines\n`)
      for (const r of refused) process.stdout.write(`  #${r.n} not saved: ${r.problems.join(" ")}\n`)
    }
    writeJsonl(DRAFTS, drafts)

    const cards = loopCards()
    const [card, prev] = cards
    const slips = card ? laneSlips(card.rows, prev?.rows ?? null, DAY) : []
    const health = jsonl<HealthTurn & { text?: string; reply?: string }>(HEALTH)
    const loopSet = jsonl<LoopLine>(LOOP_SET)
    const userOf = new Map(loopSet.map((l) => [l.text, l.user]))
    let kept: Suggestion[] = []
    try {
      kept = JSON.parse(fs.readFileSync(SUGGESTIONS, "utf8"))
    } catch {}
    const draftFiles = fs
      .readdirSync(draftsDir)
      .filter((f) => f.endsWith("-new-lines.jsonl"))
      .map((f) => path.join(draftsDir, f))
      .map((file) => ({ file, drafts: file === DRAFTS ? drafts : carryProposals(jsonl<LoopDraft>(file), []) }))
    const suggestions = mergeSuggestions(kept, freshSuggestions({ day: DAY, now: Date.now(), draftFiles, health, slips, userOf: (t) => userOf.get(t), checked: CHECK ? (loopCards(CHECK, 1)[0]?.rows ?? null) : null }), DAY)
    fs.mkdirSync(LOOP_DIR, { recursive: true })
    fs.writeFileSync(`${SUGGESTIONS}.tmp`, JSON.stringify(suggestions, null, 1))
    fs.renameSync(`${SUGGESTIONS}.tmp`, SUGGESTIONS)
    const week = weekReport(weekByUser(health, suggestions, Date.now()), suggestions, DAY)
    fs.mkdirSync(path.join(LOOP_DIR, "weekly"), { recursive: true })
    fs.writeFileSync(path.join(LOOP_DIR, "weekly", `${DAY}.md`), week)
    const open = suggestions.filter((s) => s.status === "open" || s.status === "needs-you" || s.status === "branch-ready")
    const report = loopReport({
      day: DAY,
      since: SINCE,
      draftsFile: DRAFTS,
      drafts,
      health,
      card: card ? { ...card, n: card.rows.length } : null,
      slips,
      setSize: loopSet.length,
      now: CHECK ? (loopCards(CHECK, 1)[0]?.rows ?? null) : null,
    }) + `\n${convoSection(convoDrafts, convoFile, convoSets.length)}\n\n${formatCoverage(coverage)}\n` + `\n## 4. Suggestions\n\n${open.length} open in \`${SUGGESTIONS}\` (Suggestions page of the admin dashboard, http://127.0.0.1:4791/loop). The week per user: \`${path.join(LOOP_DIR, "weekly", `${DAY}.md`)}\`.\n\n${open.map((s) => `- [${s.kind} · ${s.status}] ${s.title}`).join("\n")}\n`
    const out = path.join(LOOP_DIR, "reports", `${DAY}.md`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, report)
    fs.writeFileSync(path.join(LOOP_DIR, "latest.md"), report)
    process.stdout.write(`\nreport → ${out}\n`)
  })
})
