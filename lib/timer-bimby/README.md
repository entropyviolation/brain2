# `lib/timer-bimby/` — Timer BIMBY

_Last mapped: 2026-11-30_

Starts, shows and stops a timer from BIM chat. Lane `timer`, right after `follow-through` and before `flight-file`, so no shape lane reads the line first. Code only, works with LLM off.

Before, "Start and timer now and let's see how long it takes me" was logged whole as a line, and no timer ran.

## What it takes

Only lines that say "timer", "stopwatch" or "time me / time this" come here. "starting dishes" stays the grammar lane's activity start.

- **Start a stopwatch:** "start a timer now", "time me", "Start and timer now and let's see how long it takes me" (the slip "and timer" is read as "a timer").
- **Start a countdown:** "set a timer for 20 minutes", "20 min timer", "timer for half an hour".
- **Label:** taken from the line when it names one: "start with the kitchen …" → `kitchen`, "timer for dishes", "how long it takes me to fold laundry". With none it is `timer`.
- **Ask:** "how long has the timer been going?", "how much time is left on the timer?", "timer?".
- **Stop:** "stop the timer", "done, stop timer", or the card's **Stop** key.
- **Cancel:** "cancel the timer", or the card's **Cancel** key. Nothing is logged.

One timer runs at a time. A new start stops the one running first, and that stop is said in the same reply.

## Other BIMBIES it uses

- **Tracking.** When the label names an Activity pen you already have (the same matching the grammar lane uses, `matchActivityPen` in `lib/ingest/bim-chat.ts`), the pen goes on the clock with the executor's `currently <pen>`, and Stop sends `stopped <pen>`. No new pen is made from a label. With no pen, Stop logs the span as `log: <label> <N>m`, a Text log range ending now. A bare `timer` logs nothing.
- **Reminders** (the Coach BIMBY's, `lib/reminders.ts`). A countdown adds a one-time Reminder at its end, so Telegram texts "Timer is up". Stopping or cancelling before the end deletes it.

## The face

A reply carries `timerId` (`BimLine.timerId`). The console and the phone draw `components/Bim/timer-card.tsx` under it: the label, a face that ticks every second (up for a stopwatch, down for a countdown, red `+m:ss` past zero), and Stop / Cancel while it runs. The keys send "stop the timer" / "cancel the timer" as your own line, so a stop is an ordinary turn with its own reply and log.

## Files

| File | Role |
|------|------|
| `parse.ts` (+ `.test.ts`) | Pure. `readTimerAsk` (start, stop, cancel, status), `readMinutes`, `readLabel`, `formatSpan` ("32 min"), `formatFace` ("1:02:07"). |
| `store.ts` | Vault store `brain2-timer-bimby`: the last 20 timers, `runningTimer`, `timerMs`. |
| `run.ts` (+ `.test.ts`) | `tryTimer`, the lane body. Tracking and Reminders come in as `deps`, bound in `bim-chat-lane-bodies.ts`. |

Checked in the running app (port 3001, pane hidden, read by text): "start a timer now" drew the card, the face went 0:09 → 0:11, Stop replied "The timer is stopped at 12 sec." Not checked: a countdown's Telegram text, and a label that matches a real pen.

**Planned:** the running timer in the header beside the pen clock, and a sound when a countdown ends.
