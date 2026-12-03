<!-- Part of `lib/README.md`. Its Sections list names every part. -->

## Pure helpers (no store)

### Planning, objectives & analytics helpers (Brain2)

Pure, unit-tested computation behind the Data, Scheduler, and Objectives
views. All take plain data in / return plain data out (no store, no LLM).

| File | Purpose | Spec |
|------|---------|------|
| `objectives.ts` | Objectives & Goals helpers: period keys (`periodKeyFor`), objective prioritization (`isObjectivePrioritized`/`prioritizedObjectives`, `MAX_PRIORITIES_PER_PERIOD`), goal progress (`goalProgressFraction`/`goalProgressPercent`), and "direction in life" coverage (neglected goals, days serving no goal) derived on read from each task's contribution fields/typed links. | §10 |
| `plan-vs-reality.ts` | Compares a period's **prospective** plan (plan-text + scheduled tasks + points) against **retrospective** task actuals across tasks/time/points dimensions, rolled into an "intention → outcome" variance score (0–100). Grain is day, week, month, or season (`quarter`). Not Time Grid occupancy. See [`docs/TEMPORAL_POLARITY.md`](../../docs/TEMPORAL_POLARITY.md). | §33 |
| `calibration.ts` | Estimate-vs-actual calibration over completed tasks: per-task points (ratio, signed error %), aggregate bias/under-over rates with a plain-language insight, ratio-bucket histogram, and per-period median-ratio trend. | §26/§29 |
| `critical-path.ts` | Dependency-free CPM + PERT solver over a task network: forward/backward pass, slack, and the zero-slack critical path (`isCriticalEdge`). Durations from `pertEstimate` `(o+4l+p)/6` else `estimatedDuration`. `wouldCreateCycle` / `findCyclePath` check one proposed dependency without changing solver results. | §14/§15/§19 |
| `decision-matrix.ts` | Weighted multi-criteria decision analysis (MCDA): min–max normalizes each criterion across options (benefit vs cost), renormalizes weights, ranks options highest-first with tie handling. Backs the Modules "decision-matrix" view. | §5 |
| `metrics.ts` | Classical analytics over `{date,value}` series: least-squares trend + rolling slope, Pearson correlation (date-aligned), windowed change-point detection, context-switch counts, Shannon entropy, Gini, Herfindahl–Hirschman, lag-k autocorrelation, naive DFT periodogram, coefficient of variation, empirical survival of a current stock. Dates parsed as local days. | §15 |
| `health-report.ts` | Pure rollups for Data → Sources → Health: per-measure mean and median over days with data, weekday means, half-against-half trend, workouts by kind from Activity spans, Pearson link to logged sleep. Floors in `HEALTH_FLOORS`; below them the sentence is withheld. | §15 |
| `overcommitment.ts` | Daily `daysPushed` reconstruction + logged-minute series over a date window; `trend` / `rollingSlope` / `detectChangePoints` → one sentence + n. Data → Overcommit. Does not reschedule. | §15 |
| `streaks.ts` | Store-agnostic streak computation (`day`/`week`/`month`) over date-keyed completions → current/longest run, last date, active-period count. Powers habit/review/focus streaks. | §8b/§9.5 |
| `spreadsheet-utils.ts` | Pure grid/rollup math: numeric/currency attribute detection, `aggregateColumn`/`sumBy`, currency-aware `formatNumber`, and `rollup` (group-by + sum) for the spreadsheet display and Module summary views. Unit-tested. | §5 |
| `spreadsheet-contract.ts` | The framework-free read/write/sort/filter contract every SheetGrid consumer shares: `SheetColumn` (including built-in fields), the serializable `SheetViewConfig` (sort/filter/freeze/widths/row-heights/`columnIds`), `sortRows` (blanks always last), `persistSheetViewConfig` / `columnWidthsByList` (`List.sheetConfig.columnWidths`), and the `canWriteCell` formula-column write guard. Unit-tested. | §5 |
| `spreadsheet-catalog.ts` | Attribute → spreadsheet column catalog: on-this-list first, vault attrs, built-in Task fields, per-list `columnIds`, assign-to-list. Shared with Details. Unknown attribute types are tracked in one pass and values are not copied. Past `CATALOG_EAGER_ITEM_LIMIT` (800), the grid paints from list and type schemas first (`components/spreadsheet/use-spreadsheet-catalog.ts`). Unit-tested. | §5 |
| `spreadsheet-keys.ts` | Pure grid interaction model behind the Google-Sheets ergonomics: keyboard navigation (`moveActive`/`tabTarget`/`enterTarget`), rectangular range math (`normalizeRange`/`isWithinRange`/`rangeArea`), clipboard TSV (`rangeToTSV`/`parseClipboardGrid`), and `selectionStats` (Sum/Avg/Min/Max/Count). Unit-tested. | §5 |
| `spreadsheet-paste.ts` | Expand a pasted TSV grid into cell writes (block paste vs single-value tiling across a selection). | §5 |
| `spreadsheet-file.ts` | Load an uploaded CSV/TSV/TXT or Excel (`.xlsx`/`.xls`) file into headers + rows for Lists import. | §6 |
| `sheet-a1.ts` | A1-notation cell-reference math: `columnToLetters`/`lettersToColumn`, `parseA1`/`formatA1`, `isCellFormula`, `extractA1Refs`, and `shiftFormula` — relative-reference rewriting for fill-drag that honors `$`-absolute markers and skips quoted strings. Unit-tested. | §5 |
| `sheet-eval.ts` | Evaluates per-cell `=A1` formulas (`=B2+C2`) against a `RawCellAccessor` over the grid: reuses the safe `lib/formula.ts` engine (no `eval`), resolves A1 refs to other cells recursively with cycle detection, and formats the result. Unit-tested. | §5 |

_Last mapped: 2026-10-24._ These files were not in the tables above. The comment at the top of each file is the longer door.

| File | Purpose |
|------|---------|
| `assumed-tasks.ts` | Assumed-time tasks the phone hub can import without the Reviews React section. |
| `assumed-time-math.ts` | Editing start, duration, or finish recomputes one of the other two. |
| `attribute-demo.ts` | Seeds an Attribute Demo list with one attribute of every canonical type. |
| `attribute-type-catalog.ts` | Glyph, label, and one sentence per `AttributeType`. |
| `book-match.ts` | Which book a newly attached PDF belongs to, for Book-Tasting. |
| `company-headcount.ts` | Alone, or with how many people, minute by minute on the Company view. |
| `completion-tiers.ts` | Bare minimum, goal, and exceptional, as ordinary attributes plus one formula. |
| `defer-sync.ts` | Queues habit, pen-action, and tagged-count syncs until the grid stroke has painted. |
| `doc-export.ts` | Print window for document HTML. The browser print dialog is the PDF save. |
| `doc-hydrate.ts` | Restores notes lost to a quota failure, and copies legacy task-store notes into IndexedDB once. Task-store writes are source `doc hydrate`. |
| `doc-persist.ts` | Document HTML, including inline images, lives in IndexedDB (`cogs-docs`), not the Zustand blob. |
| `entry-edges.ts` | A tracking block's start and end can each be exact, estimated, or unknown. |
| `desktop-dictation.ts` | _2026-11-22._ Dictation in the Electron app: `MediaRecorder` audio to `window.desktop.transcribeAudio` (`electron/dictate.js`, local Whisper). `useDesktopDictation` toggles listen / stop; `appendDictated` joins the words onto the draft. Unavailable (key hidden) outside Electron. _2026-11-24:_ Live words. The recorder cuts a chunk every 700 ms; each cut sends the recording so far to `window.desktop.dictatePartial` (one pass in flight at a time) and `live` holds the words so far. States are `idle`, `warming` (mic on, model loading), `listening`, `transcribing` (last pass). A desktop build without `dictatePartial` still dictates, with no live words. |
| `file-extract.ts` | Plain text out of an attached file into `FileValue.extractedText` for search. |
| `formula.ts` | Evaluates computed attribute expressions. No `eval`. |
| `friend-mission-steps.ts` | Smaller-task and first-step writes shared by the mission sheet and the friend instrument. |
| `friend-stats.ts` | Bond score and the other figures the friend instrument paints. Pure. |
| `pixel-icon-match.ts` | Picks the closest pixel sprite for a task title from per-icon word lists (stems, strong and loose words, source fallback). Pure. |
| `geo-address.ts` | Splits one formatted address into Neighborhood, City, State, and Country for a Location pen. |
| `habit-completion-source.ts` | Two period links the habit form can edit, beside sleep, list, and tag tracking. |
| `habit-completion-summary.ts` | Reads the habit and its completion book. Does not write cells. |
| `instagram-report.ts` | Desktop read of the Electron Instagram report (`window.desktop.instagram`, `brain2-ig://`). |
| `item-merge.ts` | One write path for search-result Select and open-list Select. The survivor replaces; discarded ids are tombstoned. |
| `item-notes.ts` | An item's notes are a log. Each entry has the local day it is about. |
| `item-resources.ts` | _Last mapped: 2026-10-27._ Attached files (`Task.resources`). Bytes go to the attachments IndexedDB. A web link is `webLinkResource` (`url`, `uri` `url:<id>`). `useNote` is what the resource is for on this item; Operations and Item Detail share the field. |
| `link-constellation-layout.ts` | Pure layout for the Links radial plate. Center item, families in sectors. |
| `list-membership-rules.ts` | A list's `membershipRules`: type, other lists, a date within N days, an attribute, and the rest. |
| `list-merge.ts` | Combine several lists into one surviving list (`ListMergePlan`). |
| `lists-duplicate.ts` | Duplicate-folder and duplicate-list plans. Store writes stay in the Lists UI. |
| `lists-folder-search.ts` | Folder List view searches that folder's lists and pins matches, without a global search. |
| `lists-task-index.ts` | One pass from lists to tasks. Returns the previous index object when nothing in those arrays changed. |
| `mobile-auth.ts` | Session gate for the mobile shell. Placeholder (`admin` / `admin` in sessionStorage), not auth. |
| `module-html-bridge.ts` | Injects `window.brain2` into a sandboxed module HTML frame. `HtmlBridgeGrants.writeListIds` narrows writes to a manifest's write slots. |
| `module-html-store.ts` | An `html` view's uploaded file. The file is the module's code, not an item attachment. |
| `parse-place-paste.ts` | Bulk-paste place lines (`Name — address`). |
| `pen-fields.ts` | A pen owns its fields. Reading asks for books and pages; other pens do not. |
| `pen-merge.ts` | _Last mapped: 2026-11-30._ `mergePenState`: pure fold of one pen into another in the same view. Blocks (primary, secondary, talking), child pens, details pointing at the dropped pen (duplicates fold and their block ticks remap), standing links from any view, hidden state and the selected pen move to the kept pen. Tags, details, links, fields, action formats, parents and GPS spots are a union; a parent under either pen is dropped so no cycle forms. `PenFace` carries the picked name, color, photo, level, place. Called by `useTimeTrackingStore.mergePens`. |
| `pen-merge-apply.ts` | `mergePensEverywhere`: runs `mergePens` as one undo action and repoints `Task.penLinks` and a running pen clock to the kept pen. Step-level (`Subtask`) pen links are not rewritten yet (**Planned**). |
| `pen-levels.ts` | Named levels on a view (City, State), not depth-as-a-number. |
| `pen-place.ts` | A Location pen's place. A coordinate is another name for that pen, not counts-as. _Last mapped: 2026-11-30._ `keepCoordOnRename` (called from `updatePen`): renaming a coordinate pen ("32.760,-117.217" → "Home") keeps those coordinates as an attached point, so the next fix there lands on the new name. |
| `pen-place-actions.ts` | `setPenPlace` stores `TrackPen.place`. `fileUnderAddress` files the pen under the address ladder. `fileNewGpsPen` pins the coordinates before the address lookup (_2026-11-30_); a failed or offline lookup used to leave no pin. |
| `people-sync.ts` | Keeps a who-pen detail, a Company pen, and a People I Know item matched by name. A name that is not joined yet can be proposed as `same-as` by `graph/identity-match.ts`. The sync still does not merge records. Two Company pens with one name share one new item (`planPeopleItems` returns `penIds`). Tests: `people-sync.test.ts`. |
| `people-sync-runner.ts` | Starts that sync once the task vault and the timegrid store have hydrated. Item writes are source `people sync`. |
| `person-time.ts` | A minute is with a person when a Company block names them, or a joined pen does. |
| `phone-person-links.ts` | A phone pen's number saved on the Person item. The app side of `phone-sync/person-links.ts`. |
| `points-ticker.ts` | Period value, previous period, and the change, for the Home Points tile. |
| `ritual-done.ts` | A night or review is done when it was finished inside the period being reviewed. |
| `ritual-due.ts` | Open work whose deadline falls from now up to the window `dueWithin` names. |
| `structure-edges.ts` | Parent, step, pen, and list membership read as derived Links-tab edges. |
| `texts-report.ts` | The texts report served on loopback. Electron starts that server. |
| `texts-people-bimby.ts` | _Last mapped: 2026-11-22._ Texts People BIMBY. People you texted back and forth with in the last six months (`/api/phone-text-people`) get a Person on People I Know with their numbers saved. Only numbers with a Contacts name. Skips numbers already on someone, links to a person with the same name or nickname, and handles each number once (`brain2-texts-people-v1`) so a delete sticks. Started from `hooks/use-people-i-know.ts` two minutes after hydrate, then every six hours. A new person is source agent, Texts People BIMBY. New people get a stable id (`person-text-<number>`), so a window on an older vault copy cannot make a twin. Switch: Settings → Phone sync → **Add people I text** (`brain2-texts-people-auto`, on by default). |
| `texts-report-nav.ts` | The report frame's headings, listed under Data Views. |
| `tracking-summaries.ts` | Week, month, season, and year summary keys beside the day summary. |
| `transit-suggest.ts` | A transit tile in the gap between two Location blocks that both have an address. |
| `transit-time.ts` | Driving time from OSRM, cached per address pair, then scaled by the weekday and hour. |
| `trip-activities-export.ts` | Export and import the Activities map (City Places) as JSON or CSV. |
