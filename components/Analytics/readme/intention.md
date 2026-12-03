<!-- Part of `components/Analytics/README.md`. Its Sections list names every part. -->

## Intention

_Last mapped: 2026-10-28_

Data is a hugely important tab. The intention is one room for analytics, analysis, data visualization, the library, stats, and annotation.

- **Analytics.** Vast sections, and combined analysis suites, over all data in the vault. What ships is the studio groups in `chrome/analytics-tabs.ts` (Behavior, Time, Accuracy, Meta, Texts, Library, Sources) on one remembered window.
- **View.** A person can look at data that already exists. Searchable spreadsheet-style libraries — a plain, boring data store — are **Planned**. Library views today are catalogs (item types, lists and areas, attributes, tags, stages, weight).
- **Sources.** Add and update outside data, including Instagram, texts, and browser history. Instagram and Browser already ship under Sources. Texts already has a report view.
- **Annotation.** On some screens the job is to clean, annotate, correct, confirm, or otherwise fix the data. That pass is **Planned**. A chart that cannot open its items is still unfinished.

The other rooms write tasks, habits, and tracking. Data reads those stores for the suites. It does not become a second writer of them. Source imports, and a later annotation pass, write the records those screens own. A finding that cannot become a next instrument is unfinished.

## Folders

_Last mapped: 2026-10-28_

The public door stays in this folder. Each studio group has the views it already names. `relations/` was already its own library and stays where it is.

| Folder | Holds |
|--------|--------|
| `behavior/` | Habits, streaks, points, velocity, reflection, to-do pulse, reviews, seasons, overcommit |
| `time/` | Tracking, its composition boards, and the other Time views |
| `accuracy/` | Plan vs reality, calibration, cycle, regret, goals |
| `meta/` | Observatory, cross-section, metrics, correlation, spectrum, summary, research report |
| `library/` | Item types, lists and areas, attributes, tags, stages, weight, graph gaps |
| `atlas/` | Library → Atlas: the whole-vault graph and the schema category (_Last mapped: 2026-11-01_) |
| `sources/` | Instagram, Browser, and Health |
| `chrome/` | Studio index, group catalog, remembered range, lazy view map |
| `studio/` | Chart frame, Open in Lists, studio kit, studio plots |

`hour-day.ts`, `signal-stats.ts`, and `CompletionReviewPlates.tsx` stay beside the door because each one is used by more than one group. `studio-views.test.tsx` stays for the same reason. The shell still loads `analytics-chrome.css` and `analytics-atlas.css` from this folder. `TextsReportView.tsx` stays here because the texts pop-out imports it.
