# `lib/recap-bimby/` — The Recap BIMBY

_Last mapped: 2026-12-01 (checked live on the Nov 30 vault)_

A **BIMBY** (small, single-job sub-agent) that says one whole day back in BIM chat and takes corrections to it.

Why it exists: on 2026-12-01 “give me a rundown of ALL the tracking data that you have from yesterday” was logged as a line. Every source was already read by the Day Log BIMBY, but only into a doc, and a correction there was kept as words, never applied to the rows.

## Asking

_Last mapped: 2026-12-04_

Lane `recap` (`lib/ingest/bim-lanes.ts`, code, no model). `readRecapAsk` takes a rundown, recap, summary, overview, breakdown, “all the tracking data”, “what did I do”, “what happened”, “how did my day go”, with a day word (`readDay` from the Day Log BIMBY) or “my day” / “tracking”. Not a Day Log ask, not a week, month or list, and not a question about a clock (“what did I do at 3pm yesterday?” stays with the Ask).

The reply (`render.ts`, all code, exact with LLM off) is every source for the day, in sections:
OUTLINE (the longest Activity blocks and places per part of the day), SLEEP, APPLE HEALTH, PLACES VISITED and WHERE, IN ORDER (see Places), ACTIVITY (with what is covered and the untracked runs of an hour or more), COMPANY, MOOD, FOOD AND INTAKE, OTHER TRACKING, HABITS (done of total), TO DO (finished of total: planned for the day, due that day, or finished then), PLANS MADE, CALENDAR, SCREEN TIME, COMPUTER (MAC) and SCREEN TIME, PHONE (IPHONE) (every active block of the whole day, minute by minute, with the apps inside it; see Screens), CALLS AND TEXTS (one line per person), SAID TO BIM / TELEGRAM / LOGS (the same words told and logged within 5 minutes are one line with both refs), DOCS, PHOTOS, YOUR EARLIER CORRECTIONS. The Day Log's model brief is under IN SHORT when one was written.

The reply opens with a code-built SUMMARY (`summaryLines`): one labelled line for each kind of fact — day span and counts, sleep, places, activity (and text-log thoughts apart from timed blocks), computer and phone screens, food, body, habits, To Dos, people, company and mood, plans/calendar/docs, said and logged, other tracking, photos and corrections. A source with nothing on it says "none recorded", so a missing sleep row is visible instead of silent. The detailed sections below keep every row, under `■` headings and indented two spaces. _2026-12-04:_ a 172-row day whose SLEEP, MOOD and COMPANY sections vanished now says each one was not recorded, while the rows stay below.

## Questions about the day

_Last mapped: 2026-12-04_

While a recap is open, a question about that day is answered from the recap's own rows in code (`answer.ts`), before the fact and correction lanes. "How much did I sleep and when", "where all did I go and when", "how much screen time", "what did I eat", "did I do skincare", "did I finish taxes", "what was I doing at 10am", "who did I text", "what did I say about rent", "what are my daily habits" and the like. The answer names the clock times and refs, uses the day's named places and screen blocks, and adds no card (`RECAP · <kind> · code`). A day with no sleep row says so and quotes the person's own wake words; it never turns a passing phrase into a sleep fact.

A week, month or year question, a nutrient question ("how much sodium"), a last-time or usual-time question, a ref (`E12`, `H3`, `T2`), a "recap today" ask, or a question about another day is left to its own lane. Nothing is filed and no model is asked.

## Places

_Last mapped: 2026-12-01_

`places.ts`. The phone's Location rows are noisy: a ping per move (“moved ±1414 m”), an “arrived” instant beside every visit block, and pens the phone named “arrived”, “visit” or “32.774,-117.173”. The recap used to list all of them. `gather.ts` now puts the stamp's coordinates on each Location row (`spot`), and marks pings (`ping`) and transit legs (`leg`). `placeStops` keeps stays and legs. Rows within 150 m are one place, and rows near the Home pen are Home. An arrival is folded into its visit, and a run at one place with nothing elsewhere between is one stay (arrived home 16:50, Home rows until 24:00, so 16:50–24:00). Pings are counted and their refs listed on one line.

`namePlaces` names each place once. A pen the person named keeps its name. Otherwise Photon reverse (`photonPlace`, cached, 5 s) supplies the name: a shopping center or park the spot is inside, else a named shop within 80 m, else the street, with the neighborhood after it (`pickPlace`). With the map offline, the pen's saved address or “near lat, lng” is used. So `tryRecap` is async. PLACES VISITED says each place once, where it is and when. WHERE, IN ORDER gives every stay and leg with its refs, and “during Walk E46” when an Activity block holds the stop. OUTLINE uses the same names. _2026-12-01, live:_ the Nov 30 recap said “at Home, Car, moved ±1414 m” and listed 30 Location rows with no place names.

Every row has a ref: **E12** is the Day Log ledger's own number (`gatherDay`), **H3** a daily habit, **T2** a To Do. The evidence fold lists every ref.

## Screens

_Last mapped: 2026-12-04_

`screenBlocks` (`render.ts`, pure). The Screen Time rows are many short app and site intervals, and the recap used to fold them into one line per app, losing when the screen was on. It paints the 1,440 minutes of the day from the Mac rows (`screen-mac`) or the iPhone rows (`screen-phone`), then cuts the active minutes into contiguous runs. Each block is one line: exact start and end, its length, and the apps inside it (four named, the rest counted). A minute with no Screen Time row is not in a block, so gaps in the day stay gaps. After the blocks, the section says the whole day's active total and the app totals (top ten, the rest counted). When one device has rows, both sections are said, and the empty one says it recorded nothing; a day with neither gets no section. _2026-12-04:_ a Mac day with 99 rows became 20 blocks with their clocks, instead of ten app names with no clock.

## Correcting

Lane `recap-reply`, before every shape lane. The recap is **open** for 3 hours from the last exchange (`RECAP_OPEN_MS`; `bimchat-recap-open` in localStorage). A line is taken when it names a ref, answers a question the BIMBY asked (a tap, or “the second one”), reads as a correction (“no”, “actually”, “I didn't”, “I also”, “remove”…), or holds a change code can place. A line about another day, or plain chat (“need to buy milk”), goes on to the other lanes.

Reading (`read.ts`):

- **Code first** (`readByRules`). Clauses are split on sentences and on “and” before a new ref or a new “I”. Clocks are read against the row they are about: “E12 was 3 to 5” on a 09:10 row is 15:00–17:00, “3-5pm” carries the pm back, “ended at 11” is only an end, and “1:20ish” is 13:20. “Remove E4”, “E7 was cooking” (a pen on that row's view), “the walk was 5 to 6” (a row named by its pen, only when one row fits), “I didn't do skincare” and “read 12 pages” (habits by name; `habitScore` also takes part of a name and a one-letter typo, hedges and day words aside, so “i think i did unfollow on instagram yesterday” is “Unfollow 50 people on instagram” and “practice langugage” is “Practice language”; two habits named in full with no word shared, “I did brush teeth and skincare”, are two changes), “T1 was done at 4”, and “I also went to the gym 7 to 8pm” (a new block on the view whose pen is named). “Was at least” is not “was at”, and “dry cleaning” is not the pen Cleaning (`buriedPen`).
- **A told day** (`story.ts`), before any of that, when the line is a narrative (several of “then”, “after the”, “before the”, “in the morning”) and names no ref. It is taken even when no recap is open, so the ladder does not log it as one thought. No day named means yesterday; the reply says which day. _2026-12-03:_ a story with a wake ("woke up around 1 … then …") and no named day is left to the Report BIMBY, which places it from the wake today (`lib/report-bimby/README.md`, "A told stretch"). _2026-12-01, live:_ “it was at least from 1:20ish to 2, then after the meeting we walked… little chef… ice cream (and dry cleaning)… cotton… winter cypress… i want it rn. Then i took ibuprofen and worked until late. In the morning… pick up the ibuprofen and… carl's bank” became one Activity Cleaning block at 13:00–13:30 plus two raw Day Log dumps, and Passing noted “least · pick up the” on today. Code says the day back in order and asks what it cannot place (`when.ts`). The meeting goes on a Meeting pen when one exists (and on Company, when that person is a pen), for the clock that was said; “at least” and “ish” stay that window, and the reply asks you to change the end if it ran longer. Food is Intake. “Took Ibuprofen” is a dose, not the morning pickup: with no number the card says 2 and asks. “Picked up the Ibuprofen” is a refill, Inventory +30, and asks if the bottle was a different count. A habit is marked only when its name is said in full. “I want it right now” is a Day Log line on today. A beat with no clock is looked up in that day’s tracking: one named stop is proposed and asked, several are tap answers, and none stays a question. The walk, the bank, the dry cleaning, and “worked until late” are each their own Day Log line, with the time open when tracking has no name for them. Dry cleaning is not the Cleaning pen. Nothing is guessed into a 30-minute block. The model is not asked.
- **A model** when LLM is on, for the clauses code could not place, and only for 25 s (`MODEL_WAIT_MS`); after that, what code read stands. _2026-12-01, live:_ the whole line and about 60 rows went to the 14B and the reply took over 80 s. Code now keeps every clause it places exactly, and Location pings are left out of the model's rows. One schema-bound call (`MODEL_SYSTEM`, `modelSchema`): every ref is an enum of refs that exist, times are HH:MM. It sees rows, habits and To Dos, not texts, calls or Screen Time. Code checks each op (`fromModel`): a time that is not a clock, or a pen that does not exist, becomes a question. An empty or failed answer falls back to the rules.
- **Never a guess.** Words that fit two rows, two habits, or no pen are asked back, each tap answer a full correction line (“E5 work was 3 to 5”, “add Activity Cooking 19:00 to 20:00”), so a tap is exact. A clause that changes no row is kept, word for word, as a note on that day's Day Log.

Texts, calls and Screen Time are what the phone and Mac recorded: a ref to one is kept as a Day Log note, never moved (`RECORDED`). _2026-12-01, live:_ the ledger was renumbered between two recaps, an old “E46” pointed at a text, and the card offered to move it.

A pen field always holds its value among its options (`withValue`), and its value is the row's own pen read back from the view. _2026-12-01, live:_ a select whose value was not an option showed its first pen (“max”), so the card showed one pen and would have written another.

A reply to the recap line (right-click, then Reply to) comes here too. The Line Reply BIMBY passes it on (`RECAP_HEAD` in `lib/ingest/line-reply.ts`). _2026-12-01, live:_ “also definitely did practice langugage yesterday”, sent as a reply to the recap, matched an open To Do whose words the recap quoted, and took it off To Do.

Changes to one row merge into one card change (`mergeOps`): a new pen and a new time on E12 were two edits, and accepting the second wrote the old pen back.

## The card

The changes are a Report card (`lib/report-bimby/`, `components/Bim/report-card.tsx`): fields editable, Accept / Neutral / Reject each or all. **Nothing is written before Accept.** Each change is one undo step.

| Kind | Card label | Written through |
|------|-----------|-----------------|
| `entry-edit` | EDIT | `updateEntry` (start, end, pen) |
| `entry-delete` | REMOVE | `removeEntry` |
| `entry-add` | ADD | `layerEntries`, stamped `generatedBy: llm`, `recap-bimby:<id>` |
| `habit-cell` | HABIT | the Habits BIMBY's `applyProposals` (cell log note = your words) |
| `todo-done` | TO DO | `commitItemEdit`, with the finish time you said (noon if none) |
| `day-note` | DAY LOG | the Day Log BIMBY's `amendDayLog`, which rebuilds that day |
| `intake` | INTAKE | `submitTrackingLog` on that day. Time `unknown` stays an unknown clock; a typed `15:30` is estimated. A drug Count is written in front of the name (`2 Ibuprofen`) |
| `inventory` | INVENTORY | a refill. Add is summed onto the current count when Count is blank; a Count, if set, is the new total |

A change accepted after the row was edited or removed elsewhere fails and says so. A row a phone or Mac sync wrote says a later sync may write it again.

## Limits and Planned

_Last mapped: 2026-12-04_

- Texts, calls and Screen Time rows are what the phone and Mac recorded, so they are corrected only by ref, and only as a Day Log note.
- **Planned:** sleep and Apple Health corrections as rows (now a Day Log note; a Report `sleep` change already exists); a mood row from the words (a feeling about food stays on the food and the Day Log); a recap of a span (“this weekend”); the evidence fold as tappable rows.

## Files

- `types.ts`: `Recap`, `RecapPlaces`, `RecapStop`, `PlaceName`, `RecapHabit`, `RecapTodo`, `RecapOp`, `RecapQuestion`, `RecapReading`.
- `sources.ts`: `readRecapSources`, `readHabitsOn`, `readTodosOn`. Client only.
- `render.ts`: `buildRecap`, `recapText`, `outlineLines`, `placeLines`, `screenBlocks`, `screenBlockLines`, `summaryLines`, `dayWords`, `recapEvidence`. Pure.
- `answer.ts`: `readRecapQuestion`, `answerRecapQuestion`. The open day's sleep, places, activity, screens, food, habits, To Dos, people, body, mood, company, docs, plans, said and summary. Pure.
- `places.ts`: `placeStops`, `namePlaces`, `pickPlace`, `photonPlace`, `junkPen`, `setPlaceLookupForTests`. Pure aside from `photonPlace`.
- `read.ts`: `readByRules`, `clockReadings`, `pickClock`, `readTimes`, `clauses`, `soundsLikeCorrection`, `buriedPen`, `MODEL_SYSTEM`, `modelRows`, `modelSchema`, `fromModel`. Pure.
- `story.ts`: `isDayStory`, `readStory`. A told day, split. Pure.
- `when.ts`: `seekWhen`, `stopsIn`, `wokeMin`. Where a beat with no clock could sit. Pure.
- `plan.ts`: `mergeOps`, `planOf`. Pure.
- `apply.ts`: `applyRecapEffect` (called from `lib/report-bimby/apply.ts`).
- `run.ts`: `readRecapAsk`, `tryRecap`, `tryRecapReply`, `readCorrection`, `openRecap`, `closeRecap`, `setOpenRecap`.
- `recap-bimby.test.ts`: asks, sections, clocks, every correction shape, questions, the model checks, the thread.
- `places.test.ts`: stops, merges and pings, map names, offline names, loose habit names (made-up coordinates).
- `recap-chat.test.ts`: the person's own line through `sendToBim`, then a correction accepted and read back from the stores.

Test: `npx vitest run --exclude '.claude/**' lib/recap-bimby`
