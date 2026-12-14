/**
 * lib/charge/store.ts — The Charge reader's switch (law 10)
 *
 * Off until turned on. Off, nothing is counted: the sheet shows no rows, `chargeOf` answers 0, and no charged
 * claim is written. Profile scoped, so each person and the demo profile keep their own switch.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"

interface ChargeReaderState {
  on: boolean
  setOn: (on: boolean) => void
}

export const useChargeStore = create<ChargeReaderState>()(
  persist(
    (set) => ({
      on: false,
      setOn: (on) => set({ on }),
    }),
    { name: persistKey("charge-reader"), storage: createCogsJSONStorage(), version: 1, partialize: (s) => ({ on: s.on }) },
  ),
)
