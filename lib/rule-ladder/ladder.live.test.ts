/**
 * Opt-in: the rule ladder (R0, `docs/RULE_LADDER_PLAN.md`) over what the Mac can read. Run with
 * `npm run rules:ladder`, or by hand:
 *
 *   RULE_LADDER=1 npx vitest run lib/rule-ladder/ladder.live.test.ts
 *
 * Reads the newest `data/bim-shadow/*-shadow.json` (from `npm run bim:shadow`) and the hand-written skill seeds.
 * Live skill banks and standing rules sit in the browser's storage, so they are not read here. Then the door (R2,
 * `door.ts`) compares with last night's `data/rule-ladder/state.json`, saves the new state and appends tonight's moves
 * to `data/rule-ladder/moves.jsonl`. Writes `data/rule-ladder/<stamp>-ladder.md` and `.json`, and `latest.md`
 * (all gitignored), with the BIMBY arrows (R3, `arrows.ts`) and correction reach over the vault copy (R4, `reach.ts`) at the end. Holds case ids, never line text. Asserts nothing.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import { LISTS_HELPER_ID } from "@/lib/agents/adapters/lists-helper"
import type { ShadowReport } from "@/lib/bim-scorecard/shadow"
import { LISTS_HELPER_SKILLS, TRACKING_HELPER_SKILLS } from "@/lib/skills/seeds"
import { HELPER_AGENT_ID } from "@/lib/tracking-helper/learn"
import { formatLadder, ladderSummary, laneCards, RUNG_NAMES, skillCards } from "./card"
import { door, formatMoves, type LadderState } from "./door"
import { arrowsOf, checkContracts, formatArrows } from "./arrows"
import { BIMBY_ROOMS } from "./bimby-rooms"
import { bimbySources } from "./sources"
import { claimExposure, correctionReach, correctionsIn, formatReach, type ReachItem, type ReachRow } from "./reach"

const on = !!process.env.RULE_LADDER
const SHADOW = "data/bim-shadow"
const OUT = "data/rule-ladder"
const STATE = path.join(OUT, "state.json")
const MOVES = path.join(OUT, "moves.jsonl")
/** The hub's vault copy (gitignored), read as JSON: no stores are loaded. */
const VAULT = "data/shared-persist.json"

/** Correction reach (R4) over the vault copy, or a line saying there is none. */
function reachSection(today: string): string {
  if (!fs.existsSync(VAULT)) return "## Correction reach (R4)\n\nNo vault copy at `data/shared-persist.json`.\n"
  const raw = (JSON.parse(fs.readFileSync(VAULT, "utf8")) as { items?: Record<string, string> }).items ?? {}
  const items = ((raw["brain2-task-storage"] ? JSON.parse(raw["brain2-task-storage"]) : {}).state?.tasks ?? []) as ReachItem[]
  const ledger = (raw["brain2-item-activity"] ? JSON.parse(raw["brain2-item-activity"]) : {}) as Record<string, ReachRow[]>
  const reports = correctionsIn(items, ledger).map((c) => correctionReach(c, items, ledger, today))
  return formatReach(reports, { claims: items.filter((i) => i.type === "claim").length, records: claimExposure(items, ledger, today).length })
}

function newestShadow(): { file: string; rep: ShadowReport } | null {
  if (!fs.existsSync(SHADOW)) return null
  const file = fs
    .readdirSync(SHADOW)
    .filter((f) => f.endsWith("-shadow.json"))
    .sort()
    .pop()
  return file ? { file, rep: JSON.parse(fs.readFileSync(path.join(SHADOW, file), "utf8")) as ShadowReport } : null
}

describe.skipIf(!on)("rule ladder (live)", () => {
  it("writes the cards and the ladder", () => {
    const shadow = newestShadow()
    const cards = [
      ...laneCards(shadow?.rep.rows ?? []),
      ...skillCards({ agentId: HELPER_AGENT_ID, skills: TRACKING_HELPER_SKILLS }),
      ...skillCards({ agentId: LISTS_HELPER_ID, skills: LISTS_HELPER_SKILLS }),
    ]
    const sum = ladderSummary(cards)
    const head = [
      `Shadow report: ${shadow ? `\`${shadow.file}\` (${shadow.rep.counts.lines} lines)` : "none yet, run `npm run bim:shadow`"}.`,
      "Skills: hand-written seeds only. Live banks and standing rules live in the browser and are not read here.",
    ]
    const now = new Date()
    const stamp = now.toISOString().slice(0, 16).replace(/[T:]/g, "-")
    fs.mkdirSync(OUT, { recursive: true })
    const prev: LadderState = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { cards: {} }
    const res = door(prev, cards, now)
    fs.writeFileSync(`${STATE}.tmp`, JSON.stringify(res.state, null, 1))
    fs.renameSync(`${STATE}.tmp`, STATE)
    if (res.moves.length) fs.appendFileSync(MOVES, res.moves.map((m) => JSON.stringify({ at: res.state.at, ...m })).join("\n") + "\n")
    const arrows = arrowsOf(bimbySources())
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    const md = `${formatLadder(sum, head)}\n${formatMoves(res, (r) => RUNG_NAMES[r])}\n${formatArrows(arrows, checkContracts(arrows, BIMBY_ROOMS))}\n${reachSection(today)}`
    fs.writeFileSync(path.join(OUT, `${stamp}-ladder.md`), md)
    fs.writeFileSync(path.join(OUT, "latest.md"), md)
    fs.writeFileSync(path.join(OUT, `${stamp}-ladder.json`), JSON.stringify({ at: res.state.at, cards, moves: res.moves }, null, 2))
    console.log(md)
  })
})
