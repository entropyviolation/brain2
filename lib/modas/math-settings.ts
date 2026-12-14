/**
 * lib/modas/math-settings.ts — Per-person math settings: half-lives by kind, K, observation trust
 *
 * M0 of `docs/MODELS_AND_SENSORS_PLAN.md`. The defaults stay in code (`FADE_HALF_LIFE_DAYS`, K = 1,
 * `OBSERVATION_TRUST` = 1); this store holds only a person's overrides, under `brain2-self-image-math`, which
 * `persistKey` scopes to the signed-in user's vault. A setting never blocks, it only shifts. The math sheet's
 * "Make this my default" key writes here; its sliders do not.
 */
"use client"

import { useMemo } from "react"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import type { ClaimKind } from "@/lib/modas/claim-type"
import type { ClaimMathSettings } from "@/lib/modas/claim"

interface MathSettingsState {
  halfLives: Partial<Record<ClaimKind, number>>
  /** `null` means the default (1). */
  evidenceHalfMass: number | null
  /** `null` means the default (`OBSERVATION_TRUST`). */
  observationTrust: number | null
  /** Days > 0 sets an override; `null` resets the kind to its default. */
  setHalfLife: (kind: ClaimKind, days: number | null) => void
  setEvidenceHalfMass: (k: number | null) => void
  setObservationTrust: (t: number | null) => void
  resetAll: () => void
}

const positive = (n: number | null): number | null => (n != null && Number.isFinite(n) && n > 0 ? n : null)

export const useMathSettingsStore = create<MathSettingsState>()(
  persist(
    (set) => ({
      halfLives: {},
      evidenceHalfMass: null,
      observationTrust: null,
      setHalfLife: (kind, days) =>
        set((s) => {
          const next = { ...s.halfLives }
          const v = positive(days)
          if (v == null) delete next[kind]
          else next[kind] = v
          return { halfLives: next }
        }),
      setEvidenceHalfMass: (k) => set({ evidenceHalfMass: positive(k) }),
      setObservationTrust: (t) => set({ observationTrust: t != null && Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : null }),
      resetAll: () => set({ halfLives: {}, evidenceHalfMass: null, observationTrust: null }),
    }),
    { name: persistKey("self-image-math"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

/** The settings as `claimStrength` and `selfImageBoard` take them. Stable while the store is unchanged. */
export function useClaimMathSettings(): ClaimMathSettings {
  const halfLives = useMathSettingsStore((s) => s.halfLives)
  const evidenceHalfMass = useMathSettingsStore((s) => s.evidenceHalfMass)
  const observationTrust = useMathSettingsStore((s) => s.observationTrust)
  return useMemo(
    () => ({ halfLives, evidenceHalfMass: evidenceHalfMass ?? undefined, observationTrust: observationTrust ?? undefined }),
    [halfLives, evidenceHalfMass, observationTrust],
  )
}
