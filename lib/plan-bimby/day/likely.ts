/**
 * lib/plan-bimby/day/likely.ts — The Likely day on a day plan (P1)
 *
 * `forecastPlan` sums `shownP` for a row that already has a held guess, otherwise the base-rate
 * `pDone`. `forecastText` uses the base rate for a plaintext plan (the morning review).
 * `applyLikely` is what "Use the likely day" changes: a dropped row leaves, a row still longer
 * than 10 minutes starts at 10 minutes, a row with a usual hour is placed there, a paired row keeps a note.
 * Nothing here writes a store.
 */
import { hedgeForTier, isLikelyMoveLine, likelyDay, SHRINK_MINUTES, usualHours, type LikelyDay, type LikelyItem } from "@/lib/follow-through/likely"
import { baseRates, pushBand, rungGate, shownP } from "@/lib/follow-through/predict"
import { usePredictStore } from "@/lib/follow-through/predict-store"
import type { Ledger } from "@/lib/follow-through/types"
import { readDay } from "./read"
import { layout } from "./schedule"
import type { DayItem, DayPlan } from "./types"

export function forecastPlan(plan: Pick<DayPlan, "items" | "until" | "from">, ledger: Ledger, now: Date): LikelyDay | null {
  const starts = new Map(layout(plan, now).rows.map((r) => [r.id, r.start]))
  const preds = usePredictStore.getState().predictions
  const gate = rungGate(preds, now)
  const held = new Map(preds.map((p) => [p.stepId, p]))
  const items: LikelyItem[] = plan.items
    .filter((i) => !i.doneAt)
    .map((i) => {
      const stored = i.stepId ? held.get(i.stepId) : undefined
      return {
        id: i.id,
        title: i.title,
        hedge: hedgeForTier(i.tier),
        push: pushBand(i.resistance),
        minutes: i.estimate.minutes,
        ...(starts.has(i.id) ? { startMin: starts.get(i.id) } : {}),
        ...(stored ? { p: shownP(stored, gate.use) } : {}),
      }
    })
  return likelyDay(items, baseRates(ledger), usualHours(ledger))
}

/** A plaintext plan, read the same way as a day card. No clock, so a move names the hour and does not place a row. */
export function forecastText(text: string, ledger: Ledger, _now: Date): LikelyDay | null {
  const read = readDay(text.split("\n").filter((line) => !isLikelyMoveLine(line)).join("\n"))
  if (read.items.length < 2) return null
  const items: LikelyItem[] = read.items.map((r, i) => ({
    id: `t${i}`,
    title: r.title,
    hedge: hedgeForTier(r.tier),
    push: "unknown",
    ...(r.minutes !== undefined ? { minutes: r.minutes } : {}),
  }))
  return likelyDay(items, baseRates(ledger), usualHours(ledger))
}

export interface AppliedLikely {
  plan: DayPlan
  said: string
  dropped: string[]
}

/** The plan after "Use the likely day". Dropped rows are listed and removed. */
export function applyLikely(plan: DayPlan, day: LikelyDay): AppliedLikely {
  const dropIds = new Set(day.slips.filter((s) => s.move === "drop").map((s) => s.itemId))
  const dropped = plan.items.filter((i) => dropIds.has(i.id)).map((i) => i.title)
  const items: DayItem[] = plan.items
    .filter((i) => !dropIds.has(i.id))
    .map((i) => {
      const next = i.after && dropIds.has(i.after) ? { ...i, after: undefined } : i
      const slip = day.slips.find((s) => s.itemId === i.id)
      if (!slip) return next
      if (slip.move === "shrink" && next.estimate.minutes > SHRINK_MINUTES) {
        return { ...next, estimate: { minutes: SHRINK_MINUTES, source: "you", basis: "The likely day starts it at 10 minutes." } }
      }
      if (slip.move === "move" && slip.hour !== undefined) {
        return { ...next, startAt: `${String(slip.hour).padStart(2, "0")}:00` }
      }
      if (slip.move === "pair") {
        return { ...next, note: [next.note, "Pair this with something you like."].filter(Boolean).join(" ") }
      }
      return next
    })
  const said = [
    dropped.length ? `Dropped on purpose: ${dropped.join(", ")}.` : "",
    day.slips.some((s) => s.move === "shrink") ? "The long ones start at 10 minutes." : "",
    day.slips.some((s) => s.move === "move") ? "The ones with a usual hour are placed there." : "",
    day.slips.some((s) => s.move === "pair") ? "The paired ones say so on the row." : "",
  ]
    .filter(Boolean)
    .join(" ")
  return { plan: { ...plan, items, revisions: plan.revisions + 1 }, said: said || "Using the likely day.", dropped }
}
