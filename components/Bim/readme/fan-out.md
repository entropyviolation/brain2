<!-- Part of `components/Bim/README.md`. Its Sections list names every part. -->

## Fan-out: one line, several readers, everything gathered

_Last mapped: 2026-12-04._ The readers below now also run on every line, after the reply (see "Observe: every line, every reader" at the end). _2026-12-03:_ The lane ladder gives a line to the first lane that claims it. A long line with several kinds of thing in it lost every part but the one that lane could read. "iOS app seems slow … about to make a latte I need to add cinnamon to grocery list really really need to start cleaning house ASAP" was read as the phone screen-time command and filed as one thing. A told day beside an app bug went to the Report BIMBY, which read the day and dropped the bug.

Now the `fanout` lane (`lib/ingest/bim-fanout.ts`, body `fanoutLane` in `lib/ingest/bim-chat.ts`) reads such a line with several readers at once and merges what they find. It is code only and works with LLM off.

1. **Clauses.** `splitClauses` cuts at sentences, new lines, `;`, bullets, "also", "then", "plus", a capital "AND", and before a new intention ("I need to", "really need to", "about to", "gonna"). A told line that runs on is cut too: a comma before a new subject (", and I've been", ", we all"), an aside that is a sentence of its own ("(Ada's been over for a while"), a close bracket before "I", a mid-line "now working on …", and "and a i had". Nothing inside a closed bracket or quotes is cut. "The stuff I need to order" and "make me have to scroll" stay whole.
2. **Readers.** Every reader reads every clause. Each reader is a gate an existing lane already uses, so a part is claimed only when the lane that files it would take it:
   - grocery: "add X to (the) grocery list" goes to the `kitchen` lane as `add to grocery list: X`.
   - list: "add this to the christmas list" goes down the ladder with the lines before it, because they are the thing being added.
   - note: "note that …" goes to the `mark` lane.
   - Brain2: an app word (keyboard, iOS app, BIM chat, menu, font) with a bug or wish word (crash, collapse, slow, gone, fix, should). This becomes the `brain2:` command. "FLAG BRAIN2" runs on to the clauses after it.
   - money: a spend ("spent $12") goes to the `money` lane.
   - report: the Report BIMBY's `looksLikeReport`. Once the whole line reads as a told day, each past-tense clause is part of it.
   - food: the Food BIMBY's `looksLikeFoodLog` goes to the `food` lane.
   - wish: "would really really like to go get ice cream with Ada and Carl", "dying to", "I wish I could" (`readWish` in `bim-gather.ts`). It is sent as `note: planned: go get ice cream with Ada and Carl`, so the follow-through can ask later. A thing to buy stays the grammar's want.
   - to-do, want, intake, activity and habit come from the day-stream grammar (`readDayStream`), one clause at a time. "Gonna hop in shower" and "about to make a latte" become `starting shower` and `starting cooking`.
3. **Merge, only where it is needed.** Each reader files into a home (`HOME`): keep (lists, notes, Brain2, plans), intake (food and drink), time (activity and habit), money, report. Two readers on one clause compete only when they share a home: the Food BIMBY and the grammar both read a beer, and one intake is kept. Readers with different homes both keep the clause, with no merge. Every loser is kept with its reason.
   - The more specific reader wins. Grocery beats a plain to-do on "I need to add cinnamon to grocery list".
   - Some pairs share a clause: a spend and the food it bought, or a list and a note.
   - The Report BIMBY keeps the meals and blocks it reads itself, but only where it holds the clause. The Food BIMBY then does not file them a second time.
   - A list line that reaches back takes the to-dos before it as its object, so "need to help Carl … add this to the to do today list" is filed once, by `list-add`.
   - Claims of one reader are joined by its rule: a report and grocery items all into one part, Brain2 neighbours into one, to-dos each on their own.
   - The same words sent to the same place twice are kept once.
4. **Rest.** Clauses nobody claimed are one `log:` line, so no words are dropped. _2026-12-04:_ that line goes through `parseLogPayload` like any log line, so a rest that says "yesterday" or "a week ago" lands on that day with its clock unknown, and a first `#tag` is its pen (`lib/ingest/log-relative-day.ts`, `peelHashtag`).
5. **Gather** (`bim-gather.ts`, pure). Every clause is read again for what no lane files: the people ("with Ada and Carl", "Ada's been over"), a room ("in the bedroom"), what was going on ("I was scrolling", "hanging with them", "now working on brain2"), wishes, and the force (stretched words, "omg", "really really", 0 to 3). `readPatterns` reads thought patterns from the whole line. A new pattern, **Yearning**, is a want said with extra force.

Cigarettes ("we all smoked a cig a lil bit ago") are now a smoke intake in the day-stream grammar, and "a lil bit ago" is cut off what was taken.

The lane fires only when the parts are of two different kinds. A to-do and a want count as one kind, and so do food and an intake. Every other line goes down the ladder whole, as before. A told day alone stays with the `report` lane, and a Brain2 rant stays with its own lane. Other lines that stay whole:

- a line under 50 characters,
- a line with a header ("cooking: …", "stuff to get at …: …", "log: …"),
- a "plan …" line,
- a paste (a `•` bullet, a link, or a long quote).

Of the 115 different lines of 50 characters or more in the real chats (to Dec 3), 4 fan out: list + note, Brain2 + activity + grocery + to-do, activity + Brain2, and Brain2 + to-do.

**What is kept besides the parts** (`bim-fanout-gather.ts`). The thought patterns go on the ledger as `proposed`, `source: "bim-fanout"`, like the Dump BIMBY's. When the line has context, the whole picture is one Day Log row: a `note` amendment for today, "BIM fan-out read at 18:55: with Ada and Carl · in the bedroom · had been hanging out with Ada and Carl and scrolling · now working on brain2 · smoked a cig … · wants to go get ice cream …". The hourly Day Log build reads it with the rest.

**The reply.** It answers first. A wish is said back ("You really want to go get ice cream from ans with Ada and Carl. Kept as a plan, so I can ask later whether it happened."), else the company. With LLM on, the chat model writes that line (one or two plain sentences, no filing talk, no emoji) and the code line is the fallback. Then "That had 5 things in it, so each went its own way:" and one bullet per part with what its lane said. Then `Context:` (who, where, earlier, now), the thought patterns, and a note that the Day Log row was kept. A part with a card of its own, such as a report card, a grocery list card or a stream card, or with an answer over three lines (the Food BIMBY's priced plates), is a line of its own under the reply (`BimLine.more`). The store lays those lines out and never keeps the field. The chip reads `FAN-OUT · brain2 + activity + grocery + to do · code`. The evidence fold lists each part's clauses and every reader's reasons. It also lists what was dropped and why, and the lane each part went down. The Trace has one `fanout:<reader>` event per claim and per loss, and every lane each part tried.

**Where it sits.** After `kitchen` and `list-build`, whose headers keep a line whole. Before `brain2-idea` and `list-add`, which took the four-part line whole in a Brain2 chat. It is skipped only while a question is open. It has no `verb` guard, because the line above parsed as the phone screen-time command. A part never sees secret spans: its writes come from the cut line.

Tests: `lib/ingest/bim-fanout.test.ts` (each mixed-line kind, worded with example people, a told moment with a wish, company, a smoke and a snack, and runs through `sendToBim`).

**Direction (2026-12-04 review).** _Last mapped: 2026-12-04._ The review of real lines found the gap this lane was built for is most lines, not 4 of 115: a short line ("just ate 4 mini snickers and some goat cheese, about to have water") still goes to one lane, which takes all of it, and people, place, activity, thought patterns and the Day Log row are read nowhere else. So the idea of fan-out widens from "a special lane for mixed lines" to two rules for every line:

- **One lane acts; every reader reads.** A lane still decides the reply and the main filing. After the reply, off the turn, the same readers (and Gather) read every line, and what they find is saved as one typed observation linked to the line. Nothing a lane skips is lost. Built: "Observe: every line, every reader", below.
- **Lanes bid; the merge picks.** Instead of first-come in a fixed order, each lane returns a claim with a confidence and the clauses it covers, and this lane's merge (homes, more specific wins, losers kept with reasons) picks the winners. Fan-out becomes the normal path, not a special lane. **Planned**, not started. _2026-12-05:_ The plan, with a learned gate that reads the bids and learns from corrections, is `docs/BIM_LEARNED_GATE_PLAN.md`.

What landed the same day sits beside this, not inside it: lane `short` (a word or two said back to BIM is never filed), request openers in `routeByCode`, past-day times on log lines, and one question in place of a silent log for the router's `correct` and `unclear` (`components/Bim/readme/llm-mode.md`).

**Planned:**
- "I was scrolling" before "now working on brain2" could close the scrolling block. Today it is only in the Day Log row and the log line, because it has no time.
- People read by Gather are names only. Linking them to People I Know needs the Social BIMBY's card, since nothing there is saved without Accept.
- A question inside a mixed line ("what about autoscroll?") is kept in the log line, not answered.
- "Just made corn casserole muffins" has no reader yet (made, not eaten).
- With LLM on, a model reader could claim what the code readers miss, and the merge would weigh it like any other reader.

### Observe: every line, every reader

_Last mapped: 2026-12-04._ The `fanout` lane takes only lines with two kinds of thing in them: 4 of the 115 long lines. On every other line the lane that took it filed one thing, and the rest was lost. "just ate 4 mini snickers and some goat cheese, about to have water" kept no intake and no item.

Now every BIM chat line is read again after the reply, by code readers only (`lib/ingest/bim-observe.ts`). The lanes still decide the reply and the main filing. The observation keeps what they skip, and it files nothing.

- **When.** `sendToBim` starts it in its `finally`, on a timer, the same place `learnQuietly` starts (`bim-chat-observe.ts`). The turn never waits on it. It also runs on a turn that a lane before the ladder took (a card reply, setup, a correction). A line that is all secret is kept and never read.
- **Readers.** Clauses come from `splitClauses`. Each clause is read by the day-stream grammar (to-dos, wants, intakes, starts, stops, habits) and by the Food BIMBY's gate, `looksLikeFoodLog`, with `readMealsInCode` (foods eaten). The Food BIMBY is skipped where the grammar already read the intake. "About to have water" is an intake to come. "About to hop in shower" is an activity to come. The Fan-out grocery reader gives the grocery item. Gather gives company, room, what was going on, and wishes. `readTimes` gives a clock or range, and `daysBack` gives another day. A `$` or "bucks" amount is money. The Passing BIMBY gives mood, place, and an activity with its length. `readPatterns` gives thought patterns, and `forceOf` gives force. Vault names come from `linkText`: a person is company, an item, list, habit or pen is an item.
- **The row.** One `LineObservation` per line: `id` `obs-<lineId>`, `lineId` (your `BimLine.id`; the store sends it as `lineId`), `traceId`, `route` (the lane that took it), the clauses, and one field per reader. `readers` names the readers that found anything. A line no reader finds anything in still gets a row. The rows are kept in `bim-observations-v1` on this device, outside the vault, newest 500 (`bim-observations.ts`). A line made secret or taken out drops its row. Secret spans are cut before anything reads the line.
- **Trace.** The turn's Trace gets one `sense` event, actor `observe`: "after the reply: intake mini snickers, goat cheese, water (soon) · items mini snickers, goat cheese, water", with the whole row as its data. "Nothing read" when it found nothing. The event is added to the device copy only (`amendTrace` in `lib/agents/trace-store.ts`). The disk archive keeps the Trace as it closed.

Tests: `lib/ingest/bim-observe.test.ts` (the snack line, a coffee with company, mood and a clock, a start, a spend, a to-do with a grocery item, another day, a told moment, an empty line, vault links, the store, and runs through `sendToBim` and the store).

**Planned:**
- A model reader with LLM on, weighed like the code readers.
- Readers of the observation: the Day Log build, Tracking gaps and the follow-through, so an intake that no lane filed can be offered as a card. Nothing reads the rows yet.
- The rows on the hub, so the Mac and the iPhone share them, and in the disk archive with the Trace.
- "Feeling" was read as a person after "with Carl," (`namesIn` in `bim-gather.ts`). The Observe step filters such words, but the Fan-out Gather still has the bug.
