/**
 * lib/bim-gate/switch-score.ts — The gate's switch check on the frozen holdout (L2 of `docs/LEARN_AND_PRUNE_PLAN.md`)
 *
 * Pure. Trains on every row outside the frozen holdout, judges the holdout, and turns each line into a flip pair:
 * old = today's first-come order (the newest scorecard card), new = the mixed rule (`score.ts`) or G1.5's
 * two-level filter (`two-level-score.ts`). Only lines a card holds are compared, so both sides see the same lines.
 * Grouped by the coarse kind the line was labelled with, plus "all".
 */

import type { GateRow } from "./data"
import { scoreSplit, type LineResult, type ScoreOptions } from "./score"
import { splitHoldout, tallyFlips, type FlipPair, type FlipTally } from "./switch"
import { scoreTwoLevelSplit, type TwoLevelLine } from "./two-level-score"

/** A labelled line the person confirmed: full confidence. Loop drafts weigh less until confirmed. */
export const isPinned = (row: GateRow): boolean => row.confidence >= 1

export function mixedPairs(results: readonly LineResult[]): { row: GateRow; pair: FlipPair }[] {
  return results.flatMap((r) =>
    typeof r.orderRight === "boolean" && typeof r.mixedRight === "boolean" ? [{ row: r.row, pair: { oldRight: r.orderRight, newRight: r.mixedRight, pinned: isPinned(r.row) } }] : [],
  )
}

export function twoLevelPairs(results: readonly TwoLevelLine[]): { row: GateRow; pair: FlipPair }[] {
  return results.flatMap((r) =>
    typeof r.orderChatRight === "boolean" && typeof r.chatRight === "boolean" ? [{ row: r.row, pair: { oldRight: r.orderChatRight, newRight: r.chatRight, pinned: isPinned(r.row) } }] : [],
  )
}

/** "all" first, then each kind with at least `minN` lines, most lines first. */
export function groupTallies(items: readonly { row: GateRow; pair: FlipPair }[], minN = 1): { group: string; t: FlipTally }[] {
  const byKind = new Map<string, FlipPair[]>()
  for (const { row, pair } of items) {
    const list = byKind.get(row.lane) ?? []
    list.push(pair)
    byKind.set(row.lane, list)
  }
  const kinds = [...byKind.entries()].filter(([, ps]) => ps.length >= minN).sort((a, b) => b[1].length - a[1].length)
  return [{ group: "all", t: tallyFlips(items.map((i) => i.pair)) }, ...kinds.map(([group, ps]) => ({ group, t: tallyFlips(ps) }))]
}

export interface SwitchCheck {
  trainRows: number
  holdoutRows: number
  holdoutDays: string[]
  coarse: { group: string; t: FlipTally }[]
  chat: { group: string; t: FlipTally }[]
  twoLevel: { group: string; t: FlipTally }[]
}

/** The whole check: coarse mixed rule, chat-lane mixed rule, and G1.5, each against the order on the holdout. */
export function switchCheck(rows: readonly GateRow[], o: Partial<ScoreOptions> = {}): SwitchCheck {
  const { train, holdout } = splitHoldout(rows)
  const holdoutDays = [...new Set(holdout.flatMap((r) => (r.day ? [r.day] : [])))].sort()
  const split = (test: GateRow[]) => ({ train, test, testDays: holdoutDays })
  const coarse = scoreSplit(split(holdout), { ...o, target: "lane" })
  const chatTrain = train.filter((r) => r.chatLane)
  const chat = scoreSplit({ train: chatTrain, test: holdout.filter((r) => r.chatLane), testDays: holdoutDays }, { ...o, target: "chatLane" })
  const two = scoreTwoLevelSplit(split(holdout))
  return {
    trainRows: train.length,
    holdoutRows: holdout.length,
    holdoutDays,
    coarse: groupTallies(mixedPairs(coarse), 5),
    chat: groupTallies(mixedPairs(chat), 5),
    twoLevel: groupTallies(twoLevelPairs(two), 5),
  }
}
