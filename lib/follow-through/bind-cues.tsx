/**
 * lib/follow-through/bind-cues.tsx — Hand the live day facts to a hold
 *
 * Mounted from the root layout so a plan said in chat can count calendar, place, sleep, and the
 * episode. This file is the one that may import the stream. The predict store must not.
 */
"use client"

import { livePredictCues } from "./live-cues"
import { setPredictCueReader } from "./predict-store"

export function bindPredictCues(): void {
  setPredictCueReader(() => {
    try {
      return livePredictCues()
    } catch {
      return {}
    }
  })
}

bindPredictCues()

/** Renders nothing. Loading it is what binds the cues. */
export function PredictCueBind(): null {
  return null
}
