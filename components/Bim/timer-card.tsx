/**
 * components/Bim/timer-card.tsx — The Timer BIMBY's live face, under BIM's reply
 *
 * A reply with `timerId` draws this: the label, a face that ticks every second (up for a stopwatch, down for a
 * countdown, "+m:ss" once a countdown passes zero, still while paused), and the house Pause / Play and Stop keys
 * plus Cancel while it runs. The keys send "pause the timer", "resume the timer", "stop the timer" and "cancel the
 * timer" as your own line, so each is a normal turn: the span is logged and BIM says how long it took. Those lines
 * skip the slow turn queue (`lib/ingest/bim-fast-command.ts`). A timer the store no longer keeps (only the last 20
 * are) draws nothing. The same timer sits in the top bar while it runs (`timer-now-row.tsx`), and once this card
 * scrolls out of the log it is pinned to the log's top until stopped (`timer-pin.tsx`).
 */
"use client"

import { useEffect, useRef, useState } from "react"
import { DvdTransportKey } from "@/components/dvd-transport-keys"
import { timerTitle, timerView } from "@/lib/timer-bimby/face"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { formatUsualDuration, usualDurationMinutes } from "@/lib/estimated-values"
import { useTaskStore } from "@/lib/task-store"
import "./report-card.css"
import "./timer-card.css"
import { useTimerCardSeen } from "./timer-pin"

export function TimerCard({ timerId, onSend }: { timerId: string; onSend: (text: string) => void }) {
  const timer = useTimerStore((s) => s.timers.find((t) => t.id === timerId))
  const ticking = !!timer && !timer.stoppedAt && !timer.pausedAt
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [sampleOpen, setSampleOpen] = useState(false)
  const tasks = useTaskStore((s) => s.tasks)
  useEffect(() => {
    if (!ticking) return
    setNowMs(Date.now())
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [ticking])
  // Out of view while it runs, the timer is pinned to the top of the log (`timer-pin.tsx`).
  const box = useRef<HTMLDivElement>(null)
  useTimerCardSeen(box, timerId)
  if (!timer) return null
  const view = timerView(timer, ticking ? nowMs : Date.now())
  const usual = usualDurationMinutes(tasks, { id: timer.id, title: timer.label || timer.pen || "timer" })
  const live = !timer.stoppedAt
  return (
    <div className="rc tc" data-state={view.phase} data-timer-card={timer.id} ref={box}>
      <div className="tc-head">
        <b>{timerTitle(timer)}</b>
        <span className="rc-status">{view.state}</span>
      </div>
      <div className="tc-face" role="timer" aria-live="off" aria-label={`${timer.label} ${view.face}`}>
        {view.face}
      </div>
      {usual ? (
        <div className="tc-note">
          <button type="button" className="todo-cap" onClick={() => setSampleOpen((value) => !value)}>
            {formatUsualDuration(usual)}
          </button>
          {sampleOpen ? (
            <ul>
              {usual.sample.map((row, index) => (
                <li key={`${row.id}-${index}`}>
                  {row.title} · {row.minutes} min
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {timer.pen ? <div className="tc-note">On the Tracking clock as {timer.pen}{timer.pausedAt ? " (off while paused)" : ""}</div> : null}
      {live ? (
        <div className="rc-actions tc-keys">
          <DvdTransportKey
            mark={timer.pausedAt ? "play" : "pause"}
            label={timer.pausedAt ? "Resume the timer" : "Pause the timer"}
            className="tc-key"
            onClick={() => onSend(timer.pausedAt ? "resume the timer" : "pause the timer")}
          />
          <DvdTransportKey mark="stop" label="Stop the timer and log it" className="tc-key" onClick={() => onSend("stop the timer")} />
          <button type="button" data-no95 onClick={() => onSend("cancel the timer")}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  )
}
