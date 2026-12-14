/**
 * hooks/use-running-self-night.ts — Compile the Running self once a night (S6)
 *
 * Mounted once from `app/page.tsx`, beside the Gardener's nightly loop. Tries on open, every half hour, and when the
 * window comes back; `runRunningSelfNight` runs only after `NIGHT_HOUR` when last night is not compiled yet, in one
 * window. While sleep is on (`lib/sleep/`) this stands down: the Dream stage runs it. Phrasing waits on BIM's LLM mode; with it off, sheets and the story are written by code. See
 * `lib/running-self/README.md`.
 */
"use client"

import { useEffect } from "react"
import { runRunningSelfNight } from "@/lib/running-self/run"
import { sleepOwnsTheNight } from "@/lib/sleep/store"

const EVERY_MS = 30 * 60_000

export function useRunningSelfNight(): void {
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "hidden" && !sleepOwnsTheNight()) void runRunningSelfNight()
    }
    const first = window.setTimeout(tick, 120_000)
    const every = window.setInterval(tick, EVERY_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(every)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
}
