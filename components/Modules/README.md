# `components/Modules/` — Modules platform

The **Modules** top-level tab. A user-composed platform for building tools on top
of the same `Item` / `ItemType` / attribute foundation (spec §5). Two kinds of
module live here:

- **Workspaces** — full-screen **mini-apps** the user builds from their own lists
  and a layout of bound **views** (editable spreadsheet, agenda, rollup summary,
  gamified randomizer, focus timer, checklist, gallery, stat, notes). One-click
  **templates** scaffold the supporting lists, attribute schemas, seed data, and
  views. This is the platform behind user-built tools like an **Itinerary
  Creator**, **House Cleaning App** (Tidy), and **Budget Tracker**.
- **Widgets** — single dashboard cards (list explorer, writing prompt, random
  task, analytics stat, cause→effect rules) shown in a grid. The type catalog
  is `WIDGET_MODULE_CATALOG` in `module-helpers.ts`, the same decisions as
  [`docs/archive/widget-improvement/plan/modules.md`](../../docs/archive/widget-improvement/plan/modules.md).
  List Explorer shows title, author, and genre; the blurb opens on that card.
  Analytics Stat opens the total onto the days that make it. Random Task
  draws this month's open items on the chosen list and says that pool — a
  uniform draw of every open to-do is not what to do now. Writing Generator,
  List Summary, and Rules have no saved card. A new writing card keeps its
  sentence and names the built-in topics. A new summary does not paint `0/0`
  for a missing or empty list. A blank rule does not match as `> 0`. Saved
  cards keep their bindings. The gray field stays. Phosphor stays on the
  analytics stat.

## File length

_Last mapped: 2026-10-28._

Files under `components/Modules` are allowed to be long. On a phone (`max-width: 767px`) the workspace and its dialogs fit the viewport: fields are 16px, targets are 44px, and hover-only row actions stay visible. Desktop layouts are unchanged. They are ported workspace apps (Tidy, itinerary, grad search, and the other module bodies). Length there is expected. Do not split them for line count alone.

## Public door

Other rooms may mount **`ModulesPanel`** (`modules-panel.tsx`) — the Modules tab,
`onTaskSelect(taskId)`. The app shell mounts it from `app/page.tsx`. The
standalone entry is **`ModulePopoutView`** (`workspace/ModulePopoutView.tsx`):
one workspace, no app chrome. `app/popout/page.tsx` mounts it at
`/popout/?module=<id>`; `app/page.tsx` mounts it when the hash fallback lands
on the root page. Both pages read the id with `parseModulePopoutLocation` /
`parseModulePopoutModuleId` (`workspace/module-popout.ts`).

This room may write **`lib/modules-store.ts`**, **`lib/module-definitions.ts`**,
and **`lib/workflows-store.ts`**.

Workspace interiors are private. Other rooms must not import Tidy
(`workspace/housecleaning/TidyView.tsx`), Trip (`workspace/itinerary/`), Film DNA
(`workspace/filmrecs/FilmDnaView.tsx`), or the other view bodies
(`workspace/module-view-bodies.tsx`, GradSearch, and the rest of a workspace's
screens).

Current practice: Operations already imports three Trip interiors from
`components/Operations/panels/OperationFieldPlanPanels.tsx` — `ItineraryDocumentView`,
`TripActivitiesView`, and `DocPlanView`.

## Where this is going

The end state of this folder is an **install** flow, not a bigger set of
built-in templates. You paste or generate a small `.tsx` app and a wizard ports
it onto the brain: its state is mapped to **Items** and attribute schemas, its
screens become views (stock kinds, or one custom component with its own CSS), and
it declares **bridges** — the explicit list of what it may do to the rest of
Brain2 (create items, paint Tracking minutes, increment habits, award points, write
dates, claim an ingest phrase). A cheap LLM does the mapping once at install time
and emits reviewable artifacts; installed modules then run offline forever.

That is why `ModuleDefinition`, templates, the view-kind registry, workflows, and
popout are the parts of this folder that must stay generic — they are the
**installer**. A view body is allowed to be a 2k-line mini-app with its own
stylesheet.

**The one rule that makes it work:** a module's *data* is Items. `module.config`
is layout, bindings, and preferences. `TidyView` and the itinerary views still
*write* `module.config.houseCleaning` / `tripItinerary` (debt — do not copy), but
those trees are **projected** into Module Lists items
([`MODULE_LISTS.md`](../Lists/MODULE_LISTS.md)). Two-way Item writes are the
remaining payoff.

Full contract, install ladder, manifest shape, and migration plan:
[`docs/MODULE_PLATFORM.md`](../../docs/MODULE_PLATFORM.md).

## Files

_Last mapped: 2026-10-28._

| File | Purpose |
|------|---------|
| `modules-panel.tsx` | **Orchestrator**: lists workspaces + widgets, opens a workspace full-screen, hosts the build/config dialogs. Board faces use `orbFor` (or a stored photograph) — no Lucide fallbacks on the catalog. Trip / Tidy / Film DNA interiors are unchanged. Last open workspace survives refresh / tab switch. Catalog chrome is `.mod95` in `modules-chrome.css` (miniature windows + gadget wells; interiors keep their own skins). |
| `modules-chrome.css` | Catalog (`.mod95`) + opened workspace window (`.mod95-ws`) so generic views/toolbars are not glass on the PCB. Imported from `app/layout.tsx`. Catalog cards (workspace windows and dashboard widgets) take the Home overview face from `home-chrome.css`: Karla, titles 14px, descriptions and view counts 13px, widget body sentences one step up (`text-sm` 16px, `text-xs` 13px, `text-[10px]` 12px). The opened workspace stays on the pixel face. Build module, the workspace bar (Sync to Plan, Print / Export, Workflows, Settings, Pop out, Add view), and the caption glyphs (back, pop out, edit view) are the house silver keycap (`.todo-cap`, `data-no95`). Build module and Add view wear the navy primary lamp. |
| `module-helpers.ts` | **Pure helpers + constants**: random pickers, writing word banks, `MODULE_META`, `WIDGET_MODULE_TYPES`, `WIDGET_MODULE_CATALOG` (what each card should tell), `ruleMatches`, `tasksInList`, stat/rule-operator options. Unit-tested in `module-helpers.test.ts` |
| `module-bodies.tsx` | `ModuleCard` + per-widget render bodies (analytics stat, list summary, writing prompt, list explorer, random task, rules). Exports `AnalyticsStat` (reused by workspace `stat` views) |
| `module-helpers.test.ts` | Unit tests for the pure helpers (`ruleMatches`, `tasksInList`, `randN`) |
| `ModuleConfigDialog.tsx` | Add/configure a **widget**. Its list field is `SingleListPicker` (built-in topics, or choose a list). |
| `workspace/ModuleWorkspace.tsx` | Full-screen workspace renderer: Win95 window (back / rename / add view / **Print–Export** / **Sync to Plan** / **Pop out**) + a tab per view. Last view per workspace is restored. The ? key beside Settings opens `ModuleHelpDialog`. |
| `workspace/module-popout.ts` | `/popout/?module=<id>` helpers + `openModulePopout` (Electron `BrowserWindow` or `window.open`). Hash `#popout/module/<id>` still parsed. |
| `workspace/module-popout.test.ts` | Unit tests for path + hash round-trip |
| `workspace/module-view-bodies.tsx` | The per-kind view bodies + `ModuleViewBody` switch + shared countdown `Timer` (writes `timeLogs` on complete). When the timer must ask which item to log, that choice is `ItemPicker`. |
| `workspace/module-view-bodies.timer.test.tsx` | Focus-timer complete → Working Now `timeLogs`, or a one-step item prompt |
| `workspace/ModuleViewEditor.tsx` | Add/edit one bound view (kind, title, source list, group/sum/date attrs, pick count, timer, stat). Source, match, quiz, and dashboard-card lists are `SingleListPicker`. |
| `workspace/ModuleBuilderDialog.tsx` | "Build a module" chooser: **build from scratch** (definition-first), **Install package**, saved definitions, workspace templates, **Upload HTML file**, or a classic widget. Template cards still call `instantiateModuleTemplate`. The Upload HTML control is unchanged. |
| `workspace/ModulePackageInstallDialog.tsx` | **Install package**, opened from that chooser. The user picks a `.json` file. Create-only files and `nativeTemplate` files call `installModulePackage` and skip `scoreSlot`. A `policy: "bind"` slot is scored first. `"ask"`, `"none"`, or a refusal shows the candidate lists and installs nothing. A clear bind references that existing list and does not rewrite it. A thrown parser or installer error stays in the dialog. On success the builder closes and `onOpenWorkspace` opens the new module, the same sequence as a template card. |
| `workspace/module-package-install.ts` | Gate for that dialog. Create-only and `nativeTemplate` skip the scorer. Bind slots call `scoreSlot`. Unit-tested in `module-package-install.test.ts`. |
| `workspace/package-app/PackageAppView.tsx` | `package-app` view: a downloaded folder (html, css, js, assets) in a sandboxed frame. Store is `lib/module-package-app-store.ts` (`brain2-module-package-app`), separate from uploaded HTML. House cleaning, the trip, Film DNA, and GradSearch do not use this view. |
| `workspace/html/HtmlModuleView.tsx` | `html` view body: runs an uploaded `.html` in a sandboxed `<iframe srcDoc>` and answers its `window.brain2` calls (`lib/module-html-bridge.ts`). Writes go through `task-store`. |
| `workspace/html/HtmlUploadDialog.tsx` | **Upload HTML file** from the Build a module dialog: pick a file (2 MB cap), name it, tick lists it may see, optionally allow edits. Creates a workspace with one `html` view. |
| `workspace/html/HtmlViewFields.tsx` | Which lists an HTML page may see (`ListPicker`, multi, searchable) and the "Allow edits" toggle. Shared by the upload dialog and `ModuleViewEditor`. |
| `workspace/ModuleHelpDialog.tsx` | Guide opened from the ? key beside Settings: the five Build module paths, each template’s own blurb, the caption keys, every view kind, plan sync, and where the records live. |
| `workspace/ModuleSettingsDialog.tsx` | **Module definition / settings editor**: name, icon, description, bound lists (+ roles + attribute extensions), views (add/edit/remove/**reorder**), plan-sync + print toggles, attach workflows. Edits a controlled `ModuleDefinition` and reports via `onSave` |
| `workspace/ModuleListsPanel.tsx` | In-workspace **bound-list editor**: each binding's `role`, list (`SingleListPicker`), optional item type, and per-binding attribute extensions (reuses Lists' `AttributeSchemaEditor`) |
| `workspace/WorkflowBuilder.tsx` | **Visual workflow manager** ("Zapier for personal ideas"): list / add / edit / enable / delete / run a module's authored workflows. Persists to `lib/workflows-store.ts` |
| `workspace/WorkflowStepEditor.tsx` | Composes a single serializable `WorkflowDefinition`: trigger → conditions → drag-reorderable action steps. No DSL — the JSON shape is the source of truth. **Limit to list** and action list fields are `SingleListPicker` (**Any list** / **Choose a list…**). |
| `workspace/ModulePopoutView.tsx` | Renders one module workspace **standalone** (no app shell) at `/popout/?module=<id>` |
| `workspace/itinerary/DocPlanView.tsx` | Module **Plan** (`doc`): Docs `DocumentEditor` bound to a trip note (`config.docId`) |
| `workspace/itinerary/ItineraryDocumentView.tsx` | Printable day-by-day itinerary (`itinerary-doc`); assembles via `lib/itinerary-assemble.ts` / `lib/trip-itinerary.ts` |
| `workspace/itinerary/TripActivitiesView.tsx` | **Activities** host: Must do / Maybe buckets + map |
| `workspace/itinerary/TripMapCanvas.tsx` | Leaflet map of stays + City Places; geocodes via `lib/city-search.ts` / `lib/places-search.ts` (cached); distances via `lib/trip-directions.ts` |
| `workspace/itinerary/TripChecklists.tsx` | Packing / Before Trip checklist chrome |
| `workspace/itinerary/CitySuggestInput.tsx` | City autocomplete (Open-Meteo via `lib/city-search.ts`) |
| `workspace/itinerary/PlaceSuggestInput.tsx` | Place autocomplete (Photon / optional Google via `lib/places-search.ts`) |
| `workspace/itinerary/*.css` | Printable itinerary + activities map styles |
| `workspace/filmrecs/FilmDnaView.tsx` | Film DNA Lab workspace view (DNA / Watch / Blend / Import) |
| `workspace/filmrecs/PosterCard.tsx` | Poster card with iTunes lazy fallback |
| `workspace/filmrecs/film-dna.css` | Letterboxd-adjacent Film DNA styles |
| `workspace/housecleaning/TidyView.tsx` | **Tidy** house-cleaning mini-app (areas, stuck mode, plans) |
| `workspace/housecleaning/tidy.css` | Scoped port of the Tidy stylesheet. Card, field, and button corners follow Bouba/Kiki (`--r-10` where the local `--r` was `10px`) |
| `workspace/sweep/SweepView.tsx` | **Sweep** scan and duplicate finder. One rail, one panel. The browser build says the scan lives in the desktop app |
| `workspace/sweep/sweep.css` | Sweep's own skin: silver `.todo-cap` keys on one instrument |
| `workspace/speedread/SpeedReadView.tsx` | _Last mapped: 2026-12-01._ **Reports to the house:** each page finished to its last word (once per page per opening) calls `reportPageRead` (`lib/speed-read-output.ts`): one page, the time, the book (library id, else the cleaned file name). The door finds or creates the Book and fills any habit with a Speed Read feed. Reading never waits on it or breaks on it. **Sessions:** each stretch where words are flashing (play to pause, leaving, or opening another book) reports a session (`reportSession`: start, end, book, pages finished). A pen with `moduleFeed: speed-read` paints it as a block with a note (`lib/module-session-apply.ts`); under a minute is not painted. Reading position: the page **and the word on it** are saved to the library entry on the Mac (800 ms after they settle while paused, every 5 s while playing, and on hide, close, or leaving the module), with a `savedAt` stamp. Opening a book first asks the Mac for its current spot, because the list on screen can be older than another device's reading; it used to open from that stale list and then write the old page back. The book left open on this device is remembered in `localStorage` (`brain2-speed-read-open`), so a hub reload or coming back to the module reopens it instead of the library home. When the window becomes visible or focused again with a book open and paused, a newer spot saved by another device moves the reader there. Library rows show the saved page. Timing: each flash is due a fixed time after the last (`dueAt`), so timer lateness never accumulates; page thumbnails stop rendering while playing, since pdf.js canvas work was the stutter. **Speed Read** (`speed-read`). Choose or drop a PDF, pick any page from the thumbnail rail or the page box, press Space. RSVP: one word or 1–3 words per flash with the pivot letter held on a fixed column, speed 100–1200 wpm, optional pauses on punctuation and long words, carry onto the next page (on by default; a save from before 2026-12-01 that had it off is turned back on until the box is touched again, via `carryChosen`). While carrying, Play at a page's last word goes to the next page, and a page with no text is skipped after 400 ms instead of stopping. A scrubber, a "Session: N pages read" count on the stage (distinct pages finished to the last word since the PDF was opened; resets on a new file), the page text underneath (click a word to jump), and at the very bottom the current page drawn at full column width for slow reading (`PageView`, drawn only while scrolled near, redrawn on resize). Eight typefaces, paper or night surface, size slider. Settings persist in `localStorage` (`brain2-speed-read`). A page with no text layer says so; OCR is **Planned**. The pdf.js worker loads from unpkg, like Docs ingest. **Library:** every PDF opened here is also posted once to the Mac (`lib/speed-read-library.ts` → `/api/speed-read`, `scripts/speed-read-api.mjs`), stored in `data/speed-read/`. The home screen lists that library beside the drop zone (open, remove); the rail's **Library** key goes back to it. The same bytes keep one entry. The iPhone app opens this view at `/mobile/read/` and reads the same library. Before this, the file was never stored, so the phone could not see desk PDFs. |
| `workspace/speedread/speedread.css` | _Last mapped: 2026-12-01._ Speed Read's skin (`.sr`): graph-ruled paper stage, red pivot, silver keycaps with `data-no95`, phone layout puts the page rail on top and stacks the library under the drop zone. The desk page rail is a fixed 210px (`min-width: 0`). The book title takes its own row, cut short with "…", with Library and Change under it. Before this, a long title such as a z-library file name widened the rail and squeezed the reader controls. |
| `workspace/gradsearch/GradSearchView.tsx` | **GradSearch** program explorer (shadow-DOM port of the standalone app) |
| `workspace/gradsearch/engine.ts` | Search, filter, sort, score, compare, verify, favorites, hide |
| `workspace/gradsearch/data.json` | Bundled catalog (the gradsearch `data.js` store) |
| `workspace/gradsearch/shell.ts` / `styles.ts` | Original markup and stylesheet, mounted in the shadow root. Control and window corners inherit the Bouba/Kiki tokens (`--r-14` where a local `--radius` was `14px`; `--r-11` and `--r-20px` are the radii the first census missed). Dots stay `50%` |
| `lib/itinerary-migrate.ts` *(lib)* | Best-effort upgrade of older Itinerary workspaces to the v2 view set |

## Data

Module instances persist in **`lib/modules-store.ts`** (`cogs-modules-store`).

A module is `{ id, type, title, config }` plus optional **workspace** fields:
`kind: "workspace"`, `icon`, `description`, `templateId`, `views: ModuleView[]`,
`enablePrint`, and `planSync`. A package install may also set `config.package`
(`{ id, version, slots }`, role → list id). Template instances leave it unset.
A list minted by that install may carry `moduleSlotId` (the slot role). Lists
that already exist omit it.

A **view** is `{ id, title, kind, config }` where `config` binds it to a source
list (`categoryId`) and kind-specific options (`groupAttrId`/`valueAttrId`,
`dateAttrId`/`timeAttrId`, `pickCount`, `timerMinutes`, `stat`, `statusAttrId`
(kanban), `criteria` (decision matrix), `notesKey`, `matchTargetCategoryId`/
`matchTextAttrId`/`linkRelation` (matcher), `quizSourceCategoryId`/`fileAttrId`/
`quizChoiceCount` (quiz), `cards` (dashboard)). Workspace instances may also carry
`scheduleSync` (turn finalized dated items into events).

The lists, items, and attributes a workspace operates on are **ordinary Brain2
data** in `task-store` — so they also show up in Lists, Scheduler, Data, etc.
Templates and the grid live in `lib/module-templates.ts` and
`components/spreadsheet/SheetGrid.tsx`.

## Workspace view kinds

_Last mapped: 2026-10-27._

| Kind | Behavior |
|------|----------|
| `spreadsheet` | Google-Sheets-style editable grid (rows = items, columns = attributes); inline edit, A1 range selection + summary bar, per-cell `=A1` formulas + fill handle, row/column resize, column totals, add-row, add-column. Reuses `SheetGrid` |
| `checklist` | Check/complete + quick-add; attribute chips |
| `agenda` | Items grouped by a date attribute, sorted, with time + cost badges (the Itinerary view) |
| `summary` | Rollups: group by an attribute, optionally sum a numeric/currency attribute (cost by booked/unbooked, spend by category, items per room) |
| `randomizer` | Gamified "pick N" from open items with an optional countdown ("pick up 20 things", "clean for 20 min") |
| `timer` | A focus countdown. On complete, appends a `timeLogs` slice to Working Now’s item (`lib/focus-timer-log.ts`), or prompts which item. Does not pick 52:17 from load (#264). |
| `stat` | A single analytics headline number |
| `gallery` | Image cards for items with an image attribute |
| `notes` | Free text (persisted to localStorage) — e.g. "my cleaning systems" |
| `doc` | Docs `DocumentEditor` bound to a note task (`config.docId`) — used by Trip Itinerary **Plan** |
| `itinerary-doc` | Self-contained printable trip days (`module.config.tripItinerary`): start/end auto-days, city or A→B labels, Open-Meteo weather, timed plans/notes, flight lookup by number |
| `trip-map` | City-split Leaflet map of stays + wishlist places; multi-list filters (a place can be on several lists); walking/driving/transit distance |
| `film-dna` | Film DNA Lab: shelves + likes wall, offline Watch ranking (safe/balanced/explore), Letterboxd **export folder** import/blend (`lib/letterboxd-parse.ts` merges watchlist/watched/ratings/diary/`likes/films.csv`) |
| `house-cleaning` | Tidy house-cleaning app (writes `module.config.houseCleaning`; **projected** into Module Lists as Whole house / area lists): area cards, hierarchical chores with importance/estimates/actuals, per-task timer + focus bar, today’s goal, bulk paste, Needed list, Stuck mode, Bare-minimum / Goal / Exceptional plans |
| `sweep` | Desktop scan of user caches, user logs, Xcode DerivedData (Archives and iOS DeviceSupport stay listed and unchecked), Trash, and orphan preferences, plus a duplicate finder for Desktop, Documents, Downloads, Pictures, Movies, and Music. Checked scan rows move to the Trash; Trash itself is deleted only after a permanent confirm. One copy of each duplicate stays. The browser build says the scan lives in the desktop app. No lists. |
| `speed-read` | Speed Read: a PDF, one word at a time. No lists. |
| `grad-search` | GradSearch program explorer. Search, filters, live scoring, compare, verify, hide/restore, and card or table views. A **Save** control on every card (and **Saved** in the toolbar) keeps favorites on this device. Programs that have a deadline show it on the card, in the table, and at the top of the detail drawer; an application note shows the same way when the record has one. The header scrolls inside the module pane so it stays under the Brain2 window bar. Catalog is the bundled research dataset. Personal marks use the same `gs-*` localStorage keys as the standalone explorer. |
| `html` | An **uploaded HTML page** (data tool, lesson, game, anything). See "Uploaded HTML modules" below |
| `package-app` | A **downloaded package folder** (html, css, js, assets) in a sandboxed frame with the same `window.brain2` bridge as an uploaded page. The folder lives in `lib/module-package-app-store.ts` (`brain2-module-package-app`), not in the one-file HTML store. House cleaning, the trip document, the trip map, Film DNA, and GradSearch stay on their compiled views. An uploaded `.html` file stays the `html` view. |
| `kanban` | Board grouped into columns by a selection/text attribute (`config.statusAttrId`); columns derived via `isKanbanGroupable` (`components/Lists/list-content/kanban-utils.ts`) |
| `decision-matrix` | Weighted multi-criteria ranking (MCDA): rows = options (items), columns = criteria (numeric attributes, each with a weight + direction). Computes a normalized weighted score per option, ranks highest-first, and highlights the winner. Scoring core is `lib/decision-matrix.ts` |
| `timeline` | Day-by-day timeline of dated items (`config.dateAttrId`/`timeAttrId`) with time, cost, and booked/finalized badges — the confirmed-trip companion to `agenda` |
| `matcher` | Batch-links each source-list item to its best candidate in another list (`config.matchTargetCategoryId`, `matchTextAttrId`, `linkRelation`) via `lib/book-match.ts`, showing confidence and flagging unmatched items |
| `quiz` | "Taste it" guessing game: shows a random snippet from a source item's extracted text and asks you to pick the matching title from N choices (`config.quizSourceCategoryId`, `fileAttrId`, `quizChoiceCount`) |
| `dashboard` | Grid of headline rollup cards (`config.cards: DashboardCard[]`), each a sum/avg/min/max over a list's numeric attribute with an optional **include** boolean gate and optional subtract (Budget: liquid total, net worth, expected spend) |

### Uploaded HTML modules (`html`)

_Last mapped: 2026-10-22._

Build a module → **Upload HTML file** turns any `.html` file into a workspace with one `html` view. The page may use lists or ignore them.

- **Storage.** The file lives in `lib/module-html-store.ts` (`brain2-module-html`, in backup), not on `module.config`. _Last mapped: 2026-10-22_ The `docs` map is record-guarded in `lib/vault-guard.js` (curated, like `cogs-modules-store`), so a thin snapshot cannot wipe uploaded files. The view config keeps `htmlDocId`, `htmlListIds` and `htmlCanWrite`. Removing the module removes its file. Replace the file from the view's editor.
- **Sandbox.** `sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"`, never `allow-same-origin`. The page cannot read Brain2's DOM or storage. It may still load CDN scripts and fetch from the network.
- **`window.brain2`** (injected by `buildSrcDoc`): `ready`, `lists()`, `items(listId?)`, `onChange(fn)`, `openItem(id)`, `createItem(listId, {title, attributes})`, `updateItem(id, {title, completed, attributes})`, `canWrite`, `listIds`, `storage.get/set/remove/keys`. There is no delete.
- **Grants.** A page sees only the lists ticked at upload. Writes need "Allow edits" and an item on a ticked list. `handleBridgeCall` enforces both in the parent, so the page cannot widen them.
- **Page memory.** `localStorage` and `sessionStorage` are shimmed onto the module's `kv` (a sandboxed frame has none), so ordinary saved pages keep their state. Items stay the only home for records (see the platform laws).
- **Not there yet:** manifest-declared bridges (tracking minutes, habits, points, ingest) and per-list schema mapping. This is a rung between Blueprint and the manifest, see [`docs/MODULE_PLATFORM.md`](../../docs/MODULE_PLATFORM.md).

### Decision matrix (`decision-matrix`)

Criteria are modeled as `config.criteria: DecisionCriterion[]` (in `lib/modules-store.ts`),
where each `{ attrId, weight, benefit }` binds a **numeric list attribute** to a
relative `weight` (0–10) and a direction (`benefit: true` ⇒ higher-is-better,
`false` ⇒ a cost where lower-is-better). This reuses the existing
attribute-id-reference pattern (like `groupAttrId`/`valueAttrId`) rather than
storing ad-hoc criterion data, so the criteria stay in sync with the list schema.

Scoring (`scoreDecisionMatrix` in `lib/decision-matrix.ts`): each criterion's raw
values are **min–max normalized** to [0,1] across the options (cost criteria are
inverted); weights are renormalized to sum to 1; the final score is the weighted
sum (0–1, shown as 0–100). Missing/non-numeric values count as worst-case (0) and
are excluded from the range; criteria with all-equal values normalize to 1; zero
total weight ⇒ all-zero scores. Editing a weight slider updates the ranking live
and persists onto the view. Pure + unit-tested in `lib/decision-matrix.test.ts`.

### Tidy internals (`house-cleaning`)

_Last mapped: 2026-10-27. Line numbers are approximate. Home → To Do borrows the plan and focus patterns and does not import `TidyView`. That redesign is resolved ([`docs/archive/TODO_REDESIGN.md`](../../docs/archive/TODO_REDESIGN.md))._

All of the model is pure functions in `lib/house-cleaning.ts` over `HouseCleaningState`. `TidyView.tsx` is one component (~189) built from inline closures and styled by the scoped `tidy.css`. Nothing in it is exported for reuse.

**Plans**
- `HousePlan` (~207) has `durationHr` / `durationMin` / `durationSec`, `tiers: Record<PlanTier, string[]>` (task ids), `phase` (`draft` / `run` / `done`), `clock: HouseClock | null` and `createdAt`.
- `PLAN_TIERS` (~44) are `min` **Bare minimum**, `good` **Goal** (shown as Good before 2026-10-16; the stored key stays `good`) and `extra` **Exceptional**.
- The draft starts from `emptyPlan()` at 1h30m. `planSec` sets the length, with a minimum of 60s.
- `planAdd` appends a task to a tier. Adding a parent removes its descendants, and a task whose ancestor is already planned is refused (`planAncestorIn`).
- `startPlan` → `planLive` counts down, with `planPause` / `planResume`. At 0, the 500ms interval in TidyView calls `completePlan`. `endPlan` clears the plan.
- **Not there:** points or scoring on plan tiers, a check that the estimates fit the duration (each tier only shows "Xm est"), ordering inside a tier, and a current-step index during a plan run (any task can be timed).

**Estimates and actuals**
- `estOf` uses a leaf's `estMin` and sums the children of a parent. There is no max with the parent's own estimate (To Do's `effectiveDurationMinutes` uses the max).
- `actOf` sums `actualSec` up through parents. `doneOf` counts a parent as done only when all of its leaves are.

**Currently working on**
- `HouseCleaningState.timer` holds `{ taskId, startedAt }`. Only one task runs at a time.
- `startTaskTimer` commits any other running timer first. `commitTimer` adds the elapsed time to `actualSec`. `completeTask` commits, then marks the task done.
- In the UI the running row gets `.running` plus a live clock, and the fixed `tidy-focusbar` shows the title, area, estimate, clock, Stop and Complete.

**Sessions**
- Stuck mode (`HouseStuckSession`) and subarea mode (`HouseSubareaSession`) step through `items[]` with an `index`.
- `stuckComplete` moves to the next item. `subareaComplete` moves on only once `subareaCanAdvance` meets the percent threshold.
- Sidequests unlock at `SIDEQUEST_TASKS_TO_UNLOCK` = 3 and `SIDEQUEST_SESSIONS_TO_UNLOCK` = 2.

**Dependencies.** None between chores. `parentId` is the only hierarchy.

**Not the same as plan tiers.** The generic Item completion tiers (`tier_bare_min` / `tier_goal` / `tier_exceptional` / `tier_current` / `points`) live in `lib/completion-tiers.ts`, with points from `buildPointsFormula` and the `tiers.*` points rules. They are shown read-only by `components/Lists/attributes/CompletionTiersPanel.tsx`, which is importable.

## Templates (`lib/module-templates.ts`)

| Template | Lists created | Highlights |
|----------|---------------|-----------|
| **Itinerary Creator** | City Places, Packing, To Do Before Trip + linked Docs note + ⚠ self-contained `tripItinerary` days (debt — days/flights are not Items) | **Plan** (`doc`), printable **Itinerary** (start/end dates, weather API, flight lookup — not list-backed), **Activities** map, Packing/Before Trip checklists; **Print/Export** |
| **Budget Tracker** | Accounts, Monthly Payments, Debts, Expected Spend | **Dashboard** of optional-inclusion rollups (liquid total, net worth = accounts − debts, expected spend, monthly payments); per-list spreadsheets; payments-by-status summary |
| **Book Tasting** | Reading List, PDF Shelf | A **matcher** that links each PDF (`file` attribute, extracted text) to its book with confidence + unmatched flags, plus a **quiz** that shows a random snippet and asks you to guess the title; "PDF added with no match → throw" workflow |
| **Film DNA Lab** | Films (watchlist + likes) | **Film DNA** view (`film-dna`): vibe shelves, likes wall, Watch scatter + ranking, Blend with a friend's CSV, Letterboxd import; plus Films spreadsheet, poster gallery, randomizer, shelf summary. Seeded from Filmrecs catalog; import your own exports to replace |
| **House Cleaning App** | **Whole house** + nested area lists (Kitchen, Living Room, …) + **Needed** — projected from `houseCleaning` on instantiate / Lists hydrate | **Tidy** (`house-cleaning`): areas, hierarchical tasks, importance + time, per-task timer, Needed, Stuck mode, three-tier plans. State still writes `module.config.houseCleaning`; Module Lists import maps every useful field onto items ([`MODULE_LISTS.md`](../Lists/MODULE_LISTS.md)). Two-way Item storage is still the platform target. |
| **Speed Read** | None | **Reader** (`speed-read`): drop a PDF, pick a page, read it by RSVP at an adjustable speed in a choice of typefaces. |
| **Sweep** | None | **Sweep** (`sweep`): Scan and Duplicates on one rail. Caches, logs, DerivedData, Trash, orphan preferences, and duplicate files. The scan runs in the Electron app. |
| **GradSearch** | None — the catalog is the bundled research dataset, not Brain2 items | **Explorer** (`grad-search`): the standalone GradSearch app, shadow-DOM mounted so it looks and behaves the same (search, filters, scoring model, compare, verify, favorites, hide). |
| **Blank Workspace** | New List | Empty starting point — add your own lists and views |

_Last mapped: 2026-10-27._ Budget and Book Tasting read their lists, attributes, views, and workflows from `lib/packages/golden/budget.json` and `lib/packages/golden/book-tasting.json`. `buildBudget` and `buildBookTasting` still create the sample rows (Book Tasting PDFs include extracted text) and set `templateId` to `budget` or `book-tasting`. `buildModuleTemplate` and `instantiateModuleTemplate` stay the door for those cards. Itinerary, Tidy, Film DNA, GradSearch, Sweep, and Blank stay written in `lib/module-templates.ts`. A new build reads the JSON. Modules already stored are left as they are. Each template also has a manifest; see "Module manifests" below.

## Module manifests (`lib/module-manifest.ts`) — rung 2

_Last mapped: 2026-11-21._

A manifest is a package with two more fields: `manifest: 1` and
`capabilities`. `capabilities.lists` gives every slot `"read"` or `"write"`.
A slot with no entry is an error, not a default. `capabilities.bridges` lists
each door the module uses past its own lists, as a `ModuleBridgeGrant`:
`items` (by item type), `lists` (mints lists at run time), `docs`,
`schedule`, `habits` (measures), `tracking`, `points`, `ingest` (phrases),
`network` (host names), `desktop` (a local API door), and `private-store`.
`private-store` is debt stated so it can be counted. A file cannot grant
itself `private-store` or `desktop`; only a compiled template's manifest may.

`parseModuleManifest` also checks that views name real slots and that a
workflow which changes items writes only slots marked write. A workflow whose
actions are only `throw`, `runWorkflow`, or `syncPlan` may watch a read slot.

There are two kinds. A **recipe** has no `nativeTemplate`: Budget and Book
Tasting (`lib/packages/golden/*.json` are now manifests). A **declaration**
has `nativeTemplate`; the compiled builder still builds the module, and the
manifest states its lists, views, workflows, and doors
(`lib/packages/manifests/*.json`). `lib/module-template-manifests.ts` maps
every `ModuleTemplateId` to its manifest, so a new template does not compile
without one. `lib/module-template-manifests.test.ts` runs `manifestGaps`
against each build, so a builder that adds a list, view, or workflow fails
until its manifest says so. The same test pins the debt: Itinerary and Tidy on
`module.config`, GradSearch and Speed Read in `localStorage`.

**Enforced now:** list access, in the sandbox. **Install package** sends a file
with a `manifest` field to `installModuleManifest`. A recipe records
`capabilities.lists` on `config.package.access`. A `package-app` frame then
writes only the write slots (`writableListIds` → `packageAppGrants` →
`HtmlBridgeGrants.writeListIds`, checked in `handleBridgeCall`). A module with
no recorded access keeps the old rule.

**Planned:** the other bridges are declared, not enforced. Compiled views
still reach `task-store`, habits, Tracking, and the network directly. Next is
routing those doors through the grant (`docs/MODULE_PLATFORM.md`, step 4), then
showing a manifest's capabilities in the install dialog before it commits.

## Module packages (`lib/module-package.ts`)

_Last mapped: 2026-10-27._

A module package is JSON beside those templates. `parseModulePackage` reads
`id`, `name`, `version`, `slots` (role, list name, attributes, optional item
type, `policy: "create"`), `views` (a rendered `ModuleViewKind` plus a slot
role instead of a list id), optional workflows, and an optional
`nativeTemplate` id from `MODULE_TEMPLATES`. The parser rejects functions,
unknown view kinds, a slot with no role, and a `nativeTemplate` that is not a
current template.

`installModulePackage` installs a new package only. Each slot mints a new list
stamped `createdByModuleId` and `moduleSlotId`. The new instance stores the
package id and the role-to-list map on `config.package`. It does not read or
write `houseCleaning` or `tripItinerary`. When `nativeTemplate` is set, the
rest of the file is ignored and the install commits `buildModuleTemplate(id)`
unchanged (no `config.package`, no `moduleSlotId`).

**Install package** in the builder reads a JSON file the user picks. Create-only
files and `nativeTemplate` files call `installModulePackage` and skip
`scoreSlot`. The template cards still call `instantiateModuleTemplate`.
Existing templates remain the live install path for those cards.

A slot with `policy: "bind"` is scored with `scoreSlot` (`lib/module-slot-score.ts`)
before any install. The install proceeds only when every bind slot's decision
is `"bind"` (full attribute cover and Jaccard at least 0.75, one list).
`"ask"`, `"none"`, or a refusal shows the candidate lists and installs nothing.
The scorer does not write. A matched list stays as it is: no `createdByModuleId`,
no `moduleSlotId`, no attribute edits. Create slots in that same file still mint
new lists. `parseModulePackage` itself still accepts only `policy: "create"`;
the dialog does not hand a bind file to that parser. A committed bind file
does use `reqString`, `resolveRole`, `resolveViewConfig`, and `makeIds` from
`lib/module-package.ts`.

## Building modules from scratch (definitions)

A **`ModuleDefinition`** (`lib/types.ts`) is the serializable *blueprint* of a
module — bound lists (`ModuleListBinding[]` with a `role`, optional item type, and
attribute extensions), presentation `views`, attached `workflows`, optional
`planSync`, and a print toggle. Definitions are authored in `ModuleSettingsDialog`
and stored in **`lib/module-definitions.ts`** (`cogs-module-definitions`).

- `createEmptyDefinition(name)` — a blank, ready-to-edit definition.
- `definitionToInstance(def, id?)` — pure map onto a runnable `ModuleInstance`.
- `instantiateDefinition(id)` — layers each binding's attribute extensions onto its
  list, adds a workspace `ModuleInstance` (`lib/modules-store`), and registers
  fresh copies of the definition's workflows in `lib/workflows-store` scoped to the
  new instance. Returns the new instance id.
- `serializeModuleDefinition` / `parseModuleDefinition` — round-trippable JSON
  (no functions). Full-app JSON backup/restore lives in `lib/data/backup.ts`.

`ModuleDefinition` is rung 1 of the install ladder. Its successor is the
**`ModuleManifest`** — the same blueprint plus declared item types and **bridge
grants**, so a module can be installed from a file rather than composed in-app.
Shape and sequence: [`docs/MODULE_PLATFORM.md`](../../docs/MODULE_PLATFORM.md).

## Workflows (the "rules ACT" layer)

`WorkflowBuilder` + `WorkflowStepEditor` author `WorkflowDefinition`s into
`lib/workflows-store.ts`. The engine (`lib/workflow-engine.ts`) runs them on real
item mutations once `initWorkflowEngine(...)` is installed — `app/page.tsx` calls
it once on client mount with a `createTaskRepositoryAdapter()` (idempotent,
client-only, safe for static export). A workflow is a **trigger** (item
create/update/complete, attribute change, manual button, schedule), optional
**conditions** (`ItemRuleCondition`), and an ordered, drag-reorderable list of
**actions** (every `WorkflowAction` kind).

## Pop-out windows

A workspace can be **popped out** into its own window that shows **only that
module** — not the **BRAIN2** header or tab bar. **Pop out** opens
**`/popout/?module=<moduleId>`** (`modulePopoutPath` / `openModulePopout` in
`workspace/module-popout.ts`). In Electron that path loads in a real
`BrowserWindow` via `window.desktop.openModulePopout` →
`cogs:window:openModulePopout`. In the browser it falls back to `window.open`.
`app/popout/page.tsx` renders `<ModulePopoutView moduleId>` with no global chrome.
The older hash `#popout/module/<id>` is still parsed if it lands on `/popout/`
or (as a fallback) on the root page.

## Plan sync

`lib/module-plan-sync.ts` (`syncModuleToPlan`) writes a workspace's finalized,
dated items into the day Plan log (`lib/plan-text.ts`, a new stamped entry) — keeping a finalized trip
in lockstep with the Scheduler/Plan without duplicating the data model.

## Props

`ModulesPanel` accepts `onTaskSelect(taskId)` — wired from `app/page.tsx` to open
the full-screen item detail when a module surfaces an item.
