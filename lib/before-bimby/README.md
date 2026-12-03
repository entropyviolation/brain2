# Before BIMBY

_Last mapped: 2026-12-01_

A deadline is often an event, not a clock: "before Carl gets home". Before this BIMBY, BIM chat lost those lines. "What I absolutely need to do before Carl gets back: clean the house amap, shower and get ready (45 minutes)." went to Inbox as one item, without the event. "what do i have to do before carl gets home" had no "?", so when the router timed out it was logged. The time question was answered only by the model, and never with the list. Code only, no model: it answers at once with LLM on or off.

## What it reads

| You say | BIM does |
|---------|----------|
| "what I absolutely need to do before Carl gets back: clean the house amap, shower and get ready (45 minutes)" | Each thing goes on To Do today, marked Required for the day, with the note `Before Carl gets home.`. It is due by the event's clock when one was said today, and carries the minutes said. "amap" / "asap" raise priority. A thing that is already an open task updates that task instead of making a twin. One undo step |
| "before carl gets home I need to change the sheets and put clothes away", "need to clean the house before carl gets home" | Same |
| "need to shower asap probs before carl wakes up" | "Shower" on To Do today, required and urgent. A shrug after the thing ("probs", "i guess", "rn") is not part of its name. With no clock, BIM asks in the event's own words: "When does Carl wake up? Say "Carl wakes up likely before 10am" …" |
| "Carl gets home at 2pm", "carl could wake up any time but likely before 11am" (a time for an event with open tasks today) | Those tasks become due by then. "Could … any time" also makes them urgent, and the reply says to do them first. Read in code, so the answer to BIM's own question no longer falls to the model as a logged fact |
| "what do i have to do before carl gets home" (with or without "?") | The time left, when a clock was said today, then every thing said today: required ones numbered, "best case" ones under **If time**, finished ones under **Done**, and the minutes you gave against the minutes left |
| "how many minutes until carl gets back?", "… and what do i have to do in the minutes" | Same answer. With no clock said, the line goes on to the router, and the list is added under the model's answer (or under the failed-lookup line) |

The event is an `Anchor`: subject plus what it does, folded so "gets back", "comes home" and "gets home" are one key (`carl:home`). Kinds are `home`, `up` (wakes up), `leaves` and `over`. A bare wake-up hour is the morning ("wakes up around 9" is 9 AM); a bare home hour before 7 is the afternoon. `readAnchorTime` reads the time with words in between ("could", "usually", "any time but likely") and says whether it is a latest time ("before", "by") and whether it could come any time. `anchorFromNote` reads the event back from a task's note, so a time is matched to any event with open tasks. The list is read from two places, so a thing filed somewhere else is still found. First, tasks whose notes carry the event's note, or whose title says "before Carl". Second, every line you sent today that names the event, read with `readMentions`. That covers a brain dump's sentence ("now im going to have to clean house before 2pmish when Carl gets home") and the list sentences after it ("Bare minimum - …", "Best case maybe …"). Each line-read thing is matched to today's tasks by words in both directions, so a finished task shows as done.

The Dump BIMBY uses the same reads (`lib/dump-bimby/parse.ts`). A dump that names an event proposes each thing as `to do today: Change sheets by 2pm (before Carl gets home)`.

## Flow

Lane `before` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), after `flight-file` and before `dump`. Skipped while a question is open. `withBefore` in `lib/ingest/bim-chat.ts` adds `beforeAppendix` under the router's answer and failed-lookup lines.

## Files

| File | Role |
|------|------|
| `parse.ts` (+ `.test.ts`) | Pure. `readAnchor`, `readAnchorTime` / `readAnchorClock`, `anchorFromNote`, `ASK_VERB`, `readItems`, `readFiling`, `readBeforeAsk`, `readMentions`, `spanWords`. Tests use the real lines from 2026-11-24 and 2026-12-01 |
| `run.ts` (+ `.test.ts`) | `tryBefore` (the lane), `fileBefore` (the To Do writes), `itemsBefore`, `answerBefore`, `anchorClock`, `beforeAppendix`. The tests replay the real mornings of 2026-11-24 and 2026-12-01 (the wake-up one through the real task store) |

## Limits

Rules only, and today only. An event said with no "before / until / till" ("when Carl's home I want the house clean") is not read. A clock said only in a kept fact, not in a chat line, is not found. The live chat was not checked in the browser on 2026-11-24 or 2026-12-01; the tests run the real messages. A time answer is matched by the event's subject, not by an open question, so "carl wakes up at 9" sets the time whenever tasks for that event are open.

**Planned:** read the event's clock from kept facts and Plan events too. Put the event itself on the day's Plan. The Passing BIMBY (`lib/passing-bimby/`) now notes the event and things said in passing ("spent a few hrs this morning building playlists") on the day's Tracking notes; turning those notes into Tracking blocks is still planned there.

Test: `npx vitest run lib/before-bimby`
