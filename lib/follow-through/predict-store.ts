/**
 * lib/follow-through/predict-store.ts — Held predictions, kept across reloads (P0, P2)
 *
 * `hold` is called by the ledger after each reading; `score` and `fit` by Sleep's Replay stage. A held prediction's
 * guess is never edited: scoring only adds `outcome`, `onTime`, and `scoredAt`. The nightly fit replaces `logit`
 * only, and the next hold writes that fit's chance beside the base rate. Day cues come from `setPredictCueReader`
 * (`bind-cues.tsx`), not from an import here. Its own store so the ledger's shape does not change.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { thoughtBook, thoughtCues } from "@/lib/thought-see/cues"
import { PREDICT_MODEL, fitRegression, holdPredictions, regressionMath, scorecard, scorePredictions, type LogitModel, type PredictCues, type Prediction, type Scorecard } from "./predict"
import type { Ledger } from "./types"

const MAX = 6000

/**
 * The app shell registers this. It is not imported here: the stream reader imports chat, and chat
 * imports this store, so a direct import would cycle. Until it is registered, the day columns stay unknown.
 */
let readCues: () => PredictCues = () => ({})

export function setPredictCueReader(fn: () => PredictCues): void {
  readCues = fn
}

function cues(): PredictCues {
  try {
    const base = readCues()
    const span = thoughtBook().span
    return span ? { ...base, thoughtSpan: span } : base
  } catch {
    return {}
  }
}

interface PredictState {
  predictions: Prediction[]
  /** Last nightly fit. Null until there are enough settled steps. */
  logit: LogitModel | null
  /** Hold a guess for each fresh open step that has none. Returns how many were held. */
  hold: (l: Ledger, now?: Date) => number
  /** Score every held guess whose step is now settled. Returns how many were scored. */
  score: (l: Ledger, now?: Date) => number
  /** Fit rung 2 for the next hold. Keeps the previous fit when this night has too few steps. */
  fit: (l: Ledger, now?: Date) => LogitModel | null
  /** The Likely day was shown for these steps. The guess stays as it was held. */
  markShown: (stepIds: readonly string[]) => number
}

export const usePredictStore = create<PredictState>()(
  persist(
    (set, get) => ({
      predictions: [],
      logit: null,
      hold: (l, now = new Date()) => {
        const held = new Set(get().predictions.map((p) => p.stepId))
        const fresh = holdPredictions(l, held, now, get().logit, thoughtCues(), cues())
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
      fit: (l, now = new Date()) => {
        const model = fitRegression(l, now, thoughtCues(), cues())
        if (model) set({ logit: model })
        return model ?? get().logit
      },
      markShown: (stepIds) => {
        const ids = new Set(stepIds)
        const cur = get().predictions
        let n = 0
        const next = cur.map((p) => {
          if (!ids.has(p.stepId) || p.shown) return p
          n += 1
          return { ...p, shown: true }
        })
        if (n) set({ predictions: next })
        return n
      },
    }),
    { name: persistKey("follow-predictions"), storage: createCogsJSONStorage(), partialize: (s) => ({ predictions: s.predictions, logit: s.logit }), version: 1 },
  ),
)

registerPersistRehydrator(persistKey("follow-predictions"), () => usePredictStore.persist.rehydrate())

export const predictionScorecard = (now = new Date()): Scorecard => scorecard(usePredictStore.getState().predictions, PREDICT_MODEL, now)

/** The weight list, once rung 2 has won the gate. Empty until then, so the findings reply can append it. */
export function predictionMath(now = new Date()): string {
  const { logit, predictions } = usePredictStore.getState()
  if (!logit || !scorecard(predictions, PREDICT_MODEL, now).gateMet) return ""
  return regressionMath(logit)
}
