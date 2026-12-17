/**
 * components/Reviews/end/SteerWeek.tsx — The week's steer block
 *
 * Strategy scoreboard, calibration of held predictions, and the thought map
 * for the seven local days ending today. The ways-of-thinking trial stays
 * beside this, in `ThinkingTrialCard`.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { ThoughtMap } from "@/components/Lab/ThoughtSee/ThoughtMap"
import { formatLocalDateKey } from "@/lib/date-utils"
import { predictionScorecard, usePredictStore } from "@/lib/follow-through/predict-store"
import { strategyScoreboard, useStrategyStore } from "@/lib/strategy-library/store"
import { daysEnding } from "@/lib/thought-see/lines"
import { loadThoughtMeta } from "@/lib/thought-see/store"
import type { ThoughtSnapshot } from "@/lib/thought-see/types"

const WEEK_DAYS = 7

function pct(n: number): string {
  return `${Math.round(n * 100)}%`
}

export function SteerWeek() {
  const arms = useStrategyStore((s) => s.arms)
  const predictions = usePredictStore((s) => s.predictions)
  const rows = useMemo(() => strategyScoreboard(), [arms])
  const card = useMemo(() => predictionScorecard(), [predictions])
  const bins = card.bins.filter((bin) => bin.n > 0)
  const onTime = card.onTimeBins.filter((bin) => bin.n > 0)
  const [snap, setSnap] = useState<ThoughtSnapshot | null | undefined>(undefined)
  const today = formatLocalDateKey(new Date())
  const days = daysEnding(today, WEEK_DAYS)

  useEffect(() => {
    let live = true
    loadThoughtMeta()
      .then((meta) => {
        if (live) setSnap(meta?.snapshot ?? null)
      })
      .catch(() => {
        if (live) setSnap(null)
      })
    return () => {
      live = false
    }
  }, [])

  return (
    <section className="space-y-4" data-testid="steer-week">
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Strategy scoreboard</h3>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No strategy scores yet.</p>
        ) : (
          <ul className="text-sm">
            {rows.map((row) => (
              <li key={`${row.context}:${row.id}`}>
                {row.id} · {row.context} · {pct(row.score)}
                {row.down ? " · down" : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Calibration</h3>
        <p className="text-sm">{card.line}</p>
        {bins.length > 0 ? (
          <ul className="text-sm">
            {bins.map((bin) => (
              <li key={bin.from}>
                said {pct(bin.said)}, happened {pct(bin.happened)} ({bin.n})
              </li>
            ))}
          </ul>
        ) : null}
        {onTime.length > 0 ? (
          <ul className="text-sm">
            {onTime.map((bin) => (
              <li key={`on-${bin.from}`}>
                on time, said {pct(bin.said)}, happened {pct(bin.happened)} ({bin.n})
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Thought map</h3>
        {snap ? (
          <ThoughtMap snap={snap} today={today} days={days} />
        ) : snap === null ? (
          <p className="text-sm text-muted-foreground">No thought map yet.</p>
        ) : null}
      </div>
    </section>
  )
}
