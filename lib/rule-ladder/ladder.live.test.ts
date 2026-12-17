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
 * (all gitignored), with the BIMBY arrows (R3, `arrows.ts`), correction reach over the vault copy (R4, `reach.ts`) and the laws (R5,
 * `laws.ts`, `graph-laws.ts`) at the end. Holds case ids, never line text. Asserts nothing.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import { LISTS_HELPER_ID } from "@/lib/agents/adapters/lists-helper"
import type { ShadowReport } from "@/lib/bim-scorecard/shadow"
import { LISTS_HELPER_SKILLS, TRACKING_HELPER_SKILLS } from "@/lib/skills/seeds"
import { HELPER_AGENT_ID } from "@/lib/tracking-helper/learn"
import { DEFAULT_GAP, DEFAULT_TAKE } from "@/lib/bim-gate/score"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { TOLD_PATTERNS } from "@/lib/modas/self-image/told"
import { claimRuleCards, formatLadder, gateCards, ladderSummary, laneCards, listRuleCards, relationRuleCards, replayFromScorecard, replayFromVerdict, RUNG_NAMES, skillCards, type LaneReplay } from "./card"
import { door, formatMoves, type LadderState } from "./door"
import { arrowsOf, checkContracts, formatArrows } from "./arrows"
import { BIMBY_ROOMS } from "./bimby-rooms"
import { bimbySources } from "./sources"
import { FLOWS } from "@/lib/bim-flow/flows"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { allFlowLaws, formatGraphLaws, orphanClaims, sourcelessStructure, STRUCTURE_IDS_SINCE } from "./graph-laws"
import { earnedLine, laneTableLaws } from "./laws"
import type { RuleCard } from "./card"
import { claimExposure, correctionReach, correctionsIn, formatReach, type ReachItem, type ReachRow } from "./reach"

const on = !!process.env.RULE_LADDER
const SHADOW = "data/bim-shadow"
const OUT = "data/rule-ladder"
const STATE = path.join(OUT, "state.json")
const MOVES = path.join(OUT, "moves.jsonl")
const VIEW = path.join(OUT, "view.json")
const SCORECARDS = "data/bim-scorecards"
const KEPT = "data/verdict-replay/kept.jsonl"
/** The hub's vault copy (gitignored), read as JSON: no stores are loaded. */
const VAULT = "data/shared-persist.json"

/** Items and ledger from the hub's vault copy, or null when there is none. */
function readVault(): { items: ReachItem[]; ledger: Record<string, ReachRow[]> } | null {
  if (!fs.existsSync(VAULT)) return null
  const raw = (JSON.parse(fs.readFileSync(VAULT, "utf8")) as { items?: Record<string, string> }).items ?? {}
  const items = ((raw["brain2-task-storage"] ? JSON.parse(raw["brain2-task-storage"]) : {}).state?.tasks ?? []) as ReachItem[]
  const ledger = (raw["brain2-item-activity"] ? JSON.parse(raw["brain2-item-activity"]) : {}) as Record<string, ReachRow[]>
  return { items, ledger }
}

/** Correction reach (R4) over the vault copy, or a line saying there is none. */
function reachSection(today: string): string {
  const v = readVault()
  if (!v) return "## Correction reach (R4)\n\nNo vault copy at `data/shared-persist.json`.\n"
  const reports = correctionsIn(v.items, v.ledger).map((c) => correctionReach(c, v.items, v.ledger, today))
  return formatReach(reports, { claims: v.items.filter((i) => i.type === "claim").length, records: claimExposure(v.items, v.ledger, today).length })
}

/** The laws (R5): the lane table and every flow from code, claims and structure from the vault copy. */
function lawsSection(today: string, cards: readonly RuleCard[]): string {
  const v = readVault()
  const breaks = [
    ...laneTableLaws(),
    ...allFlowLaws(FLOWS),
    ...(v ? orphanClaims(v.items, today) : []),
    ...(v ? sourcelessStructure(v.items as never, v.ledger as unknown as Record<string, ItemActivityEntry[]>, STRUCTURE_IDS_SINCE) : []),
  ]
  const head = `${earnedLine(cards)} ${FLOWS.length} flows checked${v ? "" : "; no vault copy, so claims and structure were not"}.`
  return formatGraphLaws(breaks, `## Laws (R5)\n\n${head}`)
}

/** The newest code-only scorecard, cut to chat-lane fields. Line text is not kept. */
function scorecardReplays(): { file: string; replays: LaneReplay[] } | null {
  if (!fs.existsSync(SCORECARDS)) return null
  const file = fs
    .readdirSync(SCORECARDS)
    .filter((f) => f.endsWith(".json") && f.includes("code"))
    .sort()
    .pop()
  if (!file) return null
  const rows = (JSON.parse(fs.readFileSync(path.join(SCORECARDS, file), "utf8")) as { rows?: { id?: string; expectedChatLane?: string; chatLane?: string; chatLaneRight?: boolean }[] }).rows ?? []
  const replays = rows.flatMap((r) => {
    const one = r.id ? replayFromScorecard({ id: r.id, expectedChatLane: r.expectedChatLane, chatLane: r.chatLane, chatLaneRight: r.chatLaneRight }) : null
    return one ? [one] : []
  })
  return { file, replays }
}

/** Kept route corrections whose was and should-be are both chat lanes. */
function verdictReplays(): LaneReplay[] {
  if (!fs.existsSync(KEPT)) return []
  const lanes = new Set<string>(CHAT_LANES.map((l) => l.id))
  const out: LaneReplay[] = []
  for (const line of fs.readFileSync(KEPT, "utf8").split("\n")) {
    if (!line.trim()) continue
    try {
      const k = JSON.parse(line) as { why?: string; case?: { id?: string; expected?: string; got?: string; tags?: string[] } }
      if (k.why !== "route" && !k.case?.tags?.includes("route")) continue
      const one = replayFromVerdict({ id: k.case?.id ?? "", was: k.case?.got, shouldBe: k.case?.expected }, lanes)
      if (one) out.push(one)
    } catch {
      /* a torn line is skipped */
    }
  }
  return out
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
    const score = scorecardReplays()
    const routes = verdictReplays()
    const cards = [
      ...laneCards(shadow?.rep.rows ?? [], CHAT_LANES, [...(score?.replays ?? []), ...routes]),
      ...skillCards({ agentId: HELPER_AGENT_ID, skills: TRACKING_HELPER_SKILLS }),
      ...skillCards({ agentId: LISTS_HELPER_ID, skills: LISTS_HELPER_SKILLS }),
      ...gateCards({ take: DEFAULT_TAKE, gap: DEFAULT_GAP }),
      ...listRuleCards([]),
      ...relationRuleCards([]),
      ...claimRuleCards(TOLD_PATTERNS.map((p) => ({ key: p.key, kind: p.kind }))),
    ]
    const sum = ladderSummary(cards)
    const head = [
      "The rung in the table is the room's. The move is the door's. A card with no case is unproven.",
      `Shadow report: ${shadow ? `\`${shadow.file}\` (${shadow.rep.counts.lines} lines)` : "none yet, run `npm run bim:shadow`"}.`,
      `Replays: ${score ? `scorecard \`${score.file}\` (${score.replays.length} chat-lane rows)` : "no code scorecard"}; ${routes.length} verdict-replay routes that name two chat lanes.`,
      "Skills: hand-written seeds only. List rules, relation rules and standing rules live in the browser and are not read here. Claim-rule seeds and the mixed-rule floor are.",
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
    const md = `${formatLadder(sum, head)}\n${formatMoves(res, (r) => RUNG_NAMES[r])}\n${formatArrows(arrows, checkContracts(arrows, BIMBY_ROOMS))}\n${reachSection(today)}\n${lawsSection(today, cards)}`
    fs.writeFileSync(path.join(OUT, `${stamp}-ladder.md`), md)
    fs.writeFileSync(path.join(OUT, "latest.md"), md)
    fs.writeFileSync(path.join(OUT, `${stamp}-ladder.json`), JSON.stringify({ at: res.state.at, cards, moves: res.moves }, null, 2))
    const view = {
      at: res.state.at,
      note: "The rung on a card is its room's. A move is the door's. A card with no case is unproven.",
      waiting: res.waiting.map((id) => {
        const h = res.state.cards[id]
        return { id, name: h?.name ?? id, storeRung: h?.storeRung ?? 0, canJudge: (h?.storeRung ?? 0) >= 2 }
      }),
      unproven: res.unproven.map((id) => {
        const c = cards.find((x) => x.id === id)
        return { id, name: c?.name ?? id, rung: c?.rung ?? 0 }
      }),
      contradicted: sum.contradicted.map((c) => ({ id: c.id, name: c.name, rung: c.rung, evidence: c.evidence.length, against: c.counterexamples.length, note: c.counterexamples[0]?.note ?? "" })),
      moves: res.moves.map((m) => ({ id: m.id, name: m.name, kind: m.kind, from: m.from, to: m.to, why: m.why, ...(m.by ? { by: m.by } : {}) })),
      earned: earnedLine(cards),
    }
    fs.writeFileSync(VIEW, JSON.stringify(view, null, 2))
    console.log(md)
  })
})
