# Clock math

_Last mapped: 2026-12-04_

A code tool. Questions about time are arithmetic, so no model is asked. Before it, "how many minutes until
Marilyn gets back?" was sent 8 times in 40 minutes and timed out at 45 s each time (F7). "how many minutes until
3:27?" got the false "Secrets are off" refusal (F6). See `docs/AGENT_LAB_TEST_PROPOSAL.md` §6 Tools 3.

## What it reads

| You say | BIM says | From |
|---------|----------|------|
| "how many minutes until 3:27?" | `267 minutes (4 hours 27 minutes) until 3:27 pm.` | the clock: the next time it reads 3:27, am or pm, whichever is first |
| "how many hours until sunday 8am?" | `33 hours 56 minutes until Sunday 8:00 am.` | the next time that weekday and clock come round; today counts when its clock is still ahead |
| "how many days until christmas?" | `24 days until Christmas.` | the next Christmas, or "Christmas is today." |
| "how many days until 2027?" | `31 days until Jan 1, 2027.` | a bare future year, a month, "new year", "the end of the year" |
| "how many hours until Marilyn gets back?" | `2 hours: Marilyn will get home (2:00 pm).` | a kept moment or a kept date |
| "how many days are left in 2026?" | `28 days left in 2026.` | today through Dec 31, inclusive |
| "how many hours left today?" | `2 hours left today.` | the clock now to midnight |
| "how many days left in the week / month / December?" | `3 days left in the week.` | today through that period's last day |
| "how many days ago did Marilyn leave for tour?" | `21 days ago: Marilyn left for tour on November 10 (Nov 10).` | a kept note that names a day, or a calendar event |
| "how long until Marilyn gets home?" | `In 3 hours (at 2:00 pm).` | the same moment, in the fact lane's words |
| "what time is it?" | `It's 11:00 am.` | the clock |
| "what day is it?" | `Tuesday, December 1, 2026.` | the date |
| "how long will the laundry take?" | `About 45 minutes: the estimate on Laundry.` | the item's own estimate, or your usual time on it (`duration.ts`) |

Only the first question of a line is read ("… 3:27? create a countdown clock" answers 3:27). A row known only by its
day is counted in days, never a made-up clock. A subject matches a row when every word of the subject is in the row
("Marilyn gets back" in "Marilyn will get home": "back" and "home" are one word, `left` reads as `leave`). With no row
to answer from, it returns null and the line goes on to the other lanes. A told moment that already passed is left to
the fact lane, which says so and asks to be told the next one.

**Left in a period** counts today through the last day, the same count the Today banner and the To Do period use
(Dec 1 says 31 days left in 2026). "Today" asked in days is answered in hours, never "0 days left today".

**A weekday and clock** ("sunday 8am", "8am on sunday", "monday morning") takes the next time that pair occurs. If it
is Sunday 6 am, "until sunday 8am" is 2 hours, not a week. A bare weekday is the next one after today. A part of the
day reads as morning 9, afternoon 2, evening 6, tonight 8, night 9. Times are local; there is no time-zone conversion.

**How long a thing takes** names an item in the vault. It answers from the item's three-point estimate, else its typed
estimate (saying "rough" when it is marked so), else `usualDurationMinutes` (two observed sessions of the same title,
or of the same non-generic type). A matched item with no time says so. No item named → null.

## Flow

Lane `clock` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), right after `before` and before `duration`, every lane that
reads a question, and the Ask. `before` stays first: when the event's clock was said in chat today it answers the same
question with the to-do list. The body in `lib/ingest/bim-chat-lane-bodies.ts` reads the told facts
(`useBimFactsStore`, pruned) and the calendar events (`useEventStore`), and adds the `before` list under the answer
(`withBefore`). Lane `duration` sits right after it and reads `visibleTasks()`. Route chips:
`CLOCK · math · code`, `CLOCK · clock · code`, `CLOCK · date · code`, `CLOCK · fact · code`, `CLOCK · note · code`,
`CLOCK · event · code`, `TIME · estimate · code`, `TIME · history · code`, `TIME · none · code`.

## Files

| File | Role |
|------|------|
| `clock-math.ts` | Pure. `parseClockAsk` (until a clock, moment, day or period; since a thing; now), `matchRow`, `answerClock`. Clock and span words are `lib/ingest/bim-facts.ts`'s; dates are `findDay` from `lib/ingest/bim-tell.ts` |
| `duration.ts` | Pure. `parseDurationAsk`, `answerDuration`: "how long will X take?" from the item's estimate or usual (`lib/estimated-values.ts`), matched by `matchTask` (`lib/dump-bimby/match.ts`) |
| `rows.ts` | Pure. `clockRows(facts, events)`: kept moments, kept notes that name a day (read from the day told), calendar events |
| `index.ts` | Exports |
| `clock-math.test.ts` | Unit tests on the S4 lines, periods, weekdays, holidays and the clock |
| `duration.test.ts` | Unit tests on estimate, three-point estimate, usual, no time, and no match |

**Planned:** Time zones ("how many hours until 8am in Tokyo?"), a span between two named dates, and Patch 7's other
half, a resend within 5 minutes getting the code answer at once.
