/**
 * lib/timer-bimby/run.ts — BIM chat's door to the Timer BIMBY
 *
 * `tryTimer` takes "start a timer now and let's see how long it takes me", "set a timer for 20 minutes",
 * "how long has the timer been going?", "stop the timer" and "cancel the timer", in code. The reply carries the
 * timer's id, and the chat draws a live face under it (`components/Bim/timer-card.tsx`) with a Stop key.
 *
 * It uses what other BIMBIES already do, through `deps`:
 * - Tracking: when the label names an Activity pen you already have ("kitchen" → "Cleaning" only if a pen says
 *   so), the pen goes on the clock with the executor's `currently <pen>`, and Stop sends `stopped <pen>`. No new
 *   pen is made. With no pen, Stop logs the span as `log: <label> <N>m`, a Text log range that ends now.
 * - Reminders (the Coach BIMBY's): a countdown makes a Reminder at its end, so Telegram texts you when it is up.
 *   Stopping or cancelling early drops it.
 */
"use client"

import { formatSpan, readTimerAsk, type TimerAsk } from "./parse"
import { runningTimer, timerMs, useTimerStore, type BimTimer } from "./store"

export interface TimerDeps {
  /** Send a line through BIM's executor; `ok` when it was filed. */
  send: (text: string, now: Date) => Promise<{ status: string }>
  /** An Activity pen the label names, only when one already exists. */
  pen: (label: string) => string | null
  remind: (what: string, when: Date) => string | null
  dropReminder: (id: string) => void
}

export interface TimerReply {
  text: string
  route: string
  timerId?: string
}

async function stopTimer(t: BimTimer, now: Date, deps: TimerDeps, cancelled: boolean): Promise<TimerReply> {
  const done = useTimerStore.getState().stop(t.id, now, { cancelled }) ?? t
  const { elapsed, left } = timerMs(done, now.getTime())
  if (done.reminderId && (cancelled || (left ?? 0) > 0)) deps.dropReminder(done.reminderId)
  const name = done.label === "timer" ? "The timer" : `The ${done.label} timer`
  if (cancelled) {
    if (done.pen) await deps.send(`stopped ${done.pen}`, now)
    return { text: `${name} is cancelled. Nothing was logged.`, route: "TIMER · cancel · code", timerId: done.id }
  }
  const said = [`${name} is stopped at ${formatSpan(elapsed)}.`]
  const minutes = Math.max(1, Math.round(elapsed / 60_000))
  if (done.pen) {
    const r = await deps.send(`stopped ${done.pen}`, now)
    if (r.status === "ok") said.push(`${done.pen} is off the Tracking clock.`)
  } else if (done.label !== "timer") {
    const r = await deps.send(`log: ${done.label} ${minutes}m`, now)
    if (r.status === "ok") said.push(`Logged ${done.label}, ${minutes} min, on Tracking.`)
  }
  return { text: said.join(" "), route: "TIMER · stop · code", timerId: done.id }
}

export async function runTimerAsk(ask: TimerAsk, now: Date, deps: TimerDeps): Promise<TimerReply> {
  const live = runningTimer()
  if (ask.kind === "stop" || ask.kind === "cancel") {
    if (!live) return { text: "No timer is running.", route: `TIMER · ${ask.kind} · code` }
    return stopTimer(live, now, deps, ask.kind === "cancel")
  }
  if (ask.kind === "status") {
    if (!live) return { text: "No timer is running.", route: "TIMER · status · code" }
    const { elapsed, left } = timerMs(live, now.getTime())
    const name = live.label === "timer" ? "The timer" : `The ${live.label} timer`
    const text =
      left === undefined
        ? `${name} has been going ${formatSpan(elapsed)}.`
        : left > 0
          ? `${name} has ${formatSpan(left)} left.`
          : `${name} ended ${formatSpan(-left)} ago.`
    return { text, route: "TIMER · status · code", timerId: live.id }
  }

  const said: string[] = []
  if (live) said.push((await stopTimer(live, now, deps, false)).text)
  const label = ask.label ?? "timer"
  const pen = ask.label ? deps.pen(ask.label) : null
  let onClock = false
  if (pen) onClock = (await deps.send(`currently ${pen}`, now)).status === "ok"
  const reminderId = ask.minutes ? deps.remind(`Timer is up${ask.label ? `: ${ask.label}` : ""}`, new Date(now.getTime() + ask.minutes * 60_000)) : null
  const timer = useTimerStore.getState().start(
    { label, ...(ask.minutes ? { minutes: ask.minutes } : {}), ...(onClock && pen ? { pen } : {}), ...(reminderId ? { reminderId } : {}) },
    now,
  )
  const what = ask.label ? ` for ${ask.label}` : ""
  said.push(ask.minutes ? `Timer${what} set: ${formatSpan(ask.minutes * 60_000)}, started now.` : `Timer${what} started. Say "stop the timer" when you are done.`)
  if (onClock) said.push(`${pen} is on the Tracking clock.`)
  if (reminderId) said.push("I'll text you when it is up.")
  return { text: said.join(" "), route: `TIMER · ${ask.minutes ? "countdown" : "stopwatch"} · code`, timerId: timer.id }
}

/** The lane: null when the line is not about a timer. */
export async function tryTimer(text: string, now: Date, deps: TimerDeps): Promise<TimerReply | null> {
  const ask = readTimerAsk(text)
  return ask ? runTimerAsk(ask, now, deps) : null
}
