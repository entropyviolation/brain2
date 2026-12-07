/**
 * components/Bim/timer-now-row.tsx — The Timer BIMBY's running timer in the top bar's now well
 *
 * Mounted by `components/header-now-box.tsx`, beside the pen clock, so a timer stays in view while BIM Chat is
 * closed or minimized. It draws nothing unless a timer runs. The face ticks like the chat card (`timerView`), and
 * the house Pause / Play and Stop keys send "pause the timer", "resume the timer" and "stop the timer" through BIM
 * Chat, so a press is the same turn as in chat: logged, answered, and fast (it skips the slow queue). The name opens
 * BIM Chat. When a running countdown crosses zero it chimes once (`lib/timer-bimby/chime.ts`).
 */
"use client"

import { useEffect, useRef, useState } from "react"
import { DvdTransportKey } from "@/components/dvd-transport-keys"
import { BIM_CHAT_ADD_EVENT } from "@/lib/doc-selection/doc-selection-bus"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { timerChime } from "@/lib/timer-bimby/chime"
import { timerTitle, timerView } from "@/lib/timer-bimby/face"
import { runningTimer, useTimerStore } from "@/lib/timer-bimby/store"

const say = (text: string) => void useBimChatStore.getState().send(text)

export function TimerNowRow() {
  const timer = useTimerStore((s) => runningTimer(s.timers))
  const ticking = !!timer && !timer.pausedAt
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    setNowMs(Date.now())
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [ticking])

  // Chime once, only when this row sees the countdown cross zero (not on a reload after it ended).
  const lastLeft = useRef<{ id: string; left?: number } | null>(null)
  const view = timer ? timerView(timer, ticking ? nowMs : Date.now()) : null
  useEffect(() => {
    if (!timer || !view) return
    const prev = lastLeft.current
    if (prev?.id === timer.id && prev.left !== undefined && prev.left > 0 && view.left !== undefined && view.left <= 0) timerChime()
    lastLeft.current = { id: timer.id, ...(view.left !== undefined ? { left: view.left } : {}) }
  }, [timer, view])

  if (!timer || !view) return null
  const name = timer.label === "timer" ? timerTitle(timer).toLowerCase() : timer.label
  return (
    <fieldset className="b2-shell-group b2-shell-now b2-now b2-now-timer" data-testid="header-timer-box" data-ui-name="Timer" data-phase={view.phase} aria-label="timer">
      <legend>timer</legend>
      <div className="b2-shell-now-body">
        <div className="b2-shell-now-row">
          <button type="button" className="b2-shell-now-name" data-no95 title={`${name}: ${view.state.toLowerCase()}. Open BIM Chat`} onClick={() => window.dispatchEvent(new Event(BIM_CHAT_ADD_EVENT))}>
            {name}
          </button>
          <span className="b2-shell-now-elapsed" role="timer" aria-live="off" aria-label={`${name} ${view.face}`}>
            {view.face}
          </span>
          <DvdTransportKey
            mark={timer.pausedAt ? "play" : "pause"}
            label={timer.pausedAt ? `Resume ${name}` : `Pause ${name}`}
            className="b2-shell-now-icon"
            onClick={() => say(timer.pausedAt ? "resume the timer" : "pause the timer")}
          />
          <DvdTransportKey mark="stop" label={`Stop ${name} and log it`} className="b2-shell-now-icon" onClick={() => say("stop the timer")} />
        </div>
      </div>
    </fieldset>
  )
}

export default TimerNowRow
