/**
 * lib/stream/sources-store.ts — Which optional Stream sources this person turned on
 *
 * `docs/BRAIN_MODEL_PLAN.md` §22: every new source is per person and off until turned on. The key is profile
 * scoped (`persistKey`), so each person and the demo profile keep their own switches. Sources the Stream has
 * always read (chat, ingest, blocks, ledger, items) are not here.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"

interface StreamSourcesState {
  /** Calendar events (`useEventStore`) as Stream rows, and the calendar claim reader. */
  calendar: boolean
  setCalendar: (on: boolean) => void
}

export const useStreamSourcesStore = create<StreamSourcesState>()(
  persist(
    (set) => ({
      calendar: false,
      setCalendar: (on) => set({ calendar: on }),
    }),
    { name: persistKey("stream-sources"), storage: createCogsJSONStorage(), version: 1 },
  ),
)
