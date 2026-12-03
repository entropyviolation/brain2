/**
 * lib/capture-points.ts — One ledger grant for a line you sent or a log you saved
 *
 * The amount is the Points rules row (`capture.messagePoints`, `capture.logPoints`).
 * Each grant has its own ledger id, so a second line the same day is a second point.
 */
"use client"

import { pointsRuleValue } from "@/lib/points-rules-live"
import type { PointsRuleId } from "@/lib/points-rules"
import { usePointsStore } from "@/lib/points-store"

export function awardCapturePoints(id: PointsRuleId, taskId: string, description: string, date?: Date): void {
  const points = pointsRuleValue(id)
  if (!Number.isFinite(points) || points <= 0) return
  usePointsStore.getState().addPoints(taskId, points, description, date)
}
