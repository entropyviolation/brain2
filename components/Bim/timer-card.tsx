/**
 * components/Bim/timer-card.tsx — The Timer BIMBY's live face, under BIM's reply
 *
 * A reply with `timerId` draws this: the label, a face that ticks every second (up for a stopwatch, down for a
 * countdown, "UP" once a countdown passes zero), and Stop / Cancel keys while it runs. The keys send "stop the
 * timer" / "cancel the timer" as your own line, so the stop is a normal turn: the span is logged and BIM says how
 * long it took. A timer the store no longer keeps (only the last 20 are) draws nothing.
 */
"use client"

import { useEffect, useState } from "react"
import { formatFace, formatSpan } from "@/lib/timer-bimby/parse"
import { timerMs, useTimerStore } from "@/lib/timer-bimby/store"
import "./report-card.css"
import "./timer-card.css"

export function TimerCard({ timerId, onSend }: { timerId: string; onSend: (text: string) => void }) {
  const timer = useTimerStore((s) => s.timers.find((t) => t.id === timerId))
  const running = !!timer && !timer.stoppedAt
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [running])
  if (!timer) return null
  const { elapsed, left } = timerMs(timer, nowMs)
  const over = left !== undefined && left <= 0
  const face = left === undefined ? formatFace(elapsed) : over ? `+${formatFace(-left)}` : formatFace(left)
  const state = timer.cancelled
    ? "CANCELLED"
    : timer.stoppedAt
      ? `STOPPED · ${formatSpan(elapsed)}`
      : over
        ? "TIME IS UP"
        : left !== undefined
          ? `COUNTDOWN · ${formatSpan(timer.minutes! * 60_000)}`
          : "RUNNING"
  return (
    <div className="rc tc" data-state={timer.stoppedAt ? "stopped" : over ? "over" : "running"}>
      <div className="tc-head">
        <b>{timer.label === "timer" ? "TIMER" : timer.label.toUpperCase()}</b>
        <span className="rc-status">{state}</span>
      </div>
      <div className="tc-face" role="timer" aria-live="off" aria-label={`${timer.label} ${face}`}>
        {face}
      </div>
      {timer.pen ? <div className="tc-note">On the Tracking clock as {timer.pen}</div> : null}
      {running ? (
        <div className="rc-actions">
          <button type="button" data-no95 className="rc-accept" onClick={() => onSend("stop the timer")}>
            Stop
          </button>
          <button type="button" data-no95 onClick={() => onSend("cancel the timer")}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  )
}
