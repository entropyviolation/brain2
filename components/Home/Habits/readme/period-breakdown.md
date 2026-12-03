<!-- Part of `components/Home/Habits/README.md`. Its Sections list names every part. -->

## Period breakdown

The number under each day, week, month, or season is that column’s completion percent: every habit still required, averaged the way the sheet already does (`calculateDayPercentageAV` on Daily, `calculatePeriodColumnPercentage` on the other sheets). Double-click that bottom cell — not the far-right row percent — and a habit window opens, titled with the period (Monday 10/9, the week span, Oct 2026, Fall). The body is the habit titles that make up the percent, and nothing else. Exempt habits stay out, the same way they stay out of the average. **Completed**, **Not yet completed**, and **All** switch the list in one tap; an empty side is one quiet line. Closing writes nothing.

## Span breakdown

The far-right **%** is that habit’s completion across the span on the sheet — the week, or the weeks, months, or seasons. An amount over the target fills the other periods in that span, then the span stops at 100%. One day at seven times a daily goal is 100% for the week even when the other six days are empty. Three times the goal on one day of seven is about 43%, not one capped day divided by seven. A weekly, monthly, or season goal does the same across its columns. A climb period does too: the extra above that period’s target counts toward the span (`incrementalSpanPercentage`), while the cell itself still stops at 100%. Double-click it. The window is titled with the habit and that span. This is a change from a names-only list. A non-binary habit lists each period’s amount beside the day or period name, because that amount is what the span percent is made of. The amount is the same current/target the cell prints (`printedGoalAmounts` for a goal, time, or count; the climb log and that day’s target for a climb), including an amount over the target such as 98.2/70. The numerator is not clamped to the target. A yes/no habit stays the day or period name — done or not done — and does not get a numeric amount. A text note has no current/target, so that row stays the name too. While the span is in progress (this week, this month, or this season), **Running** is through today, or through the last period that has started, and **Total** is the full span. A finished span shows **Total** only. Those two figures stay the sheet’s formulas. The bottom period percents stay their own window. Closing writes nothing.

## Exemption wand

A period that does not apply is **exempt**: it leaves the requirement. It is not a completion.

| Rule | What it does |
|------|----------------|
| Before the habit existed | A day, week, or month that **ends** before the habit existed is exempt on its own. The day is `createdAt` when it was stored; otherwise the `task-{unix ms}` id from add time. The creation day, the week that contains it, and the month that contains it stay required. A seed id such as `task-1` is not a date, so those rows have no automatic waiver. |
| All-nighter block | On a daily habit, **Lift when a log says** (`logExemptions`). An all-nighter is the morning date. `evening-before` lifts the day that led into that night (bedtime). `morning-of` lifts that morning (wake, dream). `undefined` uses the name preset; `[]` means the preset was cleared. Weekly and monthly ignore it. A wand “require” beats the block. The chart uses the same grey hatch, titled for that night or that morning. Morning Review lists the blocks under the checkbox. |
| Wand | Control-panel wand stays metal. Pressed, it is crossed out and every cell becomes a yes/no lamp for “waived.” On = grey, unavailable. Off = the ordinary dark lamp (required). Clicking back to the automatic rule deletes the override. The crossed wand leaves the mode. |
| On the chart | With the wand off, an exempt cell is a grey hatch (`.habit-exempt`, cell `.is-exempt`). It is not a lit completion and not an empty miss. The heatmap square uses the same grey (`.is-exempt`). |
| Day % | Denominator is the habits still required that day. Three habits, one waived → divide by 2. |
| Row % | Denominator is the periods still required. One waived day in the week → divide by 6, and that day is not a hit. A goal’s target shrinks the same way. Amounts over the target still fill the periods that remain, and the row still stops at 100%. A window where nothing is required shows **—**. |
| Grades | A day or period where every habit is exempt is left out of the average (shown as “exempt” on the milled grade sheet). A habit with no required periods in the window is left out of Perfect output. |
| Hide completed | Also hides exempt rows for the focused day / week / month. |
| Still to do | Plan rail, Home day counts, Lists done/total, morning-review habit picks, and friend suggestions treat exempt like unavailable: not remaining, not done. |
| Points and gems | An exempt day pays 0 habit points and does not drop a Willpower gem. Un-waiving restores both from the completion that is still stored. |

## Paused habits

_Last mapped: 2026-11-02_

A habit can be set aside without deleting anything ("water plants" during a three-month residency). Spans live on `WeeklyTask.pauses` as `{ from, to? }` local days, `to` inclusive. Helpers are in `lib/habit-pause.ts`.

| Rule | What it does |
|------|----------------|
| Key | **Pause habit** sits at the very top of the habit form for a saved habit (`habit-form/pause.tsx`). It opens a popup: **Until a date** (the last paused day) or **Indefinitely**. While a span covers today the key reads **Unpause habit**, with "Paused" or "Paused until Mar 3" beside it. The key edits the draft; **Update Habit** saves it. |
| Ending | Nothing runs on a timer. A span whose `to` is past is over, so an until-date pause ends at midnight after that day. **Unpause** closes the span at yesterday. A pause that started today is removed instead, because `to = today` would keep the habit hidden for the rest of the day. Earlier spans stay. |
| Exempt | Every day, week, month, and season that overlaps a span is exempt (`ExemptionKind` `"paused"` in `lib/habit-exemption.ts`). Grades, points, Week grade, Good days, streaks, and the Done log read it like any exemption. Pause beats a stored wand **require**, and a wand click on a paused period stores nothing. |
| Lists | While paused today, the habit leaves every Habits list for every date. `useVisibleHabits` (`lib/use-visible-habits.ts`) filters once where the desk store and the phone page read `tasks`. Export still sends every habit (`allTasks`). |
| Show paused habits | A cockpit switch on the control panel, plate **Paused**, under the wands (`showPausedHabits`, default off). The phone Tools sheet mounts the same panel, so iOS has it too. On, a paused habit shows with its paused span in the exempt hatch. |
| After | The habit returns. Its paused stretch looks exactly like other exempt cells. Stored values inside the span are kept and still show as exempt. |
| Floor and neglect | The daily floor (`dailyHabitsClearFloor`) skips a habit exempt on every day of the week. Neglect auto-priority (`autoPriorityWeight`) stops counting back at a paused period. |

**Planned:** a small "Paused until …" label on the row itself while Show paused habits is on (session B / D own the row styling).

## Cell history

_Last mapped: 2026-11-02_

Every write to a habit cell appends a `HabitCellChange` to `TaskCompletion.changes` (`lib/habit-cell-history.ts`) when the reading moved: the check, the number, or the text, or the missed mark or its reason. A write that changes none of those adds nothing. Only the newest 50 entries stay. Old cells have no history.

| Source | Written by |
|------|----------------|
| `manual-desktop` / `manual-ios` | A person. iOS when the phone shell (`.cogs-mobile-app`) is mounted. This is the default when a write names no source. |
| `wand` | `setHabitExemption` (logged on that period's cell, which may be created for it), and any patch that only sets `missedOpportunity` / `missReason`. |
| `auto-tracking` | `applyTrackedValue` and Tracking coverage. |
| `auto-link` | Sleep / list auto-checks, the daily floor, keyword, list-sent, tagged-count, daily-total and average syncs (`writePeriod` / `writeWeekBook`), BIM ingest, NFC, implied actions. |
| `llm-suggestion` | Passed by the daily habit helper as the last argument of `updateCompletion` and the period writers. |

The phone patch sync sends `pauses`, `shorthandName`, and `changes` as ordinary fields; `lib/vault-guard.js` copies them onto the Mac row.

## Missed opportunity

A period can be marked **definitely not done**. That is not “I have not logged it,” and it is not an exemption. The period still counts in the denominator. Daily, weekly, monthly, and season grids all take the mark.

| Rule | What it does |
|------|----------------|
| Wand | **Missed op wand** sits under Exemption wand. Same metal key. Pressed, it is crossed out. Turning it on turns the exemption wand off, and the reverse. |
| Click | While the wand is on, an eligible cell toggles `TaskCompletion.missedOpportunity`. A cell that is already complete, and a cell that is exempt, are grey and cannot be marked. |
| Stored | Optional boolean on the completion cell. Absence is not marked. The write does not clear `completed` and does not reuse `habitExemptions`. |
| Rocker off | The sheet looks as it does today. A missed-op cell is an ordinary not-done cell. |
| Mask done and missed | A control-bar rocker (`HabitBarRocker`), default off. The stored key stays `hideCompletedAndMissed`. The label used to say Hide Done and Missed; mask is the clearer verb for the same hatch, and renaming the key would have reset saved toggles. On, completed cells, missed-op cells, and a goal whose shown value has reached its goal (30/30) paint with the exemption hatch (`.habit-exempt`). An unmet goal stays a normal field. Rows stay. The missed-op wand is unchanged. **Hide Done** still hides completed rows. |
| Math | Grades, percents, heatmap fill, good days, coverage, streaks, willpower gems, and points do not read the flag. `isHabitGoalMet` and `rawDayCompletionPercent` still treat `completed: false` as not done. |

## Wand view banner

_Last mapped: 2026-10-27_

`HabitWandBanner` is a full-width pinned status lamp (amber `#e6b422` for exemption, rose `#9c2d4a` for missed): `null` paints nothing, exemption reads EXEMPTION WAND VIEW ON, and missed reads MISSED OPPORTUNITY WAND VIEW ON, the full name of the control panel’s Missed op wand. `tracker/habit-wand-mast.tsx` pins it in `.hab-wand-mount`, directly under the control bar and the full width of that bar. It is not inside the scrolling well and not on the control rail. Neither wand passes `null`, and an empty mount takes no height.

## Connections

Daily yes/no habits can check themselves from a log. The blocks live on the habit form (**Connections**), so another habit can be wired the same way. A hand tick still counts.

| Block | What it watches |
|-------|-----------------|
| Sleep clock | Bedtime on a day is the evening that leads into the next morning’s night. Wake is that morning. The habit is met when the logged end is at or before the threshold. Name preset: bedtime (11pm if the name has no hour), or wake plus “before” (9am if the name has no hour). |
| To-do list | How many items on a named list, inside Next Actions, were completed that day. The preset is **complete 1 to-do list item** → 1 done item on the list named “to do”. That block is the template: change the count or the list name to make the same connection on another habit. |

`undefined` uses the name preset. `null` means it was turned off. `sleepCompleted` and `listCompleted` mark the auto check the way tracked time uses `trackedCompleted`.

## Time estimate

A habit records an *amount* ("4 pages"), but it always consumed time, and that
time is what makes its Done row worth anything to the review or to Data. Add/Edit
Habit → **Time estimate** (`WeeklyTask.timeEstimate`) supplies the missing scale:

| Control | Meaning |
|---------|---------|
| Minutes per *unit* | Scales with what was logged. 10 min per page × 4 pages written = 40m — the amount **logged**, not the goal. Goal and Climb habits only. |
| Minutes per completion | A flat length. The only option for Yes/No and Text habits; on a Goal habit it is the fallback when no rate applies. |
| This length is exact, not a guess | `precision: "definite"`. The derived duration is recorded as fact instead of being flagged for confirmation. |
| N/A | `timeEstimateNA`. No minutes are stored. Grades and the plan treat this as no estimate, not as 0 minutes that would still book a block. Unchecking shows the number fields again, with the minutes from this visit. A habit that already has a number stays as it is until you check N/A and save. |

Habits already measured in time (unit `minutes` / `hours`) need no estimate — the
logged value *is* the duration, and it is recorded unflagged. Painted Tracking time
outranks a rate: minutes on the habit's linked tags are observed, and a rate is
only used to top up a hand-logged remainder.

Meeting the goal then writes a Done row carrying the duration **and** a clock
window (`lib/completion-window.ts`): the painted Tracking run when there is one,
otherwise "finished just now" for today, otherwise — for a day already over —
half an hour before that night's bedtime, taken from the sleep log, from sleep
painted on the grid, or from the median bedtime of the last month, and only then
the fixed day anchor (default 9:00 PM). Anything assumed is flagged and shows as
**est.** in Home → To Do → Done, where it can be confirmed or corrected.

## Done task wording

Optional, and closed until you open it on the habit form. The Done line is written by `habitDoneLogLine` in `lib/habit-done-log.ts` when a completion is logged from now on. Rows already on the Done list are not rewritten.

Leave the phrase blank and the line stays the habit name.

`{value}` is the number you actually logged, which can differ from the goal. “read {value} pages” with 7 logged becomes “read 7 pages” even when the goal is 3. A phrase with no `{value}` is used as written. That is the yes/no case: “drank water”.

A text habit can check **Use the text entered**. If the cell says “made jewelery”, the Done line says “made jewelery”. It still counts as that habit; only the displayed wording changes. The link on the Done row stays.

If you log a different number later on a line that already used this phrase, `{value}` follows the new number. A line written before any phrase was set keeps the habit name.
