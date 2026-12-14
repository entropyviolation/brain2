/**
 * lib/modas/activation/settings.ts — Activation settings: the switch, thresholds, caps (pure defaults + a store)
 *
 * M5 of `docs/MODELS_AND_SENSORS_PLAN.md`. The switch is `off` by default. `shadow` runs activation on every row
 * and writes only the trace; readers run on the old path. `on` waits for the shadow report's exit criteria. Every
 * number is a setting with the plan's default, overridable per person and per moda. A setting never blocks.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import type { ActivationSettings, ActivationMode } from "./types"

export const ACTIVATION_DEFAULTS: ActivationSettings = {
  mode: "off",
  notice: 0.5,
  escalate: 0.8,
  topK: 5,
  baseRateCap: 0.5,
  reentryDepth: 2,
  modelReadsPerDay: 20,
  modelReadsPerSourcePerDay: 10,
  byModa: {},
}

interface ActivationSettingsState {
  /** Only the person's overrides; unset reads as the default. */
  overrides: Partial<Omit<ActivationSettings, "byModa">>
  byModa: ActivationSettings["byModa"]
  setMode: (mode: ActivationMode) => void
  set: <K extends keyof Omit<ActivationSettings, "byModa" | "mode">>(key: K, value: ActivationSettings[K] | null) => void
  setModaThreshold: (modaId: string, which: "notice" | "escalate", value: number | null) => void
}

const unit = (n: number): number => Math.max(0, Math.min(1, n))

export const useActivationSettingsStore = create<ActivationSettingsState>()(
  persist(
    (set) => ({
      overrides: {},
      byModa: {},
      setMode: (mode) => set((s) => ({ overrides: { ...s.overrides, mode } })),
      set: (key, value) =>
        set((s) => {
          const next = { ...s.overrides }
          if (value == null || !Number.isFinite(value as number)) delete next[key]
          else next[key] = value as never
          return { overrides: next }
        }),
      setModaThreshold: (modaId, which, value) =>
        set((s) => {
          const was = { ...(s.byModa[modaId] ?? {}) }
          if (value == null || !Number.isFinite(value)) delete was[which]
          else was[which] = unit(value)
          const byModa = { ...s.byModa }
          if (Object.keys(was).length) byModa[modaId] = was
          else delete byModa[modaId]
          return { byModa }
        }),
    }),
    {
      name: persistKey("modas-activation-settings"),
      storage: createCogsJSONStorage(),
      version: 1,
      migrate: keepPersisted<ActivationSettingsState>,
    },
  ),
)

/** Defaults with a person's overrides on top. */
export function resolveActivationSettings(
  overrides: Partial<Omit<ActivationSettings, "byModa">> = {},
  byModa: ActivationSettings["byModa"] = {},
): ActivationSettings {
  return { ...ACTIVATION_DEFAULTS, ...overrides, byModa }
}

export function currentActivationSettings(): ActivationSettings {
  const s = useActivationSettingsStore.getState()
  return resolveActivationSettings(s.overrides, s.byModa)
}

/** A moda's two thresholds, its own override first. */
export function thresholdsOf(settings: ActivationSettings, modaId: string): { notice: number; escalate: number } {
  const own = settings.byModa[modaId] ?? {}
  return { notice: own.notice ?? settings.notice, escalate: own.escalate ?? settings.escalate }
}
