# Screenshot gaps

_Last mapped: 2026-12-05_

An audit of every reachable Brain2 surface against `docs/screenshots/`. The
question was not "does a manifest row exist" but "can a person see this screen
in the reel". The answer was no for most of the app's popups, all of two
top-level tabs, the whole phone app, and a third of Data.

The reel now has **150 live frames**: 97 from `npm run capture-screenshots`
and 53 saved with `npm run screenshot:add`. Forty-eight of the ad-hoc frames
were rescued or captured in this pass; five iPhone frames (desk, hub, NFC,
read, item) arrived from a parallel capture using the same tool.

How to save the next one: `docs/screenshots/CAPTURE_POLICY.md`.

**Method.** Compared `scripts/screenshot-manifest.mjs` and the PNGs on disk
against the dialogs, pages, views, settings panels, and empty states reachable
in the code, then traced each candidate from its render site. Hover-only
tooltips, native menus, and momentary choices are out of scope. A description
that names a dialog is not counted as a frame.

## Fixed in this pass

| Area | Frames | What was missing |
|------|--------|------------------|
| Inventory | `13-inventory-*.png` (6) | The whole tab: Bookshelf, Closet, Kitchen, Shopping, Gems and Trinkets, Pharmacy. All six are the empty state except Gems. |
| Agents | `14-agents-desk.png` | The whole tab: numbered agent rail, Blueprint detail, pipelines, lab keys. |
| Account | `15-login.png` | The desktop login plate. The capture pipeline skips login, so it had no frame at all. |
| iPhone | `30-ios-*.png` (26) | The whole phone shell: login, Home, Habits daily/weekly/monthly, Goals, Plan, To Do, Tracking, Lists, Inventory, Inbox, Quick Add, Bulk Add, From Notes, Phone Notes, BIM, Plan now, desk, hub, NFC, Speed Read, item detail. Twenty-one were rescued from `/tmp/ios-shots`; five came from a parallel run. |
| Data | `07-analytics-*.png` (16) | To-do pulse, Seasons, People, Text events, Text spans, Log, Wardrobe, Cycle phase, Summary, Produce research report, Texts Report, Graph, Atlas, Instagram, Browser, Health. The Data index also gained the **Texts** and **Sources** groups. |
| Home | `01-home-habits-season.png`, `03-home-todo-season.png`, `08-home-tracking-log.png` | The Habits Season key, the To Do Season span, and the Tracking log tab (which had a sidecar but no PNG). |

The 97 pipeline frames are unchanged. `08-home-tracking-log.txt` is no longer
an orphan: its PNG now exists.

## P0 — whole surfaces with no frame

| Surface | Reach | Code | Note |
|---------|-------|------|------|
| List content · **Photos** | Lists → open a list → display deck → Photos | `components/Lists/toolbar/ViewModeControls.tsx`, `list-content/ListContentGallery.tsx` | The deck has seven keys; only Default / Checklist / Spreadsheet are pictured. |
| List content · **Docs** | same deck → Docs | `list-content/ListContentDocuments.tsx` | No frame. |
| List content · **Det** | same deck → Det | `list-content/ListContentPanel.tsx` | `05-lists-details.png` is the folder table, not the list table. |
| List content · **Icon** | same deck → Icon | `list-content/ListContentPanel.tsx` | `05-lists.png` is the folder Icons view. |
| Lists search results | Lists toolbar search, type | `views/SearchResultsView.tsx`, `toolbar/ToolbarSearch.tsx` | Includes the "No matches for …" state. |
| Full-page item detail | Lists/Points → item → Back stack; sheet/module pop-out | `components/ItemDetail/ItemDetailPage.tsx`, `page/ItemDetailPageTaskInfo.tsx` | Not the popup: it has a Task Information card, an editing gate, and a split-steps composer. The README's "same editor" claim is wrong. |
| Inventory · phone layouts (6) | Inventory at ≤767px | `Inventory/phone/inventory-phone.tsx` and the five scene phones | Desk frames exist; the phone branch has none. |
| Agent bench | Agents desk → Agent bench; `/lab/agents` | `app/lab/agents/page.tsx`, `AgentBench.tsx` | The Agents desk is captured; the bench is not. |
| Scheduler · year / season / month / week boards | Scheduler → Funnel → span keys | `enhanced-scheduler.tsx` (`PeriodFunnelTab`) | Only Always and Day are pictured. |
| Setup / module dashboard that is not empty | Modules tab | `modules-panel.tsx`, `workspace/ModuleWorkspace.tsx` | `09-modules.png` shows "No workspaces yet"; the seed has no workspace cards. |

## P1 — major popups, settings, and states

### Home

| Surface | Reach | Code |
|---------|-------|------|
| Visual dashboard / widget strip, edit mode, Milled ↔ Dash | Home → strip under the date plate; **Edit**; **Widgets** style switch | `components/Home/home-dashboard.tsx`, `widgets/dashboard-cell.tsx` |
| Widget gallery and each widget's detail | Home → **Widgets** → Widget gallery; click a tile | `home-widget-catalog.tsx`, `widgets/gallery/*`, `home-widget-dialog.tsx` |
| Habits settings (6 pages), Habits BIMBY, Add/Edit Habit | Habits → **Settings** / **Chat** / **New habit** | `Home/Habits/settings-dialog.tsx`, `helper/habit-helper-dialog.tsx`, `daily-task-form-dialog.tsx` |
| Grade / output / good-days breakdowns | Panel → Week grade, Perfect tubes, Good day streak | `Home/Habits/dialogs/*breakdown*.tsx`, `good-days-dialog.tsx` |
| Plan settings, Paste Events, Add/Edit Event, Add Plan | Plan toolbar | `Home/Plan/dialogs/*`, `event-dialog.tsx`, `planned-action-dialog.tsx` |
| To Do settings, Session planner (Draft/Run/Review/Park), Add Task, Log done, Needs… | To Do fascia and row keys | `ToDo/fascia/TodoSettingsDialog.tsx`, `session-planner/*`, `ledger/AddTodoDialog.tsx` |
| To Do **Year** and **Other** spans | To Do → Year / Other | `ToDo/desk/todo-season-sheet.tsx`, `ranges/TodoRangeSheet.tsx` | Captured to `/tmp` in this pass but not saved because the sticky header duplicated mid-frame; recapture, do not re-use those PNGs. |
| Goals: New Objective, Objective detail, New/Edit Goal | Goals toolbar and cards | `Home/Goals/ObjectivesPanel.tsx`, `ObjectiveDetailDialog.tsx`, `GoalsContainer.tsx` |
| Tracking: Log activity, pen settings, view settings, Tag library, Helper, session debrief | Tracking palette and header | `Home/Tracking/log-activity-dialog.tsx`, `pen-settings/*`, `settings/*`, `tags/*`, `helper/*`, `session-debrief-dialog.tsx` |
| Tracking log: food detail, Spent Money book, shelf detail | Tracking log → a Food / Spent / shelf row | `tracking-log/food/food-detail-dialog.tsx`, `spending-dialog.tsx`, `log-shelf-dialog.tsx` |
| Day tubes, cycle detail, confirm planned, save unfinished, pause reason | Tracking grid / Day Log / stop / pause | `grids/day-tubes-dialog.tsx`, `cycle/cycle-detail-dialog.tsx`, `day-log/confirm-planned-dialog.tsx` |
| Start ritual (week–year), period review, Star Lord Report | Header **Rituals** | `components/Reviews/reviews.tsx`, `StartRitualDialog.tsx`, `StarLordReportDialog.tsx` |
| Focus bar, sitting end, task-clock pen picker | Start a task clock | `components/Focus/FocusBarDock.tsx`, `SittingEnd.tsx`, `TaskClockStarter.tsx` |

### Lists and item detail

| Surface | Reach | Code |
|---------|-------|------|
| List Settings (7 tabs) | Open list → **List Settings**, or click the title plate | `Lists/dialogs/EditListDialog.tsx` |
| Lists settings (library navigator, import/export, notes + ingest) | Lists toolbar → **Settings** | `Lists/lists-settings/settings-dialog.tsx` |
| New List, New Folder, Folder settings | Lists toolbar / folder context menu / select strip | `dialogs/NewListDialog.tsx`, `NewFolderDialog.tsx`, `EditFolderDialog.tsx` |
| Import wizard (JSON / CSV / TSV / Excel) | Lists toolbar → **Import** | `dialogs/ImportWizardDialog.tsx` |
| Merge lists and merge items (with confirm and field mapping) | Select lists or items → **Merge** | `MergeLists*.tsx`, `MergeItems*.tsx` |
| Orb picker ("Choose an Icon") | Inspector **Change Icon**; orb ★ / ✎ | `components/Icons/OrbPicker.tsx` |
| Add column, attribute settings | Spreadsheet display → Add column / column menu | `spreadsheet/AddColumnDialog.tsx`, `Lists/attributes/AttributeSettingsDialog.tsx` |
| Lists BIMBY window | Lists toolbar → **BIMBY** | `Lists/ListsBimbyHost.tsx` |
| Item settings panel, attribute settings | Item popup → gear; click an attribute name | `ItemDetail/dialogs/ItemSettingsPanel.tsx`, `attributes/AttributeSettingsDialog.tsx` |
| Item popup **Graph**, **Notes**, **Resources**, **History** | Item popup tab bay | `popup/PopupTabKeys.tsx`, `tabs/links/RichLinksPanel.tsx`, `PopupRecordTabs.tsx` |
| Cycle confirm, minimized dock, stacked popup | Dependencies loop; Minimize; item-reference chip | `dialogs/CycleConfirmDialog.tsx`, `chrome/ItemDetailDock.tsx`, `steps/StepItemStack.tsx` |
| Computer Project desk | Open an item whose type is Computer Project | `type-views/ComputerProjectDetail.tsx` |

### Scheduler, Operations, Modules

| Surface | Reach | Code |
|---------|-------|------|
| Schedule card detail (current and past triage) | Click a card title in any funnel board | `Scheduler/ScheduleCardDetail.tsx` |
| Filters & Sort open | Funnel → Filters & Sort | `Scheduler/SchedulerFilters.tsx` |
| Why-missed prompt | Push a past card; abandon an Operation stage | `Reviews/MissReasonDialog.tsx`, `enhanced-scheduler.tsx` |
| Operations: delete confirm, archived board, part page, empty board | Operations workspace and Settings | `Operations/OperationSettingsDialog.tsx`, `OperationsView.tsx`, `PartsPanel.tsx` |
| Modules: builder chooser, widget config, install package, upload HTML, settings, view editor, Workflows, Help, pop-out | Modules → Build module / Settings / Add view / Workflows / ? / Pop out | `Modules/workspace/Module*.tsx`, `WorkflowBuilder.tsx`, `HtmlUploadDialog.tsx` |

### Docs

| Surface | Reach | Code |
|---------|-------|------|
| Doc info sheet | Open doc → **i** | `Docs/DocInfoDialog.tsx` |
| Doc switcher | Open doc → ⌘O / title key | `Docs/DocSwitcher.tsx` |
| Link dialog | Select text → ⌘K | `Docs/LinkDialog.tsx` |
| Import sheet (Google Drive / Mac Notes / iPhone Notes) | Docs home → Import | `Docs/docs-import-sheet.tsx` |
| Graph and Network faces, graph settings | Docs toolbar → Graph / Network | `Docs/DocGraph.tsx`, `TextNetwork.tsx` |
| Connections rail (From / Unlinked / Topics) | Open doc → right rail | `Docs/TopicRail.tsx` |
| Full-screen editor: menus, outline, Scroll ↔ Pages, find bar | Open doc → Maximize / ⇧⌘F | `Docs/doc-menubar.tsx`, `doc-outline.tsx`, `doc-find-bar.tsx` |
| Selection menu, Doc Ask (Ask / Trace / Digest), phone format bar | Text selection; open doc → Ask; mobile Docs | `Docs/selection-menu.tsx`, `doc-ask-panel.tsx`, `phone-format-bar.tsx` |

### Shell, settings, capture

| Surface | Reach | Code |
|---------|-------|------|
| Friend details instrument (Today / Personality / Genius / Keepsakes / Journal) | Header Friend jewel → photograph; Gallery → Details | `friend-details/FriendDetailsPanel.tsx` |
| Mission sheet (offer → breakdown → first step → why → accepted) | Friend bubble → click the line | `friend-mission-sheet.tsx` |
| Friend gallery, request form, shuffle | Settings → Baby animal friend; jewel with no photo | `baby-animal-gallery.tsx`, `Settings/you/BabyAnimalFriendField.tsx` |
| Reminder bell and compose | System cluster → bell | `header-reminder-bell.tsx` |
| Ingest log, From Notes, Phone Notes | Settings → Imports → Notes and ingest (also Lists settings) | `capture-doors.tsx`, `ingest-log-dialog.tsx`, `notes-ingest.tsx`, `iphone-notes-store.tsx` |
| Inbox clarify / walk, batch keys (Apply list, Due, Delete, Select N), Helper, Bulk edit | Inbox row and footer | `inbox/clarify/clarify-dialog.tsx`, `inbox/dialogs/*`, `inbox/helper/*`, `inbox/bulk-edit-host.tsx` |
| Names mode nameplates and CODE DOCUMENTATION reader | System → ? on → CODE DOCUMENTATION | `AppHeader.tsx`, `UiNames/UiNamesHost.tsx`, `CodeDocs/CodeDocsViewer.tsx` |
| Settings bays: You, Appearance (Desktop PCB), Points rules, Data (Account, Data profile, Backup, Live sync), Imports (Message ingest, NFC, Phone sync, Screen Time, Instagram, Spotify), Library (Item Types, Second Brain), Help (Keyboard shortcuts) | Settings index | `Settings/SettingsDialog.tsx`, `settings-index.ts`, `Settings/**` |
| Terms gate | Logged-in account with stale terms | `Auth/TermsGate.tsx` |
| Global search Advanced panel and populated results | ⌘K → Advanced | `Search/GlobalSearch.tsx` |
| Boot / wait and save-failure banner | First paint; failed persist write | `machine-loading.tsx`, `PersistStatusBanner.tsx` |

## P2 — niche or drill-down

- Data drills: Correlation scatter, Log-metric dialog, Observatory row pick, Wardrobe open days, empty-chart frames.
- Item detail type desks: Log, Timeblock, Instagram, habit-linked.
- Spreadsheet fullscreen (in-app) and the `/popout` routes (sheet, module, texts).
- Lab rooms: `/lab/agents`, `/lab/geniuses`, `/lab/bim-flow`, `/lab/idea-swarm`, `/lab/swarm-vote`, `/lab/node-detail`, the BIMBY labs, `/lab/bim-tests`, `/lab/tests`, `/bim-chat-test`.
- Inventory: Closet add-piece form, Pharmacy bottle panel, Shopping source picker, Kitchen add form.
- Modules template interiors: Tidy, Film DNA, GradSearch, Speed Read, Sweep.
- Mobile cards that only render on the iPhone build: Location, Health, NFC; the desk Menu → Phone group; the keycap deck's number pad and text menu; the Phone Moon sheet and the Reviews sheet.
- Operations: past-part page, archived board, empty board, delete confirm (some are P1 above).

## Stale claims fixed

- **Nine tabs, not seven.** `docs/screenshots/README.md` and the manifest
  `GLOBAL_HEADER` said seven and omitted Inventory and Agents. The header now
  lists all nine, and the manifest says Inventory · Data · Agents.
- **Rituals, not Review.** The header group is Rituals. Capture is Now · Inbox ·
  **BIM** · Quick Add, not Now · Inbox · Quick Add.
- **System** holds Settings, Names, Search, and Reminders. The manifest now says so.
- **Data has seven groups**, including **Texts** and **Sources**, and 16 more
  views than the manifest listed. The manifest now names them.
- **Tracking has four tabs**, including Tracking log. The manifest said three.
- **The Tracking log orphan** (`08-home-tracking-log.txt` with no PNG) now has
  its PNG.
- **`app/page.tsx`** header comment now lists Agents in the tab set.

## Stale claims still open

- `docs/screenshots/README.md` says "missing — none", "stale — none", and
  "96 `.txt` sidecars". Those are counts of the 96 manifest rows, not of the
  folder. The status table needs a saved/ad-hoc status.
- The README's "Surfaces without their own file" table still says List/folder
  dialogs are "same chrome as `05-lists.png`" (they are not), calls the import
  key "CSV import" (it is **Import**, and takes Excel/TSV/JSON), and says the
  full-page item detail is "same editor as the popup" (it is a different shell).
- `20-dialog-settings.txt` names Desktop PCB, Item Types, Second Brain,
  Instagram, Spotify, and Shortcuts in its body but lists none of their source
  files under `SOURCE FILES`.
- Manifest descriptions name dialogs that no frame shows ("Widgets catalog is
  an overlay", "Physics opens a popup lab", "Add Event is a bounded dialog").
  A description is not coverage; mark planned captures **Planned** or stop
  describing them as pictured.
- Scheduler descriptions say the periods are Always / Year / Month / Week / Day
  and omit **Season**.
- `05-lists-content-*` say the display deck is five keys; it has seven
  (Default / Checklist / Icons / Det / Spreadsheet / Photos / Docs).
- `components/Lists/readme/architecture.md` still files a Lists kanban as a
  feature. Lists has no board; kanban is a Modules view.

## Pipeline blockers

These are why the gaps stayed gaps:

1. **One viewport.** `scripts/capture-screenshots.mjs` hardcodes
   `viewport: { width: 1440, height: 900 }`. There is no phone or tablet
   context, so every ≤767px surface is unreachable.
2. **No Inventory seed.** The capture seed writes tasks, modules, goals,
   habits, plans, tracking, and sleep. It writes no wardrobe, kitchen,
   pharmacy, bookshelf list, or shopping binding, so the six Inventory scenes
   capture as empty states.
3. **No login capture.** The pipeline runs with
   `NEXT_PUBLIC_BRAIN2_SKIP_LOGIN=1` and treats the login plate as an error.
   The plate and the terms gate need their own context.
4. **Only the manifest is captured.** A surface without a `SHOTS` entry and a
   capture step is invisible to `capture-screenshots`, even when its README
   description exists. Ad-hoc saves are now possible, but they do not keep
   themselves current.
5. **The seed is not the app.** `09-modules.png` says "No workspaces yet"
   although the "Itinerary Creator workspace" shot exists; the seeded dashboard
   and the seeded workspace disagree. A future pass should seed one workspace
   card on the dashboard.

## Order to close the rest

1. List content Photos / Docs / Det / Icon, search results, and full-page item
   detail. These are whole views a normal person hits.
2. Scheduler span boards and card detail; Operations part page; Modules builder
   and one populated dashboard.
3. Docs popups and the full-screen editor.
4. Settings bays, Inbox subdialogs, Friend details/mission, Reviews periods.
5. Phone Inventory layouts and the Agent bench.
6. Everything in P2.

Each one can land as a single `screenshot:add` call. A surface that should stay
current belongs in `scripts/screenshot-manifest.mjs` with a capture step, not
only in the reel.
