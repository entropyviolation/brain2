/**
 * lib/bim-gate/two-level-score.ts — G1.5 scored offline, the way G1 scores the gate
 *
 * Pure. The gate is trained on the coarse kind. On a held-out line it either narrows
 * (`filter`: only lanes of that kind) or it leaves today's order alone. A scorecard card
 * says which chat lane that order picked.
 *
 * If that lane is still offered, the same lane still takes the line, so both scores stand.
 * If it is not, and the labelled chat lane is not offered either, the chat score is a miss:
 * the right lane cannot run. If the labelled lane is still offered, the line is open.
 * Only `bim:gate-replay` can say whether a later lane gains it. `prefix` changes the words,
 * so it stays on that replay too.
 *
 * Compared with the order only on lines a card holds, same as `score.ts`.
 */

import type { ChatLaneId } from "@/lib/ingest/bim-lanes"
import { dayFolds, splitLastDays, type GateRow, type Split } from "./data"
import { LANE_KINDS, laneAllowed } from "./lane-kinds"
import { DEFAULT_GAP, DEFAULT_TAKE, trainGate, type ScoreOptions } from "./score"
import { pickKind, type KindPick } from "./two-level"

export interface TwoLevelScoreOptions {
  take?: number
  gap?: number
  train?: ScoreOptions["train"]
}

export interface TwoLevelLine {
  row: GateRow
  kind: string | null
  p: number
  lead: number
  acted: boolean
  /** The order's chat lane is still offered, or the gate did not narrow. */
  kept: boolean
  /** The gate narrowed, the winner was skipped, and the labelled chat lane is not offered. */
  hidden: boolean
  /** The winner was skipped and the labelled chat lane, if there is one, is still offered. */
  open: boolean
  orderLaneRight?: boolean
  orderChatRight?: boolean
  /** Coarse score when the turn is unchanged. Absent when a different lane would answer. */
  laneRight?: boolean
  /** Chat score when it is knowable: the order's, or a miss when the labelled lane is hidden. */
  chatRight?: boolean
}

const knownLane = (id: string | undefined): ChatLaneId | null => (id && id in LANE_KINDS ? (id as ChatLaneId) : null)

/** One line under one kind pick. Exported so a test can pass a pick without training. */
export function judgeTwoLevel(row: GateRow, pick: KindPick): TwoLevelLine {
  const acted = pick.acted && !!pick.kind
  const kind = pick.kind
  const winner = knownLane(row.order?.chatLane)
  const labelled = knownLane(row.chatLane)
  const kept = !acted || (!!winner && !!kind && laneAllowed(winner, kind))
  const labelOffered = !labelled || !kind || !acted || laneAllowed(labelled, kind)
  const hidden = acted && !kept && !!labelled && !labelOffered
  const open = acted && !kept && !hidden
  const orderLaneRight = row.order?.laneRight
  const orderChatRight = row.order?.chatLaneRight
  return {
    row,
    kind,
    p: pick.p,
    lead: pick.lead,
    acted,
    kept,
    hidden,
    open,
    ...(typeof orderLaneRight === "boolean" ? { orderLaneRight } : {}),
    ...(typeof orderChatRight === "boolean" ? { orderChatRight } : {}),
    ...(kept && typeof orderLaneRight === "boolean" ? { laneRight: orderLaneRight } : {}),
    ...(kept && typeof orderChatRight === "boolean" ? { chatRight: orderChatRight } : hidden ? { chatRight: false } : {}),
  }
}

/** Train on the coarse kind, then judge every test line. */
export function scoreTwoLevelSplit(split: Split, o: TwoLevelScoreOptions = {}): TwoLevelLine[] {
  const model = trainGate(split.train, { target: "lane", train: o.train })
  const take = o.take ?? DEFAULT_TAKE
  const gap = o.gap ?? DEFAULT_GAP
  return split.test.map((row) => judgeTwoLevel(row, pickKind(model, row.text, row.hour, take, gap)))
}

export function scoreTwoLevelFolds(rows: GateRow[], o: TwoLevelScoreOptions = {}, k = 5): TwoLevelLine[] {
  return dayFolds(rows, k).flatMap((s) => scoreTwoLevelSplit(s, o))
}

export function scoreTwoLevelLastDays(rows: GateRow[], o: TwoLevelScoreOptions = {}, share = 0.2): { results: TwoLevelLine[]; testDays: string[] } {
  const split = splitLastDays(rows, share)
  return { results: scoreTwoLevelSplit(split, o), testDays: split.testDays }
}

export interface TwoLevelTally {
  /** Lines a card also scored. */
  n: number
  acted: number
  kept: number
  hidden: number
  open: number
  /** Coarse, on lines whose winner is still offered. Two-level matches the order here. */
  laneN: number
  laneOrder: number
  laneRight: number
  /** Chat, on lines where the score is knowable (unchanged, or the labelled lane was hidden). */
  chatN: number
  chatOrder: number
  chatRight: number
}

/** The three chat and coarse columns share one set of lines each. */
export function tallyTwoLevel(results: TwoLevelLine[]): TwoLevelTally {
  const card = results.filter((r) => r.row.order)
  const lane = card.filter((r) => typeof r.laneRight === "boolean")
  const chat = card.filter((r) => typeof r.chatRight === "boolean" && typeof r.orderChatRight === "boolean")
  return {
    n: card.length,
    acted: card.filter((r) => r.acted).length,
    kept: card.filter((r) => r.kept).length,
    hidden: card.filter((r) => r.hidden).length,
    open: card.filter((r) => r.open).length,
    laneN: lane.length,
    laneOrder: lane.filter((r) => r.orderLaneRight).length,
    laneRight: lane.filter((r) => r.laneRight).length,
    chatN: chat.length,
    chatOrder: chat.filter((r) => r.orderChatRight).length,
    chatRight: chat.filter((r) => r.chatRight).length,
  }
}

const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")

/** A markdown section. Gains are not in this table: an open line needs the replay. */
export function formatTwoLevel(title: string, results: TwoLevelLine[]): string {
  const t = tallyTwoLevel(results)
  const lines = [
    `### ${title}`,
    "",
    `${t.n} lines that a card also scored. The gate would narrow ${t.acted} (${pct(t.acted, t.n)}). The order's lane stays offered on ${t.kept}, so those turns are unchanged. ${t.hidden} hide the labelled chat lane. ${t.open} are open: the winner was skipped and the labelled lane, if there is one, is still offered.`,
    "",
    "| | Lines | Order | Two-level |",
    "|---|---:|---:|---:|",
    `| Coarse, winner kept | ${t.laneN} | ${pct(t.laneOrder, t.laneN)} | ${pct(t.laneRight, t.laneN)} |`,
    `| Chat, knowable | ${t.chatN} | ${pct(t.chatOrder, t.chatN)} | ${pct(t.chatRight, t.chatN)} |`,
  ]
  return lines.join("\n")
}

/** One console line. */
export function twoLevelSummary(results: TwoLevelLine[]): string {
  const t = tallyTwoLevel(results)
  return `narrowed ${t.acted}/${t.n}, kept ${t.kept}, hidden ${t.hidden}, open ${t.open}, chat ${t.chatRight}/${t.chatN} against order ${t.chatOrder}/${t.chatN}`
}
