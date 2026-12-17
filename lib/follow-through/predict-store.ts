/**
 * lib/follow-through/predict-store.ts — Held predictions, kept across reloads (P0)
 *
 * `hold` is called by the ledger after each reading; `score` by Sleep's Replay stage. A held prediction's guess is
 * never edited: scoring only adds `outcome` and `scoredAt`. Its own store so the ledger's shape does not change.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { holdPredictions, scorecard, scorePredictions, type Prediction, type Scorecard } from "./predict"
import type { Ledger } from "./types"

const MAX = 6000

interface PredictState {
  predictions: Prediction[]
  /** Hold a guess for each fresh open step that has none. Returns how many were held. */
  hold: (l: Ledger, now?: Date) => number
  /** Score every held guess whose step is now settled. Returns how many were scored. */
  score: (l: Ledger, now?: Date) => number
}

export const usePredictStore = create<PredictState>()(
  persist(
    (set, get) => ({
      predictions: [],
      hold: (l, now = new Date()) => {
        const held = new Set(get().predictions.map((p) => p.stepId))
        const fresh = holdPredictions(l, held, now)
        if (fresh.length) set((s) => ({ predictions: [...s.predictions, ...fresh].slice(-MAX) }))
        return fresh.length
      },
      score: (l, now = new Date()) => {
        const scored = scorePredictions(get().predictions, l, now)
        if (!scored.length) return 0
        const byId = new Map(scored.map((p) => [p.stepId, p]))
        set((s) => ({ predictions: s.predictions.map((p) => byId.get(p.stepId) ?? p) }))
        return scored.length
      },
    }),
    { name: persistKey("follow-predictions"), storage: createCogsJSONStorage(), partialize: (s) => ({ predictions: s.predictions }), version: 1 },
  ),
)

registerPersistRehydrator(persistKey("follow-predictions"), () => usePredictStore.persist.rehydrate())

export const predictionScorecard = (): Scorecard => scorecard(usePredictStore.getState().predictions)
