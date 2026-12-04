# Data plan

Build briefs for a later redesign of the analysis studio inside the Data tab (formerly Analytics). They read the inventories in [`docs/archive/analytics-vision/`](../archive/analytics-vision/README.md) and the studio that already ships. This pass writes briefs only. It does not change view math, view ids, or the tab.

_Last mapped: 2026-10-28._ The person’s intention for the tab is wider than this redesign: combined analysis over all vault data, plain spreadsheet libraries for viewing rows, sources such as Instagram, texts, and browser history, and screens that clean, annotate, correct, or confirm the data. That statement lives in [`components/Analytics/README.md`](../../components/Analytics/README.md). These briefs do not absorb that work, and they do not drop it.

The charter is the law: keep every working chart, move and compose freely, and leave a blocked metric as an empty frame. Language readings (sentiment, machine learning, language models, embeddings, word clouds) sit beside classical counts and never write a sentence back as if the person had typed it. Models stay on this machine ([`13-local-readings.md`](13-local-readings.md)).

| File | What it covers |
| --- | --- |
| [`00-charter.md`](00-charter.md) | Laws, the Day landing, empty frames for history that is not stored |
| [`01-preserve.md`](01-preserve.md) | Current view ids (including the `research-report` seed), tests, screenshot ids, and the do-not-regress list |
| [`02-shell.md`](02-shell.md) | New group rail (Day through Library). Old view ids move; they are not deleted |
| [`03-tracking.md`](03-tracking.md) | Minute cube, tags, switches, sun, cycle, clustering, tomorrow-shape |
| [`04-habits.md`](04-habits.md) | Raw, curved, and the 50% blend kept apart; streaks, sources, week-grade forecast |
| [`05-plan.md`](05-plan.md) | Adherence and slip only where both clocks exist; events and free blocks have no outcome |
| [`06-presence.md`](06-presence.md) | Wellbeing lag and estimate share. Check-in rhythm stays blocked |
| [`07-phone.md`](07-phone.md) | Command mix and funnels. Phone-versus-desk only on the stamp allow-list |
| [`08-cross.md`](08-cross.md) | The twelve joins, each with its key and its partial side |
| [`09-day-shape-clock.md`](09-day-shape-clock.md) | New views `day`, `shape`, and `clock`. The `circadian` id stays |
| [`10-language.md`](10-language.md) | `gratitude`, `why`, `why-not`, `plan-prose`, `other-prose`. Reviews and Regret stay |
| [`11-viz.md`](11-viz.md) | New plates use the existing studio kit. The word cloud is the one new picture |
| [`12-waves.md`](12-waves.md) | Later implementation waves, with file owners so agents do not collide |
| [`13-local-readings.md`](13-local-readings.md) | Local-only groupings of stored prose. First: why-it-wasn't-done notes under the Reviews list. No hosted model |

[`12-waves.md`](12-waves.md) is the schedule for the build. Wave A can run in parallel. Wave B is the joins, after the day card. Wave C is forecast and quality.

One seed now ships ahead of that redesign: Meta → **Produce research report** (`research-report`). It reads the current stores and writes findings only where the window has a shape. The new group rail has not shipped.
