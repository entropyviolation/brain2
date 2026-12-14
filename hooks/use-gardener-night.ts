/**
 * hooks/use-gardener-night.ts — Run the Gardener's nightly pass when it is due
 *
 * Mounted once from `app/page.tsx`. Does nothing while the Gardener is off. When on, it tries on open, every
 * half hour, and when the window comes back; `runGardenerNight` runs at most once per local day, after
 * `NIGHT_HOUR`. See `lib/gardener/README.md`.
 */
"use client"

import { useEffect } from "react"
import { runGardenerNight } from "@/lib/gardener/store"

const EVERY_MS = 30 * 60_000

export function useGardenerNight(): void {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "hidden") runGardenerNight()
    }
    const first = window.setTimeout(tick, 90_000)
    const every = window.setInterval(tick, EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
}
