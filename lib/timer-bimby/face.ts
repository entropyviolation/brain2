/**
 * lib/timer-bimby/face.ts — What a timer's face says, for the chat card and the top bar
 *
 * Pure. Up for a stopwatch, down for a countdown, `+m:ss` past zero, and still while paused.
 */
import { clockLabel, formatFace, formatSpan } from "./parse"
import { timerMs, type BimTimer } from "./store"

export interface TimerView {
  face: string
  /** "RUNNING", "PAUSED", "COUNTDOWN · 25 min", "TO 6:50 PM", "TIME IS UP", "STOPPED · 7 sec", "CANCELLED". */
  state: string
  phase: "running" | "paused" | "over" | "stopped"
  /** A countdown that is still to run. */
  left?: number
}

export function timerView(t: BimTimer, nowMs = Date.now()): TimerView {
  const { elapsed, left } = timerMs(t, nowMs)
  const over = left !== undefined && left <= 0
  const face = left === undefined ? formatFace(elapsed) : over ? `+${formatFace(-left)}` : formatFace(left)
  if (t.cancelled) return { face, state: "CANCELLED", phase: "stopped" }
  if (t.stoppedAt) return { face, state: `STOPPED · ${formatSpan(elapsed)}`, phase: "stopped" }
  if (t.pausedAt) return { face, state: "PAUSED", phase: "paused", ...(left !== undefined ? { left } : {}) }
  if (over) return { face, state: "TIME IS UP", phase: "over", left: left! }
  if (left !== undefined) {
    // While it runs the end is now + what is left, so a pause that moved it shows the new end.
    const ends = clockLabel(new Date(nowMs + left).toISOString())
    return { face, state: t.until ? `TO ${ends}` : `COUNTDOWN · ENDS ${ends}`, phase: "running", left }
  }
  return { face, state: "STOPWATCH", phase: "running" }
}

/** "TIMER", "KITCHEN": the label on the face. */
export const timerTitle = (t: BimTimer) => (t.label === "timer" ? (t.minutes ? "COUNTDOWN" : "STOPWATCH") : t.label.toUpperCase())
