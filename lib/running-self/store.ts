/**
 * lib/running-self/store.ts — The Running self's sheets and narrations on this device
 *
 * Machine records (law 11): kept apart from the item vault, so they are never Stream rows and never a claim's
 * evidence. Everything here is recompiled from claims and the Stream each night, so nothing is lost if it is
 * cleared. On by default: it only writes its own records. Phrasing uses a model only when BIM's LLM mode is on.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import type { Narration, SelfSheet } from "./types"

/** Nights of narration kept. Weeks and months are told from these. */
export const NARRATION_KEEP_DAYS = 45

export interface RunningSelfNight {
  night: string
  at: string
  sheets: number
  changed: string[]
  calls: number
  narrated: boolean
}

interface RunningSelfState {
  enabled: boolean
  /** By sheet Me (`material`, `social:Ada Lovelace`, …). */
  sheets: Record<string, SelfSheet>
  /** By day. */
  narrations: Record<string, Narration>
  /** The last night compiled, and what it did. */
  lastNight: RunningSelfNight | null
  setEnabled: (on: boolean) => void
  putSheets: (sheets: Record<string, SelfSheet>) => void
  putNarration: (n: Narration) => void
  setLastNight: (n: RunningSelfNight) => void
}

export function keepRecent(narrations: Record<string, Narration>, keep = NARRATION_KEEP_DAYS): Record<string, Narration> {
  const days = Object.keys(narrations).sort().slice(-keep)
  return Object.fromEntries(days.map((d) => [d, narrations[d]!]))
}

export const useRunningSelfStore = create<RunningSelfState>()(
  persist(
    (set) => ({
      enabled: true,
      sheets: {},
      narrations: {},
      lastNight: null,
      setEnabled: (on) => set({ enabled: on }),
      putSheets: (sheets) => set({ sheets }),
      putNarration: (n) => set((s) => ({ narrations: keepRecent({ ...s.narrations, [n.day]: n }) })),
      setLastNight: (lastNight) => set({ lastNight }),
    }),
    { name: persistKey("running-self"), storage: createCogsJSONStorage(), version: 1 },
  ),
)
