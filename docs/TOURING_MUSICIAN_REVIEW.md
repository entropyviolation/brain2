# Touring musician review

_Last mapped: 2026-12-03_

A hands-on test of Brain2 as a working, touring singer-songwriter would use it. The test ran on the `testpilot` account (user 3, demo fiction only, `docs/TEST_ACCOUNT.md`) against the dev server at `http://127.0.0.1:3000`. Every person named here is from the approved example list.

**The persona.** River, a singer-songwriter based in Denver, out on the road about 120 days a year in a van with a drummer (Ada Lovelace) and a bassist (Nikola Tesla). At home River teaches guitar on Tuesdays and Thursdays, writes, and does the booking. River's partner is Marilyn Monroe, the booking agent is Björk, the producer is Brian Eno, and the Chicago promoter is Hedy Lamarr.

## What was put in

| Where | What |
|---|---|
| Quick Add, bulk | 25 items in 6 lists across 4 new folders: Tour (Advance, Merch, Gear), Money (Tour settlement), Music (Songwriting), Life (Home). |
| Quick Add, single | A promoter call "tomorrow at 2pm", a flight on Dec 14 at 7:05 with its confirmation code, a show-day schedule, and a `log:` line about a drive. |
| Inbox Walk | Filed 3 captures. Made a new list, Travel, from inside the Walk. |
| BIM setup (all 17 steps) | 5 objectives, 3 beliefs, 8 goals, 21 habits (day, week, month and season), 16 To Dos, 15 list items in 4 lists, 8 people. Coach texts turned off. |
| BIM, day to day | Habit check-ins, tour income and costs, gas, a drive, soundcheck, the show, food, mood and energy, location, meds, a debt and a part payment, and questions (flight, tomorrow, the promoter, "what should I do now"). |
| Day planner | Must, important and maybe items for the rest of the day, filed to To Do. |
| Docs | A setlist doc for the Chicago show. An amendment to the Day Log through the Day Log BIMBY. |
| Looked at | Scheduler (Funnel and Day), Home To Do, Habits, the Tracking time grid and log, Inventory, Data, and the phone layout at 375 px. |

## What worked well

- **BIM setup is the best part of the app.** It is a 17-step interview, and every step shows a card you can edit before anything is saved. Goals were sorted into year, month, season and life from plain "this year: …" labels. Habits went to day, week, month and season. Lists came from "Name: a, b, c". The whole run took about 5 minutes and filled a working vault.
- **The Habits BIMBY handles unclear check-ins well.** "drank 4 glasses of water" matched two habits, so it asked which one with buttons. It showed what it would write, and nothing was saved until Accept.
- **Food logging.** One line ("gas station burrito and a banana for lunch, pad thai after the show") became 3 priced entries with macros, database sources and an "estimate" flag.
- **Single spend lines and the money answers.** "spent $68 on gas" went to Tracking with a receipt prompt. "how much did I spend this week?" gave a correct, itemized answer.
- **Quick Add parses dates as you type.** Chips like `Mon Dec 14 (attached)` and `07:05` appear live. `log:` lines go straight to Tracking.
- **Day plan filing removes duplicates.** "restring guitar" matched the To Do "Restring guitars" instead of making a second one.
- **The Day Log and the Day Log BIMBY.** The amendment "the drive was 9am to 3:30pm …" rebuilt the log as v3 with a Morning section.
- **Docs.** The new doc saved at once and got topics on its own (`plug · song · merch`, `ada · count-in · remind`).
- **An honest failure.** When the page reloaded mid-queue, BIM said "Not answered: BIM was closed before this line's turn ran. Send it again." It did not drop the lines silently.
- **People lookup.** "who is the promoter at Bellhouse?" got the answer "Hedy Lamarr is your Bellhouse promoter in Chicago."

## Bugs found (most serious first)

1. **The Item Expert says it did things it did not do.** On an item, I asked "make it a to-do due Dec 6 and add the tag advance". It replied "The item is now a to-do with a deadline of Sunday, December 6, and has the tag 'advance'." The only thing it offered to file was "Add a dated note with your words". Nothing changed. This breaks trust in the BIMBY. A reply should never describe a write that is not on the proposal card.
2. **Times you capture never reach the calendar.** "Call Bellhouse promoter … tomorrow at 2pm" and "Flight DEN to LAX Dec 14 7:05am" were stored with `attachedDate` and `scheduledTime`. But they are `type: "item"`, and the Scheduler shows only tasks, so neither one shows on Dec 4 or Dec 14. The flight is lost for planning.
3. **BIM cannot find what you stored.** "when is my flight to LAX and what's the confirmation number?" got the answer "I don't have a date for your flight…", but the flight sits in the Travel list with its date, time and code.
4. **A money line with several amounts saves only the first one.** "got paid $800 guarantee plus $340 door split …, sold $612 in merch, spent $68 on gas and $14 on tolls" became a single $800 earning named after the whole sentence. Then "how much did I make today, and what did I spend?" got the answer "Nothing spent this month."
5. **A debt line with several people gets the wrong name.** "I owe Ada Lovelace $400 per diems and Nikola Tesla $400, paid Ada $200 today" became one $400 debt to "Ada Lovelace Per Diems And Nikola Tesla $400, Paid Ada $200 Today".
6. **A part payment does not lower the debt.** "paid Nikola Tesla $200" was saved as a $200 *spend* on an assumed Card, and the $400 debt stayed. Today's Spent total of $268 now counts paying the band as a purchase.
7. **Merch sales are not income.** "sold $612 of merch at Bellhouse" was saved as an event. `money-parse.ts` only knows earnings that start with "earned / got paid / income / payday".
8. **The day planner ignores the time you give it and loses "must".** For "what should I do now? I have 40 minutes before soundcheck", it planned until 23:00. For "must: restring guitar, call Hedy …", it read every item as "if time", and its follow-up question was "Why does ': work on Salt Road bridge' matter today?" with the label still attached.
9. **Filing moved a "tomorrow" task to today.** The promoter call captured as "tomorrow at 2pm" now sits on today's To Do. "Call Bellhouse promoter at 2pm" on Dec 4 has no 14:00 block on the Scheduler agenda. "Teach 2 lessons at 3pm and 4pm" has no time block either.
10. **Timed logs are stamped at send time.** "soundcheck 5:30 to 6:15" was logged at 6:55 PM. "drove … 9am to 3:30pm" was logged at 3:30 PM as "drove from Denver to Omaha 9am to". None of them paint the time grid. The follow-up question read "How was soundcheck to , monitors were bad".
11. **A sentence was glued into a habit name.** "… sleep 7 hours. On tour days I can't do practice but I still need the vocal warmup." became the habit "Sleep 7 hours. On tour days I can't do practice but I still need the vocal warmup".
12. **Mood and energy numbers are not stored as data.** "energy 3/10 mood 8/10" became a note offer ("Noted on today's Tracking: wiped"). After Accept, it did not show under Notes on the Tracking log.
13. **Location is not stored as a place.** "I'm in Omaha tonight, staying at the Rodeway Inn" became a generic event, not a place for the day.
14. **Setup "people" are not People.** "Added 8 people to what I know about you" stores them only as BIM facts. Lists → People has none of them, and "Ada Lovelace - drummer" keeps the role inside the name on the card.
15. **A colon anywhere in a capture makes a new list.** "Bellhouse show Saturday: load-in 4pm …" made a list called "Bellhouse show Saturday" and cut the title down to "load-in 4pm …". "Voice memo idea: open tuning riff …" in a bulk add made a list called "Voice memo idea".
16. **`before 12/7` with no trailing colon becomes an item.** The bulk preview counted "28 tasks ready" for 25 tasks, and the three date lines were saved as items. The colon rule is in the help text, but it is easy to miss.
17. **Bulk add into a custom list makes items, not To Dos.** Tour → Advance rows have no checkbox, no due date and no Scheduler presence. The item detail has no due-date field and no "make this a To Do" control.
18. **A tag typed in the item detail was not saved.** "advance" was typed and Enter pressed, but the saved row has `tags: []`.
19. **Escape in an Inbox inline edit closes the whole Inbox.**
20. **The "Next Actions" folder appears in the Walk list picker, but a search for "Next Actions" finds nothing.**
21. **The Home "Latest" widget showed "+1 Completed must: restring guitar, call Hedy …"** for a planner chat line that completed nothing.
22. **BIM's numbered quick replies do not work when typed.** Typing "1" on a card got "I didn't find anything to add in that."
23. **A minimized item chip ("Send stage plot and input l…") stays at bottom-left for the whole session.** It survives reloads, screen changes and the phone layout, and covers content.
24. **Console noise for a non-owner account.**
    - `[item-write-source] source unknown` fires on every Docs create, rename and body save, and on Walk saves. It shows as a dev error badge.
    - `chrome-history` and `instagram/summary` return 403 on every load.
    - CORS fails on `127.0.0.1:8787/api/ingest/status` because `x-brain2-user` is not allowed.
    - `ingest/status`, `ingest/pending` and `persist/health` are polled about every second.
25. **Duplicate habits.** Setup flagged one duplicate, but "Drink 8 glasses of water" still sits next to the demo's "Drink water". The Habits BIMBY then has to ask which one every time.

**Environment note.** The dev server reloaded the page about 4 times during the test, probably from file edits in another session. The `confirm()` override and BIM's queue were lost each time. This is not an app bug, but it is a reason to give the queue a Resend button.

## Suggestions for a touring musician

### Fix first (trust and data loss)

1. **The Item Expert and every BIMBY reply may only describe writes that are on its card.** Check the reply text against the proposal before it is shown.
2. **Any capture with a date and time goes on the calendar,** whatever its type. Either the Scheduler reads items that have `attachedDate` and `scheduledTime`, or Quick Add makes them tasks or events. Flights, load-ins and calls are appointments.
3. **Split money lines into one entry per amount.** Use the existing card pattern: "I read 5 money lines: +$800, +$340, +$612, −$68, −$14. Accept?" Add `sold`, `merch`, `door`, `guarantee`, `tips` and `settlement` as earning words.
4. **Debts settle in part.** "paid X $200" checks open debts to X first and lowers the balance. It is not a spend.
5. **The "rest of today" planner obeys the time window the user gives** ("40 minutes before soundcheck") and keeps the `must:` / `important:` / `maybe:` labels.
6. **BIM recall searches every item,** including list items with dates, when asked "when is…" or "what's the confirmation…".

### Build for touring (new shapes, smallest first)

1. **Show day as one card.** "Bellhouse show Sat Dec 5: load-in 4, soundcheck 5:30, doors 7, set 9:30" becomes one event with timed sub-blocks on the Day agenda and the time grid. Fields: venue, city, promoter (a People link), guarantee, door deal, and a setlist doc link.
2. **Tour mode for habits.** A date range or a "tour day" flag. Practice habits pause on their own. Vocal warmup, water and sleep stay on. Use the existing Exemption wand, but by date range. Setup should ask "do your routines change on the road?"
3. **A Settlement BIMBY.** After a show, it asks for the guarantee, the door split and the merch total, then shows net after gas, tolls, per diems and band pay. It keeps a running tour profit and loss. Quarterly tax set-aside (the 25% task) becomes a computed number.
4. **Band ledger.** A per-person balance for per diems and pay ("owes / is owed"), with "pay the band" that clears the balances in one go.
5. **Merch inventory as an Inventory shelf.** Counts by item and size. "sold 4 black M" subtracts. Reorder alerts ("tees M below 10"). It fits the Inventory room, and "Packing" is already listed there as Planned.
6. **Advance checklist template.** A new show makes the standard advance tasks (stage plot, input list, load-in, parking, hospitality, guest list, backline) as To Dos due N days before the show.
7. **Time zones and travel days.** A drive or flight changes the day's zone, and the drive paints the grid from start to end.
8. **Setlists as ordered lists.** The setup list "Setlist ideas" lost its order. A setlist list type with numbered rows, keys, capo and tunings, which a show card can link to.
9. **Voice memo capture.** "Voice memo idea:" was a natural thing to type. A Songwriting inbox that takes an audio file from Quick Add or the phone and keeps it with the song item.
10. **The phone is the tour surface.** On the road, nearly all capture is one-handed. Put Quick Add, BIM and today's show card first on the phone layout.

### Polish

- Quick Add: only treat `Name:` as a list header when the name is already a list, or when the user confirms it. Otherwise the colon is ordinary prose.
- Bulk add: accept `before 12/7` with no colon. Show a per-line preview of what each line becomes (header, date stamp, item).
- Item detail: add due date, time and "make this a To Do" fields. Fix tag saving.
- Inbox Walk: add date and time fields. Keep the date chip that Quick Add parsed (the Walk showed only `07:05` for the flight).
- BIM setup: split habit lines on sentence ends. Split a person's role into its own field and create real People rows. Merge new habits with near-duplicates ("Drink 8 glasses of water" into "Drink water", with a target of 8).
- Day Log: fold setup and command chatter ("add them", "1") into one row, so the hour-by-hour shows the real day.
- Give BIM's "Not answered" lines a Resend key.
- Escape in an inline edit should cancel the edit only.
- Hide Instagram and Chrome-history sources for accounts that do not own them, and stop the 403 calls.
