/**
 * lib/timer-bimby/store.ts — The Timer BIMBY's timers
 *
 * In the vault (`brain2-timer-bimby`), so a timer started on the phone shows on the Mac. At most one runs at a
 * time; a new start ends the one running. A timer counts up (a stopwatch) unless it has `minutes`, then it counts
 * down to `startedAt + minutes`. `pen` is the Tracking Activity pen it put on the clock, if any, so Stop can take
 * it off again. Only the last 20 timers are kept.
 */
"use client"

import { keepPersisted } from "@/lib/persist-keep"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { registerPhoneWindowStore } from "@/lib/phone-window"
import { persistKey } from "@/lib/storage-keys"

export const TIMER_STORAGE_KEY = persistKey("timer-bimby")
const KEEP = 20

export interface BimTimer {
  id: string
  label: string
  startedAt: string
  /** Countdown length; none means a stopwatch. */
  minutes?: number
  stoppedAt?: string
  cancelled?: boolean
  /** The Activity pen put on the Tracking clock at start. */
  pen?: string
  /** A countdown's Reminder (`lib/reminders.ts`), which texts on Telegram at the end; dropped on an early stop. */
  reminderId?: string
}

function newId(): string {
  return `timer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function cleanTimer(raw: unknown): BimTimer | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Partial<BimTimer>
  if (typeof r.id !== "string" || typeof r.startedAt !== "string") return null
  return {
    id: r.id,
    label: String(r.label ?? "timer"),
    startedAt: r.startedAt,
    ...(typeof r.minutes === "number" && r.minutes > 0 ? { minutes: r.minutes } : {}),
    ...(typeof r.stoppedAt === "string" ? { stoppedAt: r.stoppedAt } : {}),
    ...(r.cancelled ? { cancelled: true } : {}),
    ...(typeof r.pen === "string" ? { pen: r.pen } : {}),
    ...(typeof r.reminderId === "string" ? { reminderId: r.reminderId } : {}),
  }
}

interface TimerState {
  timers: BimTimer[]
  start: (draft: { label: string; minutes?: number; pen?: string; reminderId?: string }, now?: Date) => BimTimer
  stop: (id: string, now?: Date, opts?: { cancelled?: boolean }) => BimTimer | null
}

export const useTimerStore = create<TimerState>()(
  persist(
    (set, get) => ({
      timers: [],
      start: (draft, now = new Date()) => {
        const timer: BimTimer = {
          id: newId(),
          label: draft.label,
          startedAt: now.toISOString(),
          ...(draft.minutes ? { minutes: draft.minutes } : {}),
          ...(draft.pen ? { pen: draft.pen } : {}),
          ...(draft.reminderId ? { reminderId: draft.reminderId } : {}),
        }
        set({ timers: [...get().timers, timer].slice(-KEEP) })
        return timer
      },
      stop: (id, now = new Date(), opts) => {
        let out: BimTimer | null = null
        set({
          timers: get().timers.map((t) => {
            if (t.id !== id || t.stoppedAt) return t
            out = { ...t, stoppedAt: now.toISOString(), ...(opts?.cancelled ? { cancelled: true } : {}) }
            return out
          }),
        })
        return out
      },
    }),
    {
      name: TIMER_STORAGE_KEY,
      version: 1,
      migrate: keepPersisted,
      storage: createCogsJSONStorage(),
      partialize: (s) => ({ timers: s.timers }),
      merge: (persisted, current) => {
        const rows = (persisted as { timers?: unknown } | null | undefined)?.timers
        const timers = Array.isArray(rows) ? rows.map(cleanTimer).filter((t): t is BimTimer => t !== null) : []
        return { ...current, timers }
      },
    },
  ),
)

registerPhoneWindowStore(useTimerStore)

/** The timer running now, if any. */
export function runningTimer(timers = useTimerStore.getState().timers): BimTimer | null {
  for (let i = timers.length - 1; i >= 0; i--) if (!timers[i]!.stoppedAt) return timers[i]!
  return null
}

/** Milliseconds on the timer: elapsed for a stopwatch, left for a countdown (negative once it is over). */
export function timerMs(t: BimTimer, nowMs = Date.now()): { elapsed: number; left?: number } {
  const end = t.stoppedAt ? Date.parse(t.stoppedAt) : nowMs
  const elapsed = end - Date.parse(t.startedAt)
  return t.minutes ? { elapsed, left: t.minutes * 60_000 - elapsed } : { elapsed }
}
