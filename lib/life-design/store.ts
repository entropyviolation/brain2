/**
 * lib/life-design/store.ts — Saved Life Design records
 *
 * `goodTime`: Good Time Journal entries (BIM `gt:`, the Night rite).
 * `dashboards`: Health / Work / Play / Love gauges, one per week or longer
 * ritual period. Both are curated (a person may delete a row), so the vault
 * guard does not treat a drop as data loss.
 *
 * Storage: `brain2-life-design` (legacy `cogs-` alias).
 */
"use client"

import { keepPersisted } from "@/lib/persist-keep"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import type { GoodTimeEntry } from "./good-time"
import { clampGauge, type LifeDashboard } from "./dashboard"

interface LifeDesignState {
  goodTime: GoodTimeEntry[]
  dashboards: LifeDashboard[]
  addGoodTime: (entry: Omit<GoodTimeEntry, "id"> & { id?: string }) => GoodTimeEntry
  updateGoodTime: (id: string, patch: Partial<Omit<GoodTimeEntry, "id">>) => void
  removeGoodTime: (id: string) => void
  /** Upsert by id. Gauges are clamped to quarter steps 0..4. */
  saveDashboard: (dashboard: LifeDashboard) => void
}

function newId(): string {
  return `gt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export const useLifeDesignStore = create<LifeDesignState>()(
  persist(
    (set, get) => ({
      goodTime: [],
      dashboards: [],
      addGoodTime: (entry) => {
        const row: GoodTimeEntry = { ...entry, id: entry.id ?? newId() }
        set({ goodTime: [...get().goodTime.filter((e) => e.id !== row.id), row] })
        return row
      },
      updateGoodTime: (id, patch) => {
        set({ goodTime: get().goodTime.map((e) => (e.id === id ? { ...e, ...patch, id } : e)) })
      },
      removeGoodTime: (id) => {
        set({ goodTime: get().goodTime.filter((e) => e.id !== id) })
      },
      saveDashboard: (dashboard) => {
        const gauges = Object.fromEntries(
          Object.entries(dashboard.gauges).map(([k, v]) => [k, clampGauge(v as number)]),
        )
        const row = { ...dashboard, gauges }
        set({ dashboards: [...get().dashboards.filter((d) => d.id !== row.id), row] })
      },
    }),
    {
      name: persistKey("life-design"),
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (state) => ({ goodTime: state.goodTime, dashboards: state.dashboards }),
    },
  ),
)

registerPhoneWindowStore(useLifeDesignStore)
