/**
 * lib/reframe-bimby/store.ts — Kept reframes
 *
 * Every reframe that was not cancelled, newest last. A chat reframe stays open
 * for its next answer for `OPEN_MS`; after that the next line is ordinary chat
 * again. Persist key `brain2-reframe-bimby`. Curated: cancel removes a row.
 */
"use client"

import { keepPersisted } from "@/lib/persist-keep"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import type { Reframe } from "./flow"

/** How long an unfinished chat reframe waits for its next answer. */
export const OPEN_MS = 20 * 60_000

interface ReframeState {
  reframes: Reframe[]
  save: (r: Reframe) => void
  remove: (id: string) => void
}

export const useReframeStore = create<ReframeState>()(
  persist(
    (set, get) => ({
      reframes: [],
      save: (r) => set({ reframes: [...get().reframes.filter((x) => x.id !== r.id), r] }),
      remove: (id) => set({ reframes: get().reframes.filter((x) => x.id !== id) }),
    }),
    {
      name: persistKey("reframe-bimby"),
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (s) => ({ reframes: s.reframes }),
    },
  ),
)

/** The chat reframe waiting on an answer, if one is still fresh. */
export function openChatReframe(reframes: Reframe[], now: Date): Reframe | undefined {
  const last = [...reframes].reverse().find((r) => r.source === "chat" && r.step !== "done")
  if (!last) return undefined
  return now.getTime() - new Date(last.updatedAt).getTime() <= OPEN_MS ? last : undefined
}

export function reframesForTask(reframes: Reframe[], taskId: string): Reframe[] {
  return reframes.filter((r) => r.taskId === taskId)
}

registerPhoneWindowStore(useReframeStore)
