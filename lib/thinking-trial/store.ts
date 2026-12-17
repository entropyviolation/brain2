/**
 * lib/thinking-trial/store.ts — The open ways-of-thinking trial
 *
 * One trial on this device (`brain2-thinking-trial`). Starting writes the
 * fourteen assignments. Starting again while those days are still running
 * returns the same trial, so a reopened review cannot redraw a day.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import { persistKey } from "@/lib/storage-keys"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { buildTrial, type ThinkingTrial } from "./assign"

interface ThinkingTrialState {
  trial: ThinkingTrial | null
  /** Begin a fortnight. While one is still running, the stored trial is returned. */
  start: (armA: string, armB: string, now?: Date, seed?: number) => ThinkingTrial | null
}

export const useThinkingTrialStore = create<ThinkingTrialState>()(
  persist(
    (set, get) => ({
      trial: null,
      start: (armA, armB, now = new Date(), seed = Math.floor(Math.random() * 0x7fffffff) || 1) => {
        const current = get().trial
        const today = formatLocalDateKey(now)
        const last = current?.days[current.days.length - 1]
        if (current && last && today <= last) return current
        const next = buildTrial(armA, armB, now, seed)
        if (!next) return null
        set({ trial: next })
        return next
      },
    }),
    {
      name: persistKey("thinking-trial"),
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (state) => ({ trial: state.trial }),
    },
  ),
)

registerPhoneWindowStore(useThinkingTrialStore)

/** The review's one door: pick two strategies and keep the fortnight. */
export function startThinkingTrial(armA: string, armB: string, now?: Date, seed?: number): ThinkingTrial | null {
  return useThinkingTrialStore.getState().start(armA, armB, now, seed)
}
