# Clock math

_Last mapped: 2026-12-01_

A code tool. "How many minutes until …?" is arithmetic, so no model is asked. Before it, "how many minutes until
Marilyn gets back?" was sent 8 times in 40 minutes and timed out at 45 s each time (F7). "how many minutes until
3:27?" got the false "Secrets are off" refusal (F6). See `docs/AGENT_LAB_TEST_PROPOSAL.md` §6 Tools 3.

## What it reads

| You say | BIM says | From |
|---------|----------|------|
| "how many minutes until 3:27?" | `267 minutes (4 hours 27 minutes) until 3:27 pm.` | the clock: the next time it reads 3:27, am or pm, whichever is first |
| "how many minutes until Marilyn gets back?" | `180 minutes (3 hours): Marilyn will get home (2:00 pm).` | a kept moment ("Marilyn will get home at 2pm") |
| "how long until Marilyn gets home?" | `In 3 hours (at 2:00 pm).` | the same moment, in the fact lane's words |
| "how many days ago did Marilyn leave for tour?" | `21 days ago: Marilyn left for tour on November 10 (Nov 10).` | a kept note that names a day, or a calendar event |
| "how many days until december 25?" | `24 days until Dec 25.` | the date |

Only the first question of a line is read ("… 3:27? create a countdown clock" answers 3:27). A row known only by its
day is counted in days, never a made-up clock. A subject matches a row when every word of the subject is in the row
("Marilyn gets back" in "Marilyn will get home": "back" and "home" are one word, `left` reads as `leave`). With no row
to answer from, it returns null and the line goes on to the other lanes. A told moment that already passed is left to
the fact lane, which says so and asks to be told the next one.

## Flow

Lane `clock` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), right after `before` and before `dump`, every lane that reads
a question, and the Ask. `before` stays first: when the event's clock was said in chat today it answers the same
question with the to-do list. The body in `lib/ingest/bim-chat.ts` reads the told facts (`useBimFactsStore`, pruned)
and the calendar events (`useEventStore`), and adds the `before` list under the answer (`withBefore`). Route chips:
`CLOCK · math · code`, `CLOCK · fact · code`, `CLOCK · note · code`, `CLOCK · event · code`.

## Files

| File | Role |
|------|------|
| `clock-math.ts` | Pure. `parseClockAsk` (three shapes: until a clock or date, until a thing, since a thing), `matchRow`, `answerClock`. Clock and span words are `lib/ingest/bim-facts.ts`'s; dates are `findDay` from `lib/ingest/bim-tell.ts` |
| `rows.ts` | Pure. `clockRows(facts, events)`: kept moments, kept notes that name a day (read from the day told), calendar events |
| `index.ts` | Exports |
| `clock-math.test.ts` | Unit tests on the S4 lines |

**Planned:** Patch 7's other half, a resend within 5 minutes getting the code answer at once, is not built.
