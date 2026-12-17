/**
 * lib/strategy-library/store.ts — This person's switches, posteriors, and offers
 *
 * One vault (`brain2-strategy-library`), the same kind of store as the coach prefs.
 * `prefs` is what a settings screen edits (`setStrategyPrefs`). `arms` is the
 * scoreboard: Beta `a, b` per strategy per context. Offers are the nudges not yet scored.
 */
"use client"

import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import type { ArmScore, OutcomeMark } from "./bandit"
import { bumpArm, freshArm } from "./bandit"
import { DEFAULT_STRATEGY_PREFS, strategyDay, type StrategyPrefs } from "./strategies"

export interface StrategyOffer {
  id: string
  at: string
  day: string
  strategyId: string
  context: string
  stepId?: string
  settled: boolean
}

interface StrategyState {
  prefs: StrategyPrefs
  /** Context key → strategy id → posterior. */
  arms: Record<string, Record<string, ArmScore>>
  offers: StrategyOffer[]
  setPrefs: (patch: Partial<Omit<StrategyPrefs, "kinds" | "tones" | "arms">> & { kinds?: StrategyPrefs["kinds"]; tones?: StrategyPrefs["tones"]; arms?: StrategyPrefs["arms"] }) => void
  commit: (offer: Omit<StrategyOffer, "settled">) => void
  /** `null` settles without a hit or a miss (a dropped step). */
  settle: (id: string, mark: OutcomeMark | null) => void
}

const MAX_OFFERS = 200

export const useStrategyStore = create<StrategyState>()(
  persist(
    (set, get) => ({
      prefs: { ...DEFAULT_STRATEGY_PREFS, tones: { ...DEFAULT_STRATEGY_PREFS.tones }, arms: { ...DEFAULT_STRATEGY_PREFS.arms }, kinds: {} },
      arms: {},
      offers: [],
      setPrefs: (patch) =>
        set((s) => ({
          prefs: {
            ...s.prefs,
            ...patch,
            kinds: { ...s.prefs.kinds, ...patch.kinds },
            tones: { ...s.prefs.tones, ...patch.tones },
            arms: { ...s.prefs.arms, ...patch.arms },
          },
        })),
      commit: (offer) => set((s) => ({ offers: [...s.offers, { ...offer, settled: false }].slice(-MAX_OFFERS) })),
      settle: (id, mark) => {
        const offer = get().offers.find((o) => o.id === id)
        if (!offer || offer.settled) return
        set((s) => {
          const offers = s.offers.map((o) => (o.id === id ? { ...o, settled: true } : o))
          if (!mark || !mark.count) return { offers }
          const row = s.arms[offer.context]?.[offer.strategyId] ?? freshArm()
          return {
            offers,
            arms: {
              ...s.arms,
              [offer.context]: { ...s.arms[offer.context], [offer.strategyId]: bumpArm(row, mark) },
            },
          }
        })
      },
    }),
    {
      name: persistKey("strategy-library"),
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (s) => ({ prefs: s.prefs, arms: s.arms, offers: s.offers }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<StrategyState>
        const prefs = p.prefs ?? DEFAULT_STRATEGY_PREFS
        return {
          ...current,
          arms: p.arms && typeof p.arms === "object" ? p.arms : {},
          offers: Array.isArray(p.offers) ? p.offers : [],
          prefs: {
            ...DEFAULT_STRATEGY_PREFS,
            ...prefs,
            kinds: { ...DEFAULT_STRATEGY_PREFS.kinds, ...prefs.kinds },
            tones: { ...DEFAULT_STRATEGY_PREFS.tones, ...prefs.tones },
            arms: { ...DEFAULT_STRATEGY_PREFS.arms, ...prefs.arms },
            selfCompassion: prefs.selfCompassion ?? DEFAULT_STRATEGY_PREFS.selfCompassion,
          },
        }
      },
    },
  ),
)

registerPersistRehydrator(persistKey("strategy-library"), () => useStrategyStore.persist.rehydrate())

/** What a settings screen calls. Kinds, tones, and single arms merge; omitted switches stay. */
export function setStrategyPrefs(patch: Parameters<StrategyState["setPrefs"]>[0]): void {
  useStrategyStore.getState().setPrefs(patch)
}

export function strategyPrefs(): StrategyPrefs {
  return useStrategyStore.getState().prefs
}

export function offersToday(now: Date): number {
  const day = strategyDay(now)
  return useStrategyStore.getState().offers.filter((o) => o.day === day).length
}

export interface ScoreRow {
  id: string
  context: string
  a: number
  b: number
  score: number
  down: boolean
  mutes: number
}

/** This person's scoreboard, one row per arm that has been seen in a context. */
export function strategyScoreboard(): ScoreRow[] {
  const rows: ScoreRow[] = []
  for (const [context, arms] of Object.entries(useStrategyStore.getState().arms)) {
    for (const [id, arm] of Object.entries(arms)) {
      const t = arm.a + arm.b
      rows.push({ id, context, a: arm.a, b: arm.b, score: t > 0 ? arm.a / t : 0, down: arm.down, mutes: arm.mutes })
    }
  }
  return rows.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
}
