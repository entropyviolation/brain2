# `components/Analytics/` — Data studio

_Last mapped: 2026-10-28_

The desk tab is **Data**, formerly Analytics. On a phone (`max-width: 767px`) the studio height follows the content, tables scroll inside the pane, fields are 16px, and drill dialogs are bottom sheets. Desktop chrome is unchanged. The folder and the stored tab id stay `analytics`, so a saved place still opens this room.

## Public door

Other rooms mount `EnhancedAnalytics` (`enhanced-analytics.tsx`). The shell
lazy-loads that export from `app/page.tsx`. Views are interior
(`analytics-views.tsx`). The shell also loads `analytics-chrome.css` from
`app/layout.tsx`.

Data reads the task, habit, and tracking stores for the suites. See **Intention** above for sources and the planned annotation pass.

The remembered window is `useAnalyticsRangeStore` in `analytics-range-store.ts`.
Other rooms do not write it.

The **Data** top-level tab is a light instrument studio over the vault
already captured: tasks, points, habits, tracking scopes, sleep, metrics,
cycle marks, reviews, operations, goals, and the item library. Charts use **recharts**
(themed, including **pies**) plus shared studio primitives (treemap, density,
mosaic, hour×day, ribbon, **phosphor traces**). Non-trivial math lives in pure
`lib/*` helpers plus `cross-section.ts`, `hour-day.ts`, `observatory-findings.ts`,
and `signal-stats.ts` here. No LLM in this studio today. Tasks, habits, and tracking stay in their own stores. Sources → Browser keeps Chrome exports in IndexedDB (`brain2-browser-history`, `lib/browser-history.ts`) and paints Screen Time through `lib/chrome-sessions.ts`. The Brain2 Chrome extension (`extensions/chrome-history`) posts each finished local day to `/api/chrome-history` when this app is on localhost:3000; `hooks/use-chrome-history-inbox.ts` files it. The intention to read task why, why an action was not taken, gratitude, day / week / month plan text, and the other stored prose with sentiment, machine learning, language models, and embeddings — beside the classical counts, and with a word cloud among the pictures — is [`docs/archive/analytics-vision/06-language.md`](../../docs/archive/analytics-vision/06-language.md). Local only. The first grouping of why-it-wasn't-done notes is [`docs/analytics-plan/13-local-readings.md`](../../docs/analytics-plan/13-local-readings.md). That reading is unbuilt. It does not add a store, and it does not write a model sentence back as if the person had typed it. The build that adds it, and that regroups this studio without dropping a view id or its math, is [`docs/analytics-plan/`](../../docs/analytics-plan/README.md). Those briefs are not a change to this tab.

**Product law (this tab only):** keep the `.fm98` **title bar** and **status bar**
so Data still lives in Brain2 next to Lists. Inside them the room is an **esoteric data plate**
(`analytics-atlas.css`, drawn from designrefs 0001–0124; see
[`docs/DESIGN_REFS.md`](../../docs/DESIGN_REFS.md#analytics-atlas-0001-0124)):
_Last mapped: 2026-10-23_ the range bay is a plain paper header with one ink
rule under it (the cobalt plate, field rings and degree ruler were retired
2026-10-23 at the person's ask), holding chrome-rimmed typewriter keys with
steel ball-bearing lamps (the lit lamp is a cool pearl). Groups are steel catalog
drawers; views are index cards with staggered trapezoid tabs, the open one a black
guide tab with its number. Canvases and plot wells are plain cool white paper,
no graph rule. Each `.an-plate` has a double rule and crop marks, and each
`.an-canvas-title` is numbered `FIG. 01`, `FIG. 02`… by a CSS counter. Readouts
are one ruled card. `.an-scope` is a dark graphite well with a cobalt grid and a
white trace. _Last mapped: 2026-10-27._ Type loads with this screen
(`lib/fonts/analytics-type.ts`), not the root layout:
**Bricolage Grotesque** (`--font-an-display`) for titles and values,
**Instrument Sans** (`--font-an-text`) for keys, labels, ticks, prose and
portaled drills, with tabular numbers. The variable classes sit on `.an95`
and are stamped on `<html>` so a portaled drill still sees them. This replaces the pixel faces in this
room only; Home and Lab keep theirs. Section map: [`docs/analytics/INDEX.md`](../../docs/analytics/INDEX.md). No italics. One accent,
cobalt. No yellow, no celestial or astrology motifs (star icons are fine). Data fills (heat hues, pens, item-type colors)
are data and are not re-tinted. The skin is CSS only: same DOM, same `role="tab"`
contract, same classes. Do not restyle Lists, Habits, Plan, Tracking, or
Scheduler to match.

**Always create as many tooltips and provide as many clear instructions as
possible if applicable and needed.** Each view has `ANALYTICS_TAB_HELP` under the
nav; instructional copy sits behind `StudioHelp` (`?`) on titled canvases, plus
native `title` on controls. KPI readouts use `formatCrtNumber` (`lib/crt-number.ts`)
so Points and siblings do not float-print. Groups in the left index are a short
segment control (Views keep their row height). Habits / Observatory lead with
heatmap or cross-section plates before denser tables.

One remembered date range is labeled once (`last 30 days`, 7 / 14 / 90, **or**
an inclusive custom window labeled as `2026-08-01 – 2026-09-21`). **Prev** /
**Next** milled keys shift that same window back or forward by its own length
(calendar week / month / season when those chips set it; otherwise inclusive
day count), with Next clamped so the end never passes today. Interpretive
views show **n** and refuse to treat a thin window as a finding.
Empty charts keep the frame and put one sentence inside it. Clicking a series
opens the underlying items in Lists (`open-in-lists.ts`). Derived numbers stay
`~` / **est.** Interpretive sentences name the subset, the dates, and the share
left out (Wave 13, GS-2 in
[`docs/ScienceandSanityBrain2.md`](../../docs/ScienceandSanityBrain2.md)).
They describe events. The Regret view id stays; the prose does not call the
person regretful.

_Last mapped: 2026-10-23_ **Sources → Instagram feeds the Instagram lists.** Each new report build is written onto the seven Instagram lists in Lists (followers, following, mutuals, no follow-back, fans, pending, blocked) by `lib/instagram-lists-sync.ts`. It runs on its own at start and after a build, and the **Update my lists** key in the bar (desktop) redoes it.

_Last mapped: 2026-10-23_ **Time active feeds iPhone Screen Time.** Each session in the last-month window (the 275 behind the sessions tile) is painted in Tracking → iPhone Screen Time as an estimated **Instagram** block with the note `derived from instagram data`, by `lib/instagram-sessions-sync.ts`. It runs at start, after a build, and from **Update my lists**. Older years are not painted (action-only floors; localStorage room). The session list comes from `analyze.py` (`time_active.sessions_recent`); a build made before that change has none until it is rebuilt.

**Meaning group (planned, not built).** Wave 14 in
[`docs/JungBrain2.md`](../../docs/JungBrain2.md) adds a sixth studio group,
Meaning, with Coincidence, Symbols, and Exceptions. It defaults on and can be
hidden from Settings. Causal groups stay as they are. A series shows an
observed count and an expected-by-chance count. The app never marks a run
meaningful on its own.

**Item Types** is a first-class Data **Library** view. Settings still
**edits** types. Do not move the library out of Data.

_Last mapped: 2026-10-23_ Visualization ideas from Information is Beautiful, per view, are in [`docs/analytics/viz-inspiration.md`](../../docs/analytics/viz-inspiration.md). It is a menu, not a spec.

_Last mapped: 2026-10-30_ **Sources → Health** (`sources/HealthView.tsx`, math in `lib/health-report.ts`) reports the Apple Health data the iPhone import already stored: daily steps, distance, flights, active energy, heart rate, workouts from Activity, and a link to logged sleep. It reads `health-store.ts`, the time-tracking entries, and the sleep log, and writes nothing. Unlike Instagram and Browser it follows the shared date range. Days Health left blank stay out of every mean; weekday, trend, and sleep-link sentences are withheld below their floors (`HEALTH_FLOORS`). The Mac does not read Health, so the view is empty on a desktop that never received the phone's stores. **Planned:** a heart-rate-by-hour plate and sleep stages, which the import does not store yet.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/intention.md`](readme/intention.md) (3 KB): Intention · Folders
- [`readme/files-rows-enhanced-analytics-tsx-instagramv.md`](readme/files-rows-enhanced-analytics-tsx-instagramv.md) (32 KB): Files — rows `enhanced-analytics.tsx` … `InstagramView.tsx`
- [`readme/files-rows-relations-relationslibrary-tsx-li.md`](readme/files-rows-relations-relationslibrary-tsx-li.md) (2 KB): Files — rows `relations/RelationsLibrary.tsx` … `library/library-kit.tsx`
- [`readme/files-shell-loading.md`](readme/files-shell-loading.md) (0 KB): Files — Shell loading
- [`readme/studio-views.md`](readme/studio-views.md) (13 KB): Studio views · Time flow views · Pure libraries · Time context (not built) · Screenshots
- [`readme/instagram.md`](readme/instagram.md) (15 KB): Instagram (Sources) · Instagram: open one account · Browser history (`browser`)
