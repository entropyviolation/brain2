# Data section map

_Last mapped: 2026-10-28_

One line per view so a section can be worked on alone. Read this, then the
view's file and its row in [`components/Analytics/README.md`](../../components/Analytics/README.md).
Do not re-map the whole room.

The person’s intention for the tab — combined analysis over all vault data, plain spreadsheet libraries, sources (Instagram, texts, browser history), and screens that clean, annotate, correct, or confirm — is the **Intention** section of that README. This index is the shipping views.

- Groups and view ids: `components/Analytics/chrome/analytics-tabs.ts`. Help copy per view is `ANALYTICS_TAB_HELP` in the same file.
- View id → component: `components/Analytics/chrome/analytics-views.tsx` (one lazy chunk each).
- Shell: `enhanced-analytics.tsx`, `AnalyticsNav.tsx`, range in `analytics-range.ts` / `analytics-range-store.ts`.
- Shared chart kit: `studio-kit.tsx`, `studio-plots.tsx`, `chart-frame.tsx`, `open-in-lists.ts`.
- Skin: `analytics-chrome.css` (base), `analytics-atlas.css` (look), `analytics-boards.css` (Tracking boards).
- Type: Bricolage Grotesque (`--font-an-display`, titles and values) and Instrument Sans (`--font-an-text`, everything else). Loaded in `app/layout.tsx`.
- Plans that already exist: [`docs/analytics-plan/`](../analytics-plan/README.md) and [`docs/archive/analytics-vision/`](../archive/analytics-vision/README.md). Read the one brief for your area only.

**Out of scope for now:** Texts (`texts-report`) and Instagram (`instagram`). Do not change them. They still inherit the shared shell font and header.

Per-section docs go in this folder as `docs/analytics/<group>-<view>.md` (for example `time-tracking.md`). Link each one from its row below.

## Behavior

| View id | File | Stores read | Data shown |
|---|---|---|---|
| `habits` | `HabitsView.tsx` | habits, points, tasks | Daily habit completion %, per-habit rates, week/month grades, good days, climb (score habits), tracking-linked habits, weekday vs weekend, horizon of daily %. Doc: [`behavior-habits.md`](behavior-habits.md). |
| `streaks` | `StreaksWidget.tsx` | habits, reviews | Current and longest streaks, all-time. Optional week-habit streak. Doc: [`behavior-streaks.md`](behavior-streaks.md). |
| `points` | `PointsView.tsx` | points, habits, goals | Daily points by source (habit / bonus / task), cumulative, top earners, points ledger. Doc: [`behavior-points.md`](behavior-points.md). |
| `velocity` | `VelocityView.tsx` | tasks, points | Completions and points per day, median cycle time, reward scatter. Doc: [`behavior-velocity.md`](behavior-velocity.md). |
| `reflection` | `ReflectionView.tsx` + `CompletionReviewPlates.tsx` | tasks, goals | Completion reviews: satisfaction, resistance, focus, distraction, review points, time certainty, expected vs actual difficulty, feelings, reflect notes. [Doc](behavior-reflection.md) |
| `todo-pulse` | `TodoPulseView.tsx` | tasks, reviews | Morning walkthrough: tier, expected duration, points, day importance, resistance readings, day excitement. [Doc](behavior-todo-pulse.md) |
| `reviews` | `ReviewsView.tsx`, `PeriodArcReading.tsx` | reviews, habits, tasks | Morning and period reviews, gratitude, plans, blocked-reason mosaic, why-it-didn't notes. [Doc](behavior-reviews.md) |
| `seasons` | `SeasonsView.tsx` | tasks, points, reviews, goals | Calendar quarters this year and last: completions, points, rituals, season goals. [Doc](behavior-seasons.md) |
| `overcommit` | `OvercommitmentView.tsx` | tasks | Day-pushes and logged minutes. [Doc](behavior-overcommit.md) |

## Time

| View id | File | Stores read | Data shown |
|---|---|---|---|
| `tracking` | `TrackingAnalytics.tsx` + boards (`AverageDayBoard`, `PeriodFilmstrip`, `GrainStrips`, `TagTrendBoard`, `PeriodDeltaTable`, `BlockSearch`, `TrackingContextPlates`) | tracking, tasks | Pen minutes by scope and depth, composition donut, filmstrip, day/week strips, average day, tags, up/down vs previous window, hour × day, block-length violin, by level, company headcount, sized squares, pace, before \| now mirror, day edges, block-length cut. Biggest section. Docs: [`time-tracking.md`](time-tracking.md). |
| `sleep` | `SleepAnalytics.tsx` | sleep, tracking, sun times, settings | Nightly duration and bedtime, estimated vs logged, CV, ridgelines, against the sun, all-nighters. Doc: [`time-sleep.md`](time-sleep.md). |
| `screentime` | `ScreenTimeView.tsx` | tracking | ActivityWatch Screen Time scope: active vs AFK, alignment with Activity, last sync. Doc: [`time-screentime.md`](time-screentime.md). |
| `circadian` | `CircadianView.tsx` | tracking | Hour × day occupancy, weekday cycle plot. Doc: [`time-circadian.md`](time-circadian.md). |
| `places` | `PlacesView.tsx` | tracking | Location pens as time-at-place, named GPS pins. Doc: [`time-places.md`](time-places.md). |
| `people` | `PeopleView.tsx` | tracking | Time with each person, change vs previous window, rhythm, drifting, headcount. Doc: [`time-people.md`](time-people.md). |
| `mood-field` | `MoodFieldView.tsx` | tracking, metrics | Painted mood names, mood readings, joy / suffering / alignment beside them. Doc: [`time-mood-field.md`](time-mood-field.md). |
| `diversity` | `DiversityView.tsx` | tracking | Shannon entropy of pens per day, Gini, weekday vs weekend. Doc: [`time-diversity.md`](time-diversity.md). |
| `transitions` | `TransitionsView.tsx` | tracking | Markov matrix of pen switches, landing vs leaving, return loops, alluvial. [doc](time-transitions.md) |
| `context-switch` | `ContextSwitchHeatmap.tsx` | tracking, tasks | Pen switches by day, rate clock by hour, weekday profile. [doc](time-context-switch.md) |
| `text-events` | `TextPipelineView.tsx` (`TextEventsView`) | tracking | Phone text-pipeline instants (log:, triggers, switch markers) by day, unit grid. Not the Texts report. [doc](time-text-pipeline.md) |
| `text-spans` | `TextPipelineView.tsx` (`TextSpansView`) | tracking | Text-pipeline currently / stopped / switched intervals, era bars. Not the Texts report. [doc](time-text-pipeline.md) |
| `log` | `LogEventsView.tsx` | tracking | Logged instants: food, drink, drug, intake, event phrases; by day and kind; clock certainty; rhythm by kind. [doc](time-log.md) |
| `cycle-phase` | `CyclePhaseView.tsx`, `cycle-phase-concealed.tsx` | cycle marks, habits, metrics, points, regret, sleep, tasks, tracking | Menstrual phase labels from bleed and ovulation marks, every joined series by phase. Hidden until Show cycle. Doc: [`time-cycle-phase.md`](time-cycle-phase.md). |
| `operations` | `OperationsAnalytics.tsx` | tasks, reviews | Operation items: stage/category mosaic, work vs neglect from time logs, untouched ranking, debrief quadrant. [doc](time-operations.md) |

## Accuracy

| View id | File | Stores read | Data shown |
|---|---|---|---|
| `plan` | `PlanVsReality.tsx` | tasks, events, points | Planned minutes (tasks + calendar) vs actual, capacity vs waking window. Doc: [`accuracy-plan.md`](accuracy-plan.md). |
| `calibration` | `CalibrationView.tsx` | tasks | Estimate vs actual duration, PERT bands. Doc: [`accuracy-calibration.md`](accuracy-calibration.md). |
| `cycle` | `CycleView.tsx` | tasks | Push counts, open-item age survival and beeswarm, estimate confirmation. Doc: [`accuracy-cycle.md`](accuracy-cycle.md). |
| `regret` | `RegretView.tsx` | regret, tasks | Accrued cost of important items past due. Doc: [`accuracy-regret.md`](accuracy-regret.md). |
| `goals` | `GoalsAnalytics.tsx` + `CompletionReviewPlates.tsx` | goals, tasks | Objective contribution, neglected goals, where hard or joyful work went. Doc: [`accuracy-goals.md`](accuracy-goals.md). |

## Meta

_Last mapped: 2026-10-23_ Meta views share `meta-math.ts`, `meta-plots.tsx` and `analytics-meta.css`.

| View id | File | Stores read | Data shown |
|---|---|---|---|
| [`observatory`](meta-observatory.md) | `Observatory.tsx`, `observatory-findings.ts` | habits, metrics, points, sleep, tasks, tracking | Pearson r findings on joined days. |
| [`cross-section`](meta-cross-section.md) | `CrossSection.tsx`, `cross-section.ts` | goals, habits, metrics, points, regret, sleep, tasks, tracking | Linked day-by-day density strips for every series. |
| [`metrics`](meta-metrics.md) | `MetricsTrends.tsx` | metrics | Five wellbeing series: joy, suffering, alignment, self satisfaction, situational satisfaction. |
| [`correlation`](meta-correlation.md) | `CorrelationExplorer.tsx` | habits, metrics, points, sleep, tracking | Pairwise Pearson matrix, scatter per cell. |
| [`spectrum`](meta-spectrum.md) | `SpectrumView.tsx` | habits, sleep, tracking | Autocorrelation, DFT periodogram, sleep CV. |
| [`research-report`](meta-research-report.md) | `ResearchReportView.tsx`, `research-report.ts` | events, habits, metrics, reviews, sleep, tasks, tracking | Plain-language rundown of the window, sections gated by floors. |

## Library

_Last mapped: 2026-10-23._ Shared Library plates: `library-kit.tsx`, math `library-stats.ts`, skin `library-views.css`.

| View id | File | Stores read | Data shown |
|---|---|---|---|
| `item-types` | `ItemTypesLibrary.tsx`, `relations/` | item types, tasks | Item types by count, evenness, schema coverage, type detail; relations with search, family strip, folding, rules. Doc: [`library-item-types.md`](library-item-types.md). |
| `lists-areas` | `ListsAreasView.tsx` | tasks | Lists by size, rate or area (sized squares), Gini/HHI, sortable ledger. Doc: [`library-lists-areas.md`](library-lists-areas.md). |
| `attributes` | `AttributesView.tsx` | item types, tasks | Attribute tile table with fill rate, numeric summary, bins. Doc: [`library-attributes.md`](library-attributes.md). |
| `tags` | `LibraryCuts.tsx` (`TagsView`) | tasks | Tag areas, search and min slider, UpSet, tag pairs with Jaccard and lift. Doc: [`library-tags.md`](library-tags.md). |
| `stages` | `LibraryCuts.tsx` (`StagesView`) | tasks | Stage buckets, step heights, median age per stage. Doc: [`library-stages.md`](library-stages.md). |
| `weight` | `LibraryCuts.tsx` (`WeightView`) | tasks | Importance, load, entropy; importance × load quadrant, Spearman ρ. Doc: [`library-weight.md`](library-weight.md). |

## Out of scope

| View id | Group | File |
|---|---|---|
| `texts-report` | Texts | `TextsReportView.tsx` |
| `instagram` | Sources | `InstagramView.tsx`, `instagram-view.css` |

## Every data type that flows into Data

Tasks and items: status, stage, list, area, item type, tags, importance, cognitive load, entropy, tier, due and scheduled dates, day-pushes, estimates (single and three-point), actual duration, time logs, start and completion stamps, cycle time, completion reviews (satisfaction, resistance, focus, distraction, expected vs actual difficulty, feelings, reflect notes, review points, time certainty), morning walkthrough fields (expected duration, day importance, resistance readings, day excitement), why-not and blocked reasons, operations (stage, category, neglect), goal and objective links.

Habits: daily completion, per-habit rate, exempt periods, week and month grades, good days, score habits (climb), tracking links, streaks.

Points: awards by source (habit, bonus, task), ledger, cumulative totals.

Goals: goals and objectives by period (including season), contribution, neglect.

Time tracking: blocks by scope (Activity, Company, Social, Location, Mood, Screen Time and others), pens and pen hierarchy depth, secondary pens, counts-as chains, action formats, notes, projects, tags, assumed vs logged, untracked gaps, instants (intake food / drink / drug, event phrases), clock certainty, people and headcount, places and GPS pins, mood names and readings, text-pipeline events and spans, ActivityWatch screen time.

Sleep: nights, bedtime, wake, duration, estimated vs logged, all-nighters, sunrise and sunset.

Wellbeing metrics: joy, suffering, alignment, self satisfaction, situational satisfaction.

Cycle: bleed days, spotting, ovulation marks, derived phases.

Regret: accrued cost of important overdue items.

Reviews and rituals: morning reviews (affirmations, priorities, plan, circumstances, best day, gratitude), week / month / season / year reflections, inspiration photos.

Calendar: planned events and planned minutes, waking window.

Library: item types and schemas, attributes, relations and rules, lists and areas.

Derived math already in place: Shannon entropy, Gini, HHI, Markov transitions, Pearson r, autocorrelation, DFT periodogram, coefficient of variation, Gaussian KDE ridgelines, survival of open items, period deltas.

Out of scope sources: iMessage and SMS (Texts report), Instagram export.
