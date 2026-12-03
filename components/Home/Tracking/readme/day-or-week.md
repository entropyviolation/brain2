<!-- Part of `components/Home/Tracking/README.md`. Its Sections list names every part. -->

## Day or week

The switch above the palette is a way of looking, not a second kind of data: both spans paint the same intervals with the same pens into the same store, and both total them through `lib/tracking-summary.ts`. The choice is kept in `gridSpan` on the tracking store, so the app reopens where you left it, and the date carries across — switch to week and you get the week containing the day you were on. **Infinite scroll** sits next to Day/Week on that same bezel strip (not View settings). It is one continuous looking — time across, day rows with week bands — mutually exclusive with the paged spans.

**A day** is for accuracy: where exactly the afternoon went, down to the minute.

**A week** is for shape and for catching up, which a single column cannot do:

- Seven columns side by side make a routine, a gap, or three unlogged days obvious without remembering anything.
- **Range fill takes days.** Type 9:00–17:00, tick **Mon–Fri**, press once, and five blocks exist. Catching up on a routine is bulk work, and doing it a day at a time is how tracking gets abandoned. The tick defaults to the day you were already on, so a mistyped range costs one day rather than seven — and Cmd/Ctrl-Z reverses the whole fill as one step either way.
- **A stroke belongs to one day.** Dragging diagonally across columns would have to mean "9 to 5 on Tuesday and also on Wednesday", which is never what the gesture was for, so the stroke stays in the column it started in.
- **Cells stop at 15 minutes.** A minute-resolution week is 1440 rows of nothing. Anything finer is a job for the day grid or the block editor — click a date heading and you are in the day view on that date, one click away.
- Each column reports its own **occupancy** under the heading, with a **×** chip below the grid to clear that day in this scope; the week header reports tracked time, coverage, and how many of the seven days have anything on them at all — occupancy of the week, not the sum of overlapping block lengths.

## Attaching scopes to each other

Scopes are independent on purpose — the same hours are *Hugh's House* in Location and *Social* in Activity, and neither owns the other. But logging honestly then meant painting the same afternoon two or three times. The **Also happening** section of the block editor does it from the block you already have open.

Clicking a block shows one row per other scope you can still fill: what it currently says about those exact minutes, and how much of the window it has left blank. **Screen Time**, **iPhone Screen Time**, **iPhone Calls**, and **iPhone Texts** stay off this list until a block already covers the window. When one does, the row is a readout — no Attach, no new detail, no Always rule.

- **Attach** — one click paints the companion across the window. This instance only; no rule is written, because most pairings are one-offs. The BBQ at Hugh's was social; a Tuesday working from his spare room is not.
- **Annotate in place** — the companion's variants are editable right there, so "who was at the party" gets recorded while you are thinking about it rather than after a second trip to the Activity scope. New names can be created inline, as can a whole new pen for a scope that has nothing suitable yet.
- **Make it always** — promotes the pairing to a `PenLink` on the **source** pen, applied on every future stroke of that pen. The rule is one way: Driving always means Location · Transit does not make Transit mean Driving. The other direction is a separate link, written only if you pin it from that pen. Offered only once a pairing exists, so a rule is something you confirm rather than something the app predicts. The row says which way the rule runs.
- **Usual pairings** are suggested from your own history: pens you have actually painted over the same minutes as this one, ranked by how much time they have shared. Nothing is generalized across pens.

One rule governs all of it: **an attachment only fills minutes the other scope left blank.** If you already said you were Working for part of that window, a rule about Location does not get to overwrite it — the companion fills the gaps around it and the disagreement stays visible. Overwriting exists, but only when a human asks for it.

Wiring: `lib/entry-links.ts` (pure — `companionsFor`, `attachCompanion`, `applyPenLinks`, `suggestedCompanions`), `TrackPen.links` for the standing rules, and `paintMinutes` firing them on the stroke that created the block (never reaching back to older ones). An attachment is an ordinary painted block, so every rollup, tag path and habit link keeps working with no knowledge that attaching exists.

## Consistency

`lib/tracking-summary.ts` is the single source of the rollups — occupancy, pen totals at a display depth (`penTotals` / `penTotalsAtDepth` / `childPenTotals`), variant totals, tag totals, longest block, switch counts, and `withPrecision` for dropping assumed blocks. The grid footer, the Activity Log footer, the Day Log summary strip and the Data Tracking tab all call it.

**Tracked** and **% of the day / week** are occupancy: distinct minutes with a pen on them. Derived Sleep is painted without deleting whatever was already there (so a later correction cannot wipe morning Work), which used to make a day read as 30 hours and 128%. Overlapping blocks now count once, the same way the grid draws them. A day cannot exceed 100%. Pen rows still report each pen's own unique minutes, so Sleep and Work sharing an hour appear on both and their shares of occupancy can add up to more than 100% — that is the overlap, not a second clock.

Two ways to split a pen's time, because both questions are real:

- **Split** — every minute counted once; a block with two variants forms its own "Carl + Margaret" slice. Adds to 100%.
- **Reach** — how much time each variant touched at all. Overlaps count for both, so the total can exceed the parent.

## Tags → habits

Tags are the join between Tracking and the Habits tab. One catalog (`TrackTag`) is what the tag library, the habit **Tags** row, and **Auto-fill from Tracking** all edit (`lib/catalog-tag.ts`). Tag a pen ("Do dishes" → *Cleaning*), then in **Habits → edit a habit → Auto-fill from Tracking** link that tag: every minute carrying it — from *any* pen, in *any* scope, whether the tag came from the pen or from that one block — counts toward the habit's goal, with no manual entry. Daily habits take that day's minutes; weekly and monthly Goal / Yes-No habits **sum** tagged minutes across the week or calendar month. Renaming or recoloring a tag here, or on either habit row, updates that same tag. A rename keeps the id, so minute links stay attached. A habit that counts done tasks by this tag’s name follows the new name, and so does an item tag string that used the old normalized name. Two tags folded onto one name keep the survivor’s color and move every id onto it. Creating a tag uses the same `normalizeTag` rule as edit, so `"Deep work"` and `"deep  work"` are one tag. Deleting a tag (`removeTag`) strips the id from pens, entries, habit minute-links, and operation `trackingTagIds`; done-count names (`taggedTaskTag`, item `Task.tags`) stay so the count still matches by name. The two ways of scoring stay separate: one normalized name for the count, many ids for the minutes. Picking a chip on one habit row does not write the other field.

- Minutes are **unioned across scopes** before counting, so a minute tagged in both Activity and Location counts once. The "By tag" total is the exact number the habit receives.
- A block with **secondary pens** unions those pens' standing tags too — youtube + studying spanish feeds both entertainment and study habits from the same minutes. Occupancy still counts the minute once; each pen's total includes the block.
- Because scopes are independent, a zoo trip tagged *Exercise* in **Location** feeds the exercise habit even though the **Activity** scope for those hours says something else entirely. Data → Tracking → **By tag** → click the tag shows which pens, in which scopes, fed it.
- Tracked and manual contributions are stored separately (`trackedValue` / `manualValue` on the completion), so repainting recomputes rather than double-counts, and erasing time withdraws it again.
- Wiring: `lib/tracked-time.ts` (rollups) → `lib/habit-tracking.ts` (link math) → `lib/habit-tracking-sync.ts` (store bridge). `useHabitTrackingSync` runs while this view — or the Habits tab — is mounted.

## Sleep

There is no **Sleep this day** / Fell asleep / Woke up form on Tracking. Sleep is painted on the Time Grid (or typed in the block editor / Morning Review). The night log, derivation, and Data Sleep tab still run from `lib/sleep-store.ts`.

Thursday 1 AM–9 AM is 8 hours on Thursday. Thursday 10 PM plus Friday 5 AM is the next night. Two complete stretches, two night records, no collision.

### The night, not the day (storage)

A night still straddles midnight in storage, so `lib/sleep-log.ts` names it after **the morning you wake into**: the night keyed `2026-09-17` is the one that ended on the 17th. Both ends are then stored as **signed minutes from midnight of that morning**:

| You slept at | Stored as |
|---|---|
| 11:30 PM on the 16th | `sleptMin: -30` (night keyed the 17th) |
| 12:45 AM on the 17th | `sleptMin: 45` (night keyed the 17th) |
| 10:00 PM on the 17th | `sleptMin: -120` (night keyed the 18th) |
| woke 7:00 AM on the 17th | `wokeMin: 420` |

Clocks typed on a calendar day belong to that day (`placeAsleepOnDay` / `placeAwakeOnDay`). Before noon a bedtime lands on this morning's night; from noon on it is tonight, stored on the *next* morning as a negative offset. A wake time always belongs to the morning it was typed on.

Morning Review still uses the noon-pivot parser (`parseBedtime`) against the morning you woke into — that ritual is "last night", not a Tracking-day clock.

One signed number per end and one date per night is what makes the rest simple:

- **Duration is always `wokeMin - sleptMin`** — no midnight branch, no second date to keep in step. Thursday 1–9 AM = 8h; Thursday 10 PM + Friday 5 AM = 7h.
- **Averages are ordinary arithmetic.** Bedtimes cluster around midnight, where a mean of wall-clock times is nonsense (23:50 and 00:10 average to noon). Expressed relative to their own morning, -10 and +10 average to 0. Data needs no circular statistics.
- **A night is one record**, so editing either end can never orphan the other.

### What a logged night produces

`lib/sleep-sync.ts` is the only place a night turns into consequences, all of them idempotent:

- **Painted blocks** on the Sleep pen, split at midnight, stamped `generatedBy: { kind: "sleep", id }`. Re-deriving replaces only blocks bearing that stamp, so hand-painted time is never collected as collateral, and a correction three days later simply lands in the right place. Those minutes may therefore exist twice in the log (Sleep on top of Work); occupancy still counts them once — see [Consistency](day-or-week.md#consistency).
- **A Done row** (`Slept 7h 30m`) with a deterministic id, so the night appears in To-Do Done and Data counts.
- **Habit minutes**, for free — the Sleep pen carries the Sleep tag, so a habit linked to it picks the minutes up through the normal tag path. Nothing sleep-specific exists in the habit code.

A night with only one end recorded derives nothing and waits.

The log and the grid hydrate from separate persist keys. `useSleepSync` therefore paints already-logged nights when a sleep-aware view **mounts**, after both vaults are ready — not only when a night *changes* later. Otherwise Data → Sleep (which reads the log) can show hours the Time Grid never drew.

### Correcting a night from the grid

A derived block is not a read-only artifact. Drag this morning's Sleep block out to 8 AM, split it around the hour you were awake, or delete it, and `reconcileNightFromGrid` reads the night back out of its own blocks and corrects the log — which then re-writes the Done row, the habit minutes and the Data Sleep tab. Dragging the block **is** how you say you got up at 8; before this the edit was quietly reverted the next time anything touched the log, and the tracker and Data disagreed about the same night.

- The block editor says so when you open one, so the consequence is visible before the drag, not after.
- The night's ends are the **outermost** ones, so an hour awake at 3 AM still reads "asleep 11:30, up at 7" — which is what those words mean, and the only thing a one-interval night can hold. The gap itself remains visible on the grid.
- Deleting every block a night produced clears the night. Deleting one half keeps what survives.
- Confidence is left alone: moving a block says nothing about how well the time is remembered, so the *est / certain* toggle stays the user's.
- A log whose nights were never painted — no Sleep pen exists — is never emptied by a grid that was always silent.

A night that began before midnight lands on **two** days. Occupancy still counts only that day's minutes. The block editor on each day's Sleep block shows that day's end.

### Reading a night off the grid

The log holds what you *said*; the grid holds what you *painted*. `lib/sleep-inference.ts` reconciles them so the second one counts too — someone who paints Sleep straight onto the grid, or whose night arrived from an import, is not invisible to the rest of the app.

- Sleep is whatever carries the **Sleep tag**, from any scope, whether the tag sits on the pen or on that one block. A nap painted in Location counts like one painted in Activity.
- A run touching midnight the evening before plus a run starting at midnight is the night, however short either side is. Only one of them exists → only that end is known, and the other stays blank rather than being invented.
- A run that never touches midnight counts only if it sits in the small hours and lasts at least three hours, so a 25-minute morning doze is not filed as a night's sleep.
- Blocks the sleep log itself generated are ignored, or it would read its own output back as evidence.

Inference only ever fills a gap, **per end**: a stated bedtime always beats a painted one, and a logged wake time with no logged bedtime keeps its wake time and borrows the other. Anything borrowed is marked *estimated*, because "I was asleep during these minutes" is a weaker claim than "I fell asleep at 11:30". Morning Review pre-fills a blank field from the grid. Three tracked nights is the floor for claiming a routine exists.

### Estimated or certain

Each end carries its own confidence, reusing the `"estimated" | "definite"` vocabulary already on `HabitTimeEstimate.precision`. A typed time is **estimated** until the user says otherwise, which is the honest default for a number recalled after the fact; its Done row is flagged for confirmation through `lib/estimated-values.ts` — the same machinery the review uses to ask "was this right?". A time read off a clock is marked **certain** and is never questioned again.

### Where else the times are used

| Consumer | What it does with them |
|---|---|
| **Morning Review** | Its two time fields are a view onto this log, not a second copy. Saving writes the night, which is what makes the times count. A blank field opens pre-filled from the grid, so a painted night is confirmed rather than retyped. |
| **`lib/completion-window.ts`** | A completion for a day that is over is assumed half an hour before that night's bedtime, taken from the log, from the grid, or from your median bedtime over the last month — in that order. Only with no sleep evidence at all does it reach the fixed 9 PM day anchor. No window is ever backdated into hours you were asleep. |
| **Settings → Default time of day** | Reports which of those is actually in force, so a setting that has quietly stopped applying cannot masquerade as the answer. |
| **Data → Sleep** | Duration, timing, regularity, extremes and trend — see `components/Analytics/README.md`. Reads logged and painted nights alike, follows edits made to sleep blocks on the grid, and reports naps separately rather than averaging them into "per night". |
