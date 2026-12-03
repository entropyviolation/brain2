# `lib/today-bimby/` — The Today BIMBY

_Last mapped: 2026-12-01_

A **BIMBY** for one question: "what is overall the plan for today?" Before this, that line went to the `tell` lane, which read it as an event you were telling BIM about. It answered "Planned: What is overall the plan for, December 1 (today)."

Now BIM chat's lane `today` answers it in code, with no model:

1. **The brief** (`brief.ts`, pure). Each block is shown only when it has something:
   - The date and what is special about it: holidays, the first or last day of a month or year, the start of the week, a weekend, the days left in the year in December, and holidays in the next week.
   - The moon: phase, how much is lit, and the days until the next full or new moon (`lib/lunar.ts`).
   - Today's calendar, and events later this week.
   - What you said matters most (last night's ritual), goals in focus, your wake-up note, and this week's and this month's Plan log.
   - The live day plan card if there is one, else today's Plan log.
   - To Do today, numbered, with Required and Prioritized marks. Then overdue and due-this-week deadlines.
   - Plans said in chat today that still have open steps (follow-through).
2. **Questions**, one at a time (`ask.ts`). Only the ones worth asking are asked:
   - which To Do items must happen (by number, name, "all" or "none"; "important: 2");
   - what else is on your mind;
   - anything at a set time (skipped when the calendar has a timed event);
   - start and end of the day;
   - what would make today worth it (skipped when last night said it);
   - energy 0–4;
   - anything you are dreading.

   Answers are free words. Hours said in any answer ("all, and I'm done by 10pm") are taken. "skip" moves on. "make the plan", "that's it", "done" or "stop asking" ends the questions. Only the line right after a Today question is read as its answer. A command (`log: …`) or a later line goes on to the other lanes.
3. **The plan.** The answers become things (`thingsOf`). To Do items keep their task, weighted by your answer or, unasked, by their marks. Things you named are added. Set-time things are musts with the time as a note. A dreaded thing gets resistance 3. They go to the Plan BIMBY's day card through `startDayFromSeeds` (`lib/plan-bimby/day/run.ts`). That card asks its own questions about each must (why, resistance, what if not). It keeps "worth it", energy and dread as remarks. Nothing is written to To Do until the card is filed. Low energy adds one line: the musts go first and the if-time things can go.

When a plan card is already live, the brief shows it and asks only what to add. Changes go through the day lane's words ("also …", "drop …", "until 11pm").

The session is kept in `localStorage` `bimchat-today` for 3 hours, for today only.

## Files

- `types.ts`: `TodaySources`, `TodaySession`, `TodayThing`.
- `brief.ts`: `dateLines`, `moonLine`, `composeBrief`.
- `ask.ts`: `askIntent`, `openSession`, `nextQuestion`, `readAnswer`, `readHours`, `namedTodos`, `thingsOf`, `remarksOf`.
- `gather.ts`: `gatherToday`, which reads the stores. Read only.
- `run.ts`: `tryToday` (the lane body), `useTodaySession`.
- `today.test.ts`.

Test: `npx vitest run --exclude '.claude/**' lib/today-bimby`

## Limits

- Not looked at in the running app. Covered by unit tests and one end-to-end lane test against the real stores.
- Birthdays and Star Lord ritual days are not named yet.
- A must picked by a word that every To Do item shares names none of them. Use the number.

**Planned:** a model pass that reads answers the rules miss ("the first two, and whatever's quick"); Telegram once the hub runs flows; a morning-brief entry point that opens the same session.
