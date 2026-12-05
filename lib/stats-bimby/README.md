# Stats BIMBY

_Last mapped: 2026-12-03_

Numbers about your own habits, counted in code. Before this BIMBY, "what time do i shower on average" went to the router. It had no "?", and a word sat between "what" and "do i", so the code rule missed it. The models called it a log line, and it was filed ("Logged: what time do i shower on average", chip `LOG · q2.5 3b→q2.5 14b · 23.5s`). The Ask flow could not have answered it anyway: its counts are totals, streaks, gaps and last times, with no time of day. No model, so it answers at once with LLM on or off.

## What it reads

| You say | BIM says |
|---------|----------|
| "what time do i shower on average", "when do I usually wake up?", "what time do i go to bed" | The usual time of day: the clock-face mean, the middle half when there are 4 or more, the median, then how many times on how many days in which window, how many were tracked and how many came from BIM lines, and the split across morning, afternoon, evening and night |
| "how long do my showers usually take?" | Mean, median, shortest and longest length, from tracked blocks with a start and an end. Lines and moments have no length; with none, it says to track a block |
| "how often do i cook", "how many times a week do i go to the gym?" | Times a week (or a month, under once a week), counted from the first day in the window with data, then the usual days apart and the most |

Left to other lanes: "how long since …", "when did I last …" (last-time questions), "what time do I need to leave" (a plan), and statements ("showered at 9 like usual").

## How it counts

- **Subject**: the line's content words minus the question's own words (time, average, usually, often, long, week…). All of them must match.
- **Window**: a time word in the line ("this week", "last month"), else the last 90 days. With fewer than 3 samples there, the last year.
- **Samples**: tracked entries in the person-facing views (`PERSON_SCOPES`; confirmed only, so machine-painted sleep is left out) whose pen, title or note names the subject. Also your BIM lines and log items that say it: not a question, a plan or a hedge ("need to", "later", "could", "likely"), a command or a quoted name, a topic ("shower ideas"), or a line about someone you know with no "I". A line within 45 minutes of a sample already counted on the same day is the same happening; the entry wins.
- **Time of day** is a circular mean: 11:50 PM and 12:30 AM average to 12:10 AM, not noon. The median and middle half are read as distances from that mean.
- **Confidence**: 8+ samples high, 3+ medium, else low, and the reply says "too few to call it a habit yet".

The evidence fold shows the counted facts first, then the 10 newest rows. Route chip `STATS · code · 11 samples`.

## Flow

Lane `stats` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), right after `place-visit`, before `follow-through`. Skipped while a question is open. Body in `lib/ingest/bim-chat-lane-bodies.ts`, on `snapshotFromStores()` (no secrets). The router also asks now: `routeByCode` (`lib/bim-flow/chat-router.ts`) calls "what time do i …" and "when … usually …" a sure `ask`, so a line this lane passes on reaches Ask instead of being logged.

## Files

| File | Role |
|------|------|
| `ask.ts` (+ `.test.ts`) | Pure. `readStatsQuestion`, `collectSamples`, `clockMean`, `clock12`, `answerStats`, `tryStats`. It keeps its own small question test so a test that mocks the router does not break this lane |

**Planned:** habit check-offs as samples (the snapshot has habit titles, no marks yet); a day-of-week split ("weekends later"); the same counts as a `compute` fn in the Ask flow and the Lab bench; a small chart in the evidence fold behind "Show the math".
