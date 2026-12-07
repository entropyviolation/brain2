/**
 * lib/timer-bimby/run.ts — BIM chat's door to the Timer BIMBY
 *
 * `tryTimer` takes "start a timer now and let's see how long it takes me", "set a timer for 20 minutes",
 * "countdown to 6:50", "how long has the timer been going?", "pause the timer", "resume the timer", "stop the timer"
 * and "cancel the timer", in code. The reply carries the timer's id, and the chat draws a live face under it
 * (`components/Bim/timer-card.tsx`) with Pause, Stop and Cancel. The running timer also sits in the top bar's now
 * well (`components/Bim/timer-now-row.tsx`), so it stays in view while BIM is closed or minimized.
 *
 * It uses what other BIMBIES already do, through `deps`:
 * - Tracking: when the label names an Activity pen you already have ("kitchen" → "Cleaning" only if a pen says
 *   so), the pen goes on the clock with the executor's `currently <pen>`, and Stop sends `stopped <pen>`. No new
 *   pen is made. With no pen, Stop logs the span as `log: <label> <N>m`, a Text log range that ends now.
 * - Reminders (the Coach BIMBY's): a countdown makes a Reminder at its end, so Telegram texts you when it is up.
 *   Stopping or cancelling early drops it. A pause drops it too; resuming makes a new one at the new end.
 */
"use client"

import { clockLabel, formatFace, formatSpan, readTimerAsk, type TimerAsk } from "./parse"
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

const nameOf = (t: BimTimer) => (t.label === "timer" ? "The timer" : `The ${t.label} timer`)
const remindText = (t: { label: string }) => `Timer is up${t.label !== "timer" ? `: ${t.label}` : ""}`

async function stopTimer(t: BimTimer, now: Date, deps: TimerDeps, cancelled: boolean): Promise<TimerReply> {
  // A paused timer already took its pen off the clock; only a running one sends "stopped".
  const penOn = !!t.pen && !t.pausedAt
  const done = useTimerStore.getState().stop(t.id, now, { cancelled }) ?? t
  const { elapsed, left } = timerMs(done, now.getTime())
  if (done.reminderId && (cancelled || (left ?? 0) > 0)) deps.dropReminder(done.reminderId)
  const name = nameOf(done)
  if (cancelled) {
    if (penOn) await deps.send(`stopped ${done.pen}`, now)
    return { text: `${name} is cancelled. Nothing was logged.`, route: "TIMER · cancel · code", timerId: done.id }
  }
  const said = [`${name} is stopped at ${formatSpan(elapsed)}.`]
  const minutes = Math.max(1, Math.round(elapsed / 60_000))
  if (done.pen) {
    if (penOn) {
      const r = await deps.send(`stopped ${done.pen}`, now)
      if (r.status === "ok") said.push(`${done.pen} is off the Tracking clock.`)
    }
  } else if (done.label !== "timer") {
    const r = await deps.send(`log: ${done.label} ${minutes}m`, now)
    if (r.status === "ok") said.push(`Logged ${done.label}, ${minutes} min, on Tracking.`)
  }
  return { text: said.join(" "), route: "TIMER · stop · code", timerId: done.id }
}

/** Hold the clock. A countdown's Reminder is dropped (its end is no longer known) and a pen comes off the clock. */
async function pauseTimer(t: BimTimer, now: Date, deps: TimerDeps): Promise<TimerReply> {
  const name = nameOf(t)
  if (t.pausedAt) return { text: `${name} is already paused at ${formatFace(timerFace(t, now))}. Say "resume the timer" to go on.`, route: "TIMER · pause · code", timerId: t.id }
  const held = useTimerStore.getState().pause(t.id, now) ?? t
  const said = [`${name} is paused at ${formatFace(timerFace(held, now))}.`]
  if (held.reminderId) {
    deps.dropReminder(held.reminderId)
    useTimerStore.getState().patch(held.id, { reminderId: undefined })
  }
  if (held.pen && (await deps.send(`stopped ${held.pen}`, now)).status === "ok") said.push(`${held.pen} is off the Tracking clock while it waits.`)
  said.push('Say "resume the timer" to go on.')
  return { text: said.join(" "), route: "TIMER · pause · code", timerId: held.id }
}

/** Go on from a pause. A countdown gets a new Reminder at its new end, and a pen goes back on the clock. */
async function resumeTimer(t: BimTimer, now: Date, deps: TimerDeps): Promise<TimerReply> {
  const name = nameOf(t)
  if (!t.pausedAt) return { text: `${name} is not paused.`, route: "TIMER · resume · code", timerId: t.id }
  const going = useTimerStore.getState().resume(t.id, now) ?? t
  const { left } = timerMs(going, now.getTime())
  const said = [`${name} is going again from ${formatFace(timerFace(going, now))}.`]
  if (left !== undefined && left > 0) {
    const ends = new Date(now.getTime() + left)
    const reminderId = deps.remind(remindText(going), ends)
    if (reminderId) useTimerStore.getState().patch(going.id, { reminderId })
    said.push(`It now ends at ${clockLabel(ends.toISOString())}.`)
  }
  if (going.pen && (await deps.send(`currently ${going.pen}`, now)).status === "ok") said.push(`${going.pen} is back on the Tracking clock.`)
  return { text: said.join(" "), route: "TIMER · resume · code", timerId: going.id }
}

/** What the face shows: time left for a countdown (0 past the end), time gone for a stopwatch. */
function timerFace(t: BimTimer, now: Date): number {
  const { elapsed, left } = timerMs(t, now.getTime())
  return left === undefined ? elapsed : Math.max(0, left)
}

export async function runTimerAsk(ask: TimerAsk, now: Date, deps: TimerDeps): Promise<TimerReply> {
  const live = runningTimer()
  if (ask.kind === "stop" || ask.kind === "cancel" || ask.kind === "pause" || ask.kind === "resume") {
    if (!live) return { text: "No timer is running.", route: `TIMER · ${ask.kind} · code` }
    if (ask.kind === "pause") return pauseTimer(live, now, deps)
    if (ask.kind === "resume") return resumeTimer(live, now, deps)
    return stopTimer(live, now, deps, ask.kind === "cancel")
  }
  if (ask.kind === "status") {
    if (!live) return { text: "No timer is running.", route: "TIMER · status · code" }
    const { elapsed, left } = timerMs(live, now.getTime())
    const name = nameOf(live)
    const held = live.pausedAt ? ` It is paused; say "resume the timer" to go on.` : ""
    const text =
      left === undefined
        ? `${name} has been going ${formatSpan(elapsed)}.${held}`
        : left > 0
          ? `${name} has ${formatSpan(left)} left${live.pausedAt ? "" : `, until ${clockLabel(new Date(now.getTime() + left).toISOString())}`}.${held}`
          : `${name} ended ${formatSpan(-left)} ago.`
    return { text, route: "TIMER · status · code", timerId: live.id }
  }
  // "Start a countdown" with no length and no end: ask, and start nothing.
  if (ask.countdown && !ask.minutes) {
    return { text: 'How long, or until when? Say "countdown 25 min" or "countdown to 6:50".', route: "TIMER · countdown · ask · code" }
  }

  const said: string[] = []
  if (live) said.push((await stopTimer(live, now, deps, false)).text)
  const label = ask.label ?? "timer"
  const pen = ask.label ? deps.pen(ask.label) : null
  let onClock = false
  if (pen) onClock = (await deps.send(`currently ${pen}`, now)).status === "ok"
  const reminderId = ask.minutes ? deps.remind(remindText({ label }), new Date(now.getTime() + ask.minutes * 60_000)) : null
  const timer = useTimerStore.getState().start(
    {
      label,
      ...(ask.minutes ? { minutes: ask.minutes } : {}),
      ...(ask.until ? { until: ask.until } : {}),
      ...(onClock && pen ? { pen } : {}),
      ...(reminderId ? { reminderId } : {}),
    },
    now,
  )
  const what = ask.label ? ` for ${ask.label}` : ""
  said.push(
    ask.until
      ? `Countdown${what} to ${clockLabel(ask.until)} started: ${formatSpan(ask.minutes! * 60_000)} to go.`
      : ask.minutes
        ? `Countdown${what} set: ${formatSpan(ask.minutes * 60_000)}, started now. It ends at ${clockLabel(new Date(now.getTime() + ask.minutes * 60_000).toISOString())}.`
        : `Stopwatch${what} started.`,
  )
  if (onClock) said.push(`${pen} is on the Tracking clock.`)
  if (reminderId) said.push("I'll text you when it is up.")
  said.push(`Pause or stop it here or from the top bar; it stays there while BIM is closed.`)
  return { text: said.join(" "), route: `TIMER · ${ask.minutes ? "countdown" : "stopwatch"} · code`, timerId: timer.id }
}

/** The lane: null when the line is not about a timer. */
export async function tryTimer(text: string, now: Date, deps: TimerDeps): Promise<TimerReply | null> {
  const ask = readTimerAsk(text, now)
  return ask ? runTimerAsk(ask, now, deps) : null
}
