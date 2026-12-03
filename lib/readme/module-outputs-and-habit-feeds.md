<!-- Part of `lib/README.md`. Its Sections list names every part. -->

## Module outputs and habit feeds (2026-11-07)

_Last mapped: 2026-11-07_

One shape for "a module did something countable", one door, one routing rule. Detail in `components/Home/Habits/README.md` → "Module feeds and the double-click detail view".

| File | Role |
|------|------|
| `module-output.ts` | `ModuleOutput`, `MEASURES` (pages, minutes, count), `normalizeModuleOutput` (refuses, never guesses), `measureFromUnit`, `cleanBookTitle`, `localDayKey`. `timeUnknown` (the day is known, the clock is not; `at` is noon) and `note` (where it came from) ride onto the session (2026-11-30) |
| `module-output-registry.ts` | What each module reports (`speed-read`, `habit-entry`), its aliases, whether it reports time |
| `module-output-apply.ts` | `applyModuleOutput`: find or create the Book, write the day's log Item, add to habit cells, move `pagesRead`. Not an undo step unless asked. `habitIds: []` logs on the Book and adds to no habit (the Habits BIMBY writes its cell itself, module id `habits-bimby`) |
| `habit-feeds.ts` | `habitsForOutput`, `connectFeed` / `disconnectFeed`, `checkConnectFeed` over `WeeklyTask.moduleFeeds` |
| `habit-contributions.ts` | The log Item's record (`attributes.habitContribution`, JSON text), `foldOutput`, `breakdownForCell` |
| `habit-detail-view.ts` | `WeeklyTask.detailView` panels, `resolveDetailPanels`, `validateDetailView` |
| `speed-read-output.ts` | Speed Read's page report; never throws into the reader |
| `module-session.ts` | `sessionBlocks`: a `ModuleSession` (start, end, book, pages) as time blocks with a note, split at midnight |
| `module-session-apply.ts` | `applyModuleSession`: paints a session on every Activity pen with `moduleFeed` for that module; the book is found or created; a repeat replaces its own block |
| `wire-bimby/` | The BIM chat and Tracking BIMBY plan cards that wire the above from a sentence |
| `services/item-mutation-service.ts` | `withoutImpliedActions` holds type/list rules while a writer has already done their work |
