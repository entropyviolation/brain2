<!-- Part of `components/Reviews/README.md`. Its Sections list names every part. -->

## Morning review ritual (HM2) — detail

_Last mapped: 2026-10-27_

The desktop dialog walks one question at a time (`RitualStepper`). The step bodies live in `components/Reviews/morning/`: Last night, Affirmations, Undone from yesterday, To do for today, Week and month, Due within a week, Overdue, Daily habit priorities, Go through to do list, Day plan, Circumstances, Best day ever, Gratitude. Moving to another step writes progress the same way **Save progress** does, so new to-do lines join the list before the walk. The step is kept per day in `localStorage` (`brain2-morning-step:{day}`). With nothing kept, a partial review opens at its `resumeStep`. **Finish** on the last step is **Save Morning Review**. Callers still import `@/components/Reviews/MorningReview`.

_Last mapped: 2026-12-03_ **Last night:** All nighter is one checkbox with the word only. No exemption notes or habit list (the exemption still applies). **Header:** the day arrows are the same `<` `>` keycaps (`.rk-cap.is-arrow`) as the transport. On a phone the caption is one row: lamp, **Morning**, `‹ Tue 1 Dec ›`, ×. The lamp shows the save state (unlit, half for in progress, lit for saved). Top and bottom arrows are both 46px wide there. **Keycaps:** every button in the rite is a keycap, including Affirmations (Speak them, Shuffle, Edit the list) and the Speak them dialog. Close, Save progress and Submit stay on the phone. Styles: end of `ritual-steps.css`.

- **Affirmations:** **Shuffle** draws five new lines from the list (not the five on screen when the list is big enough). **Edit the list** saves the draft, closes, and opens Lists on the Affirmations list. **Speak them** is built in `morning/AffirmationsStep.tsx` and opens `AffirmationsDialog` from `morning/MorningReviewDialog.tsx` (the dialog stays outside the step). _Last mapped: 2026-10-16_ Each plaque has a **✓** key that logs a recitation for the ritual's day (`lib/affirmation-log-store.ts`, source `ritual`); it shows the count once said, and Alt-click undoes one. **Speak them** (`AffirmationsDialog`, `dayKey` prop) logs each line as `speak` when you move past it. The Home **Affirmation** widget reads the same log.
- **Go through to do list:** a blank field shows the stored value greyed as its placeholder; typing replaces it. Grey italic is stored earlier, blue is logged today (that day's `dayRatings`, or a resistance reading from today), green is changing now, with **keep {value}** to drop the change. Importance and excitement fall back to the latest earlier day. A save clears the applied walk fields so a second save cannot log the same resistance reading twice; Skip stays.
- **Undone from yesterday:** _Last mapped: 2026-12-03_ (`morning/YesterdayStep.tsx`). The day before the morning's day, read from the Undone ledger (`unfinishedTasksForRitual(tasks, "day", yesterday)`), so work midnight already rolled onto today still shows. Each row: **Today** is the night ritual's push (`ritualPushPatch`): yesterday's placement is marked pushed and the task lands on the next open day, which is today. **Missed** is `markMissedOpportunity`. A row's state comes from the task (pushed placement, missed, done), and rows seen this session stay in place after an action. Click a row to open the item. The lamp lights when every row is handled or the step was visited. Nothing is stored on the review. It sits before To do for today, so brought-in work is on that list. **Planned:** the same step in Telegram `gm` and the phone morning.
- **Gratitude** and new to-do lines: Enter moves to the next line (adding one, up to 10 for gratitude) and leaves the text where it was. _Last mapped: 2026-12-03_ In the iPhone app the keycap deck (`html.m-keyboard-open`) counts as the keyboard: the lines get `data-typing`, the step chrome folds, and the ritual sheet stands above the deck instead of under it (`ritual-steps.css`). A line field takes no intrinsic width, so the remove key stays inside the card.

`MorningReviewDialog` captures:

1. **All nighter** checkbox (skip sleep clocks) or fell-asleep / wake / dream
2. **Five affirmations** from Lists → `affirmations`
3. **To do for today** — add lines and/or `rm 1 3`, then `CommitmentMarkList` for **Required — must be done today** and **3–5 highest priorities** (those ids become `todoMarks` on save)
4. **Daily habit priorities** — 1–3
5. **Go through to do list** — six-slot walk
6. **Plaintext day plan**
7. **Circumstances** — must-not / events / excitement (required tasks are asked with the to-do list)
8. **Best day ever**
9. **10 gratitude**

`completed: false` = in progress; `true` = full submit. Older saves without the
flag still count as done when populated. Closing the dialog saves the draft the
same way **Save progress** does, and does not mark the morning done. The top of
the dialog shows the previous night's wake-up reminder, then what matters most,
when those were written. Over Telegram, Live Location updates
are ignored until the ritual ends; the same share resumes on the next edit.
The text walk keeps every step above and adds the previous night's carry on
the opening prompt. Required items are a line of only comma-separated numbers
(`1,8` or `1, 8`); a line with any other text is a new to-do, not a split.
On the six-slot walk, importance, resistance, and excitement are 0–10 and may
be decimals (`- 90 200 6.5 3.5 9`). A line that fails stays on that same item.
`SKIP` leaves one item. `SKIP ALL` leaves the rest and continues at the day plan.
