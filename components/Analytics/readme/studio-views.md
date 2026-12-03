<!-- Part of `components/Analytics/README.md`. Its Sections list names every part. -->

## Studio views

The range chips sit under the title (7 / 14 / 30 / 90 plus **Custom** from–to
or this week / this month / **This season**, plus **Prev** / **Next** period
keys). The **studio index** holds groups; views of
the selected group sit beneath (`role="tab"`). Default view remains **Habits**.
**Tasks completed** includes habit Done logs (`loggedAction` from
`lib/habit-done-log.ts`) as well as Tasks, counted inside the window.

| Group | View | Data source | Contents |
|-------|------|-------------|----------|
| **Behavior** | **Habits** | `habits-store` | Density calendar, sorted bars, week/month grade, Good days, climb, tracking-linked vs manual, horizon of daily %, weekday/weekend slope. |
| | **Streaks** | habits, reviews | Current + longest; not clipped. Not merged with Home. |
| | **Points** | `points-store` | Stacked source split + cumulative; top earners jump to Lists. |
| | **Velocity** | tasks, points | Completions, median cycle time, reward vs minutes. |
| | **Reflection** | completion reviews | Legacy 1–10 trajectory (missing scores skipped) + queue. Plates for review points (3 + 0.1 per word), exact vs estimated vs unknown time, and the same three counts for starts (unknown is not a time), expected vs actual difficulty, feelings (satisfaction and distraction included), later `reflectNotes`, and which goals or objectives held the hard or joyful work. Prompt history shows each note. |
| | **Reviews** | `reviews-store` | Blocked-reason mosaic + expandable text. Quarter cards use the season label. |
| | **Seasons** | tasks, points, reviews, goals | This year and last year by calendar quarter (Spring / Summer / Fall / Winter), plus a climate rollup and season goals. Not clipped to the shared window. |
| | **Overcommit** | `daysPushed` + `timeLogs` | Sentence + n; week/month pushes noted. Not a nanny. |
| **Time** | **Tracking** | `time-tracking-store` | Centered controls; **Find blocks** (jump or show matches); facts; composition (donut + ranked rows + period filmstrip + day/week color strips **above** average-day All/Mon–Sun + tags + week/month tag bars); up/down compact white-well table vs previous window (`previousAnalyticsWindow`, same match set when a search filter is on); hour×day; weekday/weekend + hour×pen; violin. Pen drill: one SplitBar (name · dur · %); crisp `an-drill` / `an-popup` titles. Untracked drills to gap list → Log activity; painted blocks → `entry-dialog.tsx`. |
| | **Sleep** | `sleep-store` + tracking | Duration, timing, 6pm→noon strip; `~` / **est.**; duration CV + lag-1; weekday ridgelines. |
| | **Screen Time** | Screen Time scope + ActivityWatch prefs | Active vs untracked; top apps/categories; last-sync; alignment vs Activity occupancy. Empty: AW only records from when watchers run. |
| | **Circadian** | tracking | Hour × day occupancy + Cleveland weekday cycle. Missing hours are 0, not occupancy. |
| | **Places** | Location scope | Time-at-pen mosaic. No lat/lng — not a map. |
| | **Mood field** | Mood pens + `moodReading` + metrics | Any name in the mosaic. Same word, the water, and marks (with n) read only opened stretches. Wellbeing metrics stay separate. |
| | **Diversity** | tracking | Shannon entropy of pens/day, Gini of allocation, weekday vs weekend. |
| | **Transitions** | tracking | Markov P(to \| from) among pen switches + alluvial of counts. |
| | **Context Switch** | tracking | Switch density + hour-of-day; Open in Lists for time-logged items. |
| | **Text events** | tracking (`generatedBy.text` instants) | Discrete phone events + switch markers; counts by day; always from text pipeline. |
| | **Text spans** | tracking (`generatedBy.text` intervals) | currently / stopped / switched durations + switch count; always from text pipeline. Habit duration spans (`kw:`) are not included. |
| | **Log** | Tracking log instants + cycle marks | Counts by day and by kind (`intake.food`, `intake.drink`, `intake.drug`, bare `intake`, or a slug such as left room). Exact and estimated clocks scatter; unknown clocks are a count, not a plotted minute. Phase strip uses `phaseForDate` over the window — labeled from bleed days and ovulation marks, not a medical prediction. Spotting does not change the phase. The strip reads stored marks; the Tracking log cycle well is the one that stays hidden until Enable cycle tracking is on. The kind filter matches that kind string. |
| | **Cycle phase** | cycle marks + dated series | Days in the shared window by the phase `assessCycleDay` shows. A bleed or ovulation mark stays marked. A day with no ovulation in that cycle may be estimated, and that count sits beside the marked count. Means and medians use marked days, with n, for sleep, the five wellbeing metrics, mood marks that were set (energy and the other 1–10 ranks), food / drink / drug / unclassed intake logs, Screen Time and iPhone Screen Time minutes, Activity minutes, tasks completed, habit % on days with a habit log, points, and regret. An estimated split, when the window has one, is labeled estimated and keeps n; a thin estimated sample is not a finding. `basisNote` states what the guess rests on and that it is not a diagnosis. A series with nothing in the window is omitted. Unknown days stay. A silent log day counts as 0 logs; a missing sleep night or metric reading stays out. Spotting does not set a phase. Marks before the window still label days inside it. Accuracy → **Cycle** stays stall and pushes. While Enable cycle tracking is on and `cycleDetailsOpen` is false, this view is a concealed line and **Show cycle**. |
| | **Operations** | operation items + operation reviews | Stage/category mosaic + work vs neglect, plus an after-action debrief for reports in the shared window: mean execution, planning, and morale; sum and mean of stored `hoursLogged`; summary, what worked, what failed, and lessons. |
| **Accuracy** | **Plan vs Reality** | plan, events, capacity, sleep | Ribbon + events as planned minutes + waking capacity. Grain includes Season (`YYYY-Qn`). |
| | **Calibration** | tasks | Sentence + n; type/list when floor clears; PERT when present. |
| | **Cycle** | pushes, estimates | Stall distribution + confirmation rate + survival + age beeswarm of open important items. |
| | **Regret** | `regret-store` | Accrued / outstanding. Rows are local `YYYY-MM-DD`, same as the Data window. An old evening UTC key can still sit on the next civil day. |
| | **Goals** | `goals-store` | Progress, neglected, contributing completions, and the hard / joyful texture of linked work. |
| **Meta** | **Observatory** | aligned series | Pearson findings + Cross-section (includes Activity vs Screen Time occupancy). Thin overlap withheld. |
| | **Cross-section** | many stores | Linked density; extra series: mood, joy, switches, places, goals, Screen Time. |
| | **Metrics** | `metrics-store` | All five small-multiples + **Log {name}**. |
| | **Correlation** | metrics + aligned series | Pairwise matrix; click → scatter. Not a chart builder. |
| | **Spectrum** | habits + sleep | Autocorr, naive DFT periodogram, sleep CV. |
| | **Produce research report** | habits, tracking, sleep, metrics, plan, reviews | Rundown of this window. A plate appears only when the live rows show a shape (habit day vs median, streak, raw vs week grade, tracking coverage, sleep, one wellbeing move, planned vs tracked minutes, a text-pipeline stamp, gratitude, why / blocked-reason counts). Empty series stay in “Left out because”. Copy rundown is plain text. |
| **Library** | **Item Types** | `item-type-store` | Browse / sort / count / drill. |
| | **Lists & areas** | lists | **Size by items** (area ∝ n) or completion rate. HHI of item counts. |
| | **Attributes** | type/list schemas | Fixed histograms. |
| | **Tags** | `Task.tags` | Treemap of free-form tags + UpSet of exact combinations. |
| | **Stages** | `Task.stage` | Inbox / clarified / scheduled / completed / list. |
| | **Weight** | importance, load, entropy | Distributions; missing stays missing. |

Interpretive views hide or watermark the finding when n is below `SAMPLE_FLOORS`.
Observatory findings with n below 7 are watermarked. Cross-section is a display:
missing nights stay blank; empty rows say so.

### Texts

_Last mapped: 2026-10-22_

Group **Texts**, view **Report** (`TextsReportView.tsx`). It frames the texts report drawn by `scripts/texts-analysis/` and served on loopback by `electron/texts-report.js`. The report keeps its own look on purpose: the studio skin does not apply inside the frame (the owner, 2026-10-22). The view adds only a title, the last update, and **Update now**. _2026-11-02:_ a failed update shows why in place of the date (`textsErrorSentence`); a refused `chat.db` read asks for Full Disk Access. It does not use the shared window. It refreshes daily after 04:00. The web build shows a sentence instead. Renderer bridge: `lib/texts-report.ts`. _Last mapped: 2026-10-23:_ the view also posts People I Know into the frame and takes link, unlink and open-person requests from it (own frame and origin only, `readReportRequest`), so a relationship page can link its chat to a Person. _2026-10-23:_ it also creates a Person from a chat (`create-person`), keeps the frame's person cards for Person → View text analytics (`writeTextsIndex`), opens a card on request, and reloads when the frame starts an update. **Open in window** shows the view alone at `/popout/?view=texts` (`app/popout/page.tsx`; `electron/main.js` allows only that view name). _2026-10-23:_ in the main window the frame sends its sections (`sections`, `section`) and hides its own nav. `AnalyticsNav` lists them under **Sections** below Views (`lib/texts-report-nav.ts`, `.an-section-bar` in `analytics-atlas.css`); a click sends `goto`. The pop-out keeps the report's nav. Week and month comparisons, notes, and on-demand AI reads are **Planned** in [`docs/TEXTS_ANALYTICS_PLAN.md`](../../../docs/TEXTS_ANALYTICS_PLAN.md).

## Time flow views

_Last mapped: 2026-10-23_

Transitions, Context switch, Text events, Text spans, Log and Operations share
`time/time-flow-stats.ts` (pure math, tested in `time-flow-stats.test.ts`) and
`time/time-flow.css` (folds, signed bars, unit grid, era bars, SVG plates). Each view
has its own doc: `docs/analytics/time-transitions.md`, `time-context-switch.md`,
`time-text-pipeline.md`, `time-log.md`, `time-operations.md`. Read the one you need.

The six roots carry `tf-view`. Its children do not shrink. Without that, a readout row or matrix (they set `overflow`) collapsed to 0px in the flex column. Checked in a browser on 2026-10-25.

## Pure libraries

- `lib/tracking-summary.ts` — occupancy (`uniqueMinutes`: overlapping blocks count
  once, so coverage cannot exceed 100%), pen totals at a display depth, child
  drill, variant split/reach, tag totals, `tagWeekTrend`, `withPrecision`.
  `tag-trends.ts` here adds the month buckets with the same union.
- `lib/plan-vs-reality.ts` — variance/alignment scoring; `recentPeriodKeys`.
- `components/Home/Plan/plan-capacity.ts` — planned vs waking window (labeled `~`
  when sleep is inferred).
- `lib/calibration.ts` — estimate accuracy, ±10% accurate band.
- `lib/streaks.ts` / `lib/habit-week-streaks.ts` — current/longest runs.
- `lib/sleep-log.ts` / `lib/sleep-inference.ts` — nightly model + `resolveNights`.
- `lib/metrics.ts` — classical stats (Pearson r, trend, change-points, Shannon
  entropy, Gini, HHI, autocorrelation, periodogram, CV, survival).
- `components/Analytics/studio/studio-plot-stats.ts` — KDE, histogram, horizon bands,
  beeswarm, alluvial layout, UpSet intersections, weekday ridges.
- `lib/overcommitment.ts` — day-push reconstruction + logged minutes.
- `lib/regret-store.ts` — accrued cost of important overdue items. Rows are local `YYYY-MM-DD`, same as the Data window. An old evening UTC key can still sit on the next civil day.
- `lib/operations.ts` — `buildHeatmap` for operations minutes.
- `lib/graph/atlas-layout.ts` — _Last mapped: 2026-11-01._ Atlas placement.
  Caps by degree (`capByDegree`, ties by id, a focused node always kept), then
  one seeded `forceishLayout` (`lib/graph-layout.ts`) with fixed passes, or one
  cell per community packed in rows. `hopsFrom` gives the 1–2 hop focus.
  Pairwise repulsion; Barnes-Hut is not needed under about 2k nodes.
- `lib/habit-accomplishment.ts` — Good days.
- `lib/incremental-habits.ts` — climb targets (not re-derived here).
- Habit % from `calculateDayPercentageAV` (`lib/calculations.ts`).

## Time context (not built)

“Only time at home”, “alone vs with Carl”, and the other life-context slices
are specified in [`docs/time-context-vision.md`](../../../docs/time-context-vision.md).
They are not in the product. Find blocks is a word search over stored blocks.
It is not a context slice. A later slice should be a predicate over `TimeEntry`
and then the same measures (`totalsFor`, filmstrip, circadian, deltas) — not a
second clock.

## Screenshots

`scripts/capture-screenshots.mjs` (`captureAnalytics`) clicks the **group** tab
then the **view** tab (`role="tab"`). Manifest chrome is `ANALYTICS_CHROME` in
`scripts/screenshot-manifest.mjs`. Recapture `docs/screenshots/07-analytics*` with
`BRAIN2_FRESH=0` on a loaded vault so empty theater is not product truth. Do not run
a full-repo screenshot pass while other tabs are in flight.
