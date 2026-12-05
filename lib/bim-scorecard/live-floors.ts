/**
 * lib/bim-scorecard/live-floors.ts — Floors and the judge for the private runs (node only)
 *
 * `real-lines.live.test.ts` and `convos.live.test.ts` call these after a card is made:
 *
 * - `judgeCard`: when `BIM_SCORECARD_JUDGE` is set (`1` = the chat crew's main model, or a model name), every row with
 *   a written expectation worth grading (`wantsJudge`) is read by the judge on this Mac's Ollama. The verdict goes
 *   on the row and the totals on the card (`judged`).
 * - `holdLiveFloors`: the card's areas against `data/bim-scorecards/floors/<set>.<variant>.json` (gitignored). The
 *   floors are raised to every new pass. A hard loss (`areas.ts`) is returned so the run fails and names the area;
 *   `BIM_SCORECARD_ACCEPT_LOSS=1` takes those cases out of the floors on purpose instead.
 */

import fs from "node:fs"
import path from "node:path"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { acceptLoss, checkFloors, floorsFile, formatAreas, raiseFloors, type AreaLoss, type Floors } from "./areas"
import type { SavedCard } from "./card"
import { judgedTotals, judgeRow, wantsJudge } from "./judge"

export const FLOORS_DIR = "data/bim-scorecards/floors"

/** The model the judge uses, or null when the run did not ask for one or no model is up. */
async function judgeModel(): Promise<string | null> {
  const want = process.env.BIM_SCORECARD_JUDGE
  if (!want || want === "0") return null
  if (want !== "1") return want
  const crew = await chatCrew().catch(() => null)
  return crew?.main ?? null
}

/** Grades the card's rows in place and returns how many were judged. */
export async function judgeCard(card: SavedCard, onRow?: (done: number, of: number) => void): Promise<number> {
  const model = await judgeModel()
  if (!model) return 0
  const call = ollamaCall(model, AbortSignal.timeout(6 * 60 * 60 * 1000))
  const rows = card.rows.filter((r) => wantsJudge(r.convo ? r.expectedAction : r.expectedAction, r.text))
  let done = 0
  for (const r of rows) {
    const v = await judgeRow(call, model, {
      said: r.text,
      ...(r.convo ? { before: r.convo.before.map((text) => ({ who: "you" as const, text })) } : {}),
      expectation: r.expectedAction!,
      reply: r.reply,
      ...(r.route ? { route: r.route } : {}),
      ...(r.plan ? { plan: r.plan } : {}),
      ...(r.writes ? { writes: r.writes } : {}),
      ...(r.diff ? { diff: r.diff } : {}),
    })
    if (v) r.judge = v
    onRow?.(++done, rows.length)
  }
  // `asked` against the graded count shows a model that did not answer (busy, timed out) apart from real fails.
  card.judged = { ...judgedTotals(card.rows.map((r) => r.judge), model), asked: rows.length }
  return rows.length
}

/** Checks and raises this run's floors. Returns the printout and the losses that must fail the run. */
export function holdLiveFloors(card: SavedCard, set: string): { text: string; hard: AreaLoss[] } {
  const file = path.join(FLOORS_DIR, floorsFile(set, card.variant))
  const floors = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Floors) : null
  const losses = checkFloors(card, floors)
  const hard = losses.filter((l) => !l.soft)
  const accept = process.env.BIM_SCORECARD_ACCEPT_LOSS === "1"
  let next = raiseFloors(floors, { ...card, source: set })
  if (accept && hard.length) next = acceptLoss(next, hard)
  fs.mkdirSync(FLOORS_DIR, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(next, null, 1))
  const note = !floors ? `\nfirst floors for ${set} (${card.variant}) → ${file}` : accept && hard.length ? `\naccepted ${hard.reduce((n, l) => n + l.lost.length, 0)} lost cases out of the floors (BIM_SCORECARD_ACCEPT_LOSS=1)` : ""
  return { text: `${formatAreas(card, floors, losses)}${note}`, hard: accept ? [] : hard }
}

/** The line set a card's floors belong to: the file name, without the run's own notes. */
export const floorSet = (file: string) => path.basename(file).replace(/\.jsonl?$/, "")

/** The judge's totals in one line, saying so when the model did not answer. Pure. */
export function judgeLine(j: NonNullable<SavedCard["judged"]>): string {
  const graded = j.pass + j.partial + j.fail
  const silent = (j.asked ?? graded) - graded
  return `judge ${j.model}: ${j.pass} pass, ${j.partial} partial, ${j.fail} fail${silent ? ` · ${silent} of ${j.asked} not graded (the model did not answer)` : ""}`
}
