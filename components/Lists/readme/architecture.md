<!-- Part of `components/Lists/README.md`. Its Sections list names every part. -->

## Architecture

_Last mapped: 2026-10-27._

`enhanced-list-view.tsx` (`EnhancedCategoryView`) is the client **orchestrator** (710 lines). It subscribes to the task vault (`tasks`, `lists`, `folders`), item types, goals count, modules, and a wide slice of `lists-ui-store`. Any of those updates re-renders the toolbar, folder tree, open view, inspector, and dialogs that stay mounted. It composes `board/` and the Lists hooks. The `.fm-window` root stays in this file: `data-ui-name="Lists"` with a one-line `data-ui-help` and `data-ui-docs` pointing here (Names overlay). Dialog roots (`List settings`, `Lists settings`, `Folder settings`, `New list`, `New folder`) and the right-rail **List inspector** (`board/lists-inspector.tsx`) / **Sheet fullscreen** overlay carry the same docs path so Names can read them on popups. Other rooms still import `EnhancedCategoryView` from `enhanced-list-view.tsx`. The public `onTaskSelect` prop stays on the signature and is not called. State logic and UI are split into focused, testable modules:

```
components/Lists/
├── enhanced-list-view.tsx         # Orchestrator — store subscriptions, hook calls, fm98 shell
├── MODULE_LISTS.md                # Module Lists import: Tidy/Trip field map, merge, plans
├── LIST_LINKS.md                  # Connected lists: membership links, exclusions, unlink
├── LIST_RULES.md                  # Auto-add rules: lists that fill themselves (type, other lists, due within N days…)
├── LIST_FOLDERS.md                # List↔folder filing: many folders, Show nested, cycle guard
├── FOLDER_ALL_ITEMS.md            # Folder All Items aggregate + List Settings view prefs
├── SPREADSHEET.md                 # Columns, add-column, keyboard, fullscreen, header chrome, blank sort, width persist
├── CHECKLIST.md                   # Checklist ticks + Next Actions Completed / Missed lists
├── DETAILS.md                     # Details table columns (`List.detailsColumns`)
├── DEFAULT_VIEW.md                # Default reading-row chrome + per-list Default view settings
├── types.ts                       # OpenTarget, GridEntry, …
├── constants.ts                   # SMART_LISTS, LIST_TEMPLATES, PRESET_ICON_POSITIONS
├── open-target.ts                 # openTargetReducer + openTargetKey helpers
├── lib/icon-utils.tsx             # orbFor, iconFor, folderFor, FolderGlyph, entryIconSrc
├── lib/velvet-icon-grid.ts        # Pack-to-width grid, freeze-on-drag, auto vs freeform, listDisplayCaption
├── lib/velvet-icon-grid.test.ts   # Pack, freeze, auto vs freeform, caption
├── lib/list-desktop-canvas.ts     # Desktop ↔ JSON Canvas (.canvas): export icons + ItemLinks, import by id then title
├── lib/list-desktop-canvas.test.ts # Round trip by id; Obsidian file/text nodes by title; groups skipped; shift to pad
├── lib/list-icon-pile.ts          # List Icons PILE UP: fixed-dt rect physics, grab/throw, freeze-on-resize
├── lib/list-icon-pile-camera.ts   # Flight camera + pointer→world; overview → follow → settle
├── lib/list-icon-pile.test.ts     # Feel pack, grab/throw, freeze reshape, motionPos clear
├── lib/list-icon-pile-camera.test.ts # Scale easing; follow pan; pointer invert; settle scroll
├── lib/list-icon-gravity.ts       # Gravity field: weighted springs, gains/G params, grab/throw/stir, swirl, Reset + time-sliced settleGravityFieldSlice (Skip uses current settings)
├── lib/list-icon-gravity.test.ts  # Weights, gains/G identity, grab kinematic, throw/stir, rest length, snapshot Reset, Skip settle
├── lib/list-icon-gravity-paint.ts # Heavy-node glow / held / hot DOM chrome
├── lib/list-icon-gravity-paint.test.ts
├── lib/list-icon-gravity.css      # Grab cursor, hover, mass glow bands
├── lib/list-icon-physics-juice.tsx # Thin host: Gravity cords + PILE proximity (DOM-sampled)
├── lib/list-icon-force-links.ts   # Pure cord geometry + weight→stroke mapping + proximity edges
├── lib/list-icon-force-links-overlay.tsx # SVG overlay (pointer-events none; pulse unless reduced motion)
├── lib/list-icon-force-links.css  # Cord sheen / heavy pulse; fling ghost layer styles
├── lib/list-icon-force-links.test.ts # Edge geometry, weight mapping, proximity, fling helpers
├── lib/list-icon-force-links-overlay.test.tsx # Mount fixture for gravity/pile agents
├── lib/list-icon-fling-juice.ts   # Grab/grabbing class names + ghost-trail sample helpers
├── lib/lists-location-choice.ts   # Clear search when the user chooses a folder location
├── lib/lists-location-choice.test.ts # Choice clears search and keeps the location
├── lib/lists-shelf-sync.ts        # Shelf equality and the maintenance key (title edits do not rerun it)
├── lib/lists-shelf-sync.test.ts   # Shelf equality and the maintenance key
├── lib/open-list-chrome.ts        # Pure open-target name, icon, and offered displays
├── lib/open-list-chrome.test.ts   # Name, icon, and offered displays
├── attributes/
│   ├── helpers.ts                 # value coercion, effectiveDef, mergeListAttributes, formatAttributeValue
│   ├── AttributeSchemaEditor.tsx  # Define a list's attribute schema
│   ├── AttributeSettingsDialog.tsx # One-attribute popup (spreadsheet header; reuses schema editor)
│   ├── AttributeValueField.tsx    # Per-type single-value input
│   └── AttributeValuesEditor.tsx  # Schema-driven + ad-hoc value editors
├── hooks/
│   ├── useListsNavigation.ts      # Location, openTarget reducer, navTo, openEntry; syncs `cogs-navigate-to-list` in place (no remount)
│   ├── useListsSearch.ts          # Search term + reset key + filtered folders/lists/tasks (item hits capped)
│   ├── useListsDragDrop.ts        # Drag-and-drop state and handlers
│   ├── useListsSelection.ts       # Select mode + bulk list selection
│   ├── useListsTaskActions.ts     # Task create, complete, missed-opportunity, bulk-add helpers
│   ├── useListsShelfMaintenance.ts # Dedupe, hydration, idle shelf sync. Does not subscribe. Equality bail stays
│   ├── useListsShelf.ts           # Task index (prev ref), getters, grid entries
│   ├── useOpenListItems.ts        # Open-list pipeline: membership, type filter, caption search, shownTasks
│   ├── useListsClipboard.ts       # Window copy/paste. Surface ref stays on the orchestrator
│   ├── useListsCreate.ts          # New list and new folder, including the search-text seed
│   ├── useListsDuplicate.ts       # Duplicate selection, folder, or list
│   ├── useFolderContextMenu.ts    # Folder menu state and in-place rename
│   ├── useListsImport.ts          # Import and Import Items: file pick, parse, writes. Hidden file input stays in the window
│   ├── useListsSelectionActions.ts # Placement, select-all, delete, merge. One placement computation
│   └── useListsIconChrome.ts      # Icon picker, folder organize epoch, list-desktop epochs
├── board/                         # Interior. Not a public door
│   ├── lists-title-bar.tsx        # Title bar. Minimize and Maximize have no onClick. Phone: long titles play, then open
│   ├── phone-led-title.tsx        # Phone title: tap to play, tap to open the bar, tap to close
│   ├── phone-led-title.test.tsx
│   ├── use-phone-lists-layout.ts  # iOS shell or max-width 767px. Wide desktop is false
│   ├── lists-address-bar.tsx      # Address status row. Phone: the label toggles the folder tree
│   ├── lists-address-bar.test.tsx
│   ├── lists-status-bar.tsx       # This folder, Tree, Smart lists, period-ledger checkbox
│   ├── lists-select-strip.tsx     # Select strip and the band measure (+ 3 for the margin)
│   ├── list-inner-caption.tsx     # Caption keys. Search state stays in useOpenListItems
│   ├── lists-inspector.tsx        # Four exclusive inspector branches
│   ├── lists-main-pane.tsx        # Search, habits, objectives, open list, then folder views
│   └── lists-dialog-host.tsx      # Dialogs and popups beside the window
├── navigation/
│   ├── FolderTree.tsx             # Sidebar: Quick Access (Home / All / Item Types / Module Lists) + folder tree
│   └── BreadcrumbNav.tsx          # Address bar breadcrumb text
├── views/
│   ├── FolderViewIcons.tsx        # Velvet desktop: JS pack-to-width until a drag; then freeform freeze. Drag offset is a transform; positions are left/top. Under 60 icons, all paint; at 60 or more, a scroll band
│   ├── folder-view-icons-trail.css # Auto-organize: fading cursor/snowflake stamps along the sweep
│   ├── FolderViewIcons.test.tsx   # Drag one icon → siblings stay; auto still packs; reduced-motion skips trail
│   ├── FolderViewList.tsx         # List view for folders
│   ├── FolderContextMenu.tsx      # Folder right-click menu + in-place rename input
│   ├── FolderViewDetails.tsx      # Details table for folders
│   ├── FolderViewCards.tsx        # Classic cards board
│   └── SearchResultsView.tsx      # Global search results; Select mode for merge/move/all
├── list-content/
│   ├── ListContentPanel.tsx       # Wrapper: add-item, bulk-add, Default plain-text copy, Default Sort plate, display switch. Reminders uses reminder-quick-add
│   ├── ListSortControl.tsx        # Default Sort plate: house milled picker (portaled metal menu, not the OS popup) + direction key
│   ├── ListCaptionSearch.tsx      # Open-list caption: stamped key glyphs + one-list search field (right half of the caption)
│   ├── reminder-quick-add.tsx     # Reminders compose (Lists + header): name, when (+ shell quick chips), repeat (incl. weekdays/month/year/moon), Text me, Persistent, and (iPhone app only) Add to iPhone Reminders
│   ├── AllViewCheckboxFilter.tsx # Folder/global All + type show/hide filter + Select all / Deselect all
│   ├── use-windowed-slice.ts      # Visible-row window for long lists (default, checklist, details)
│   ├── ListContentDefault.tsx     # Default: reading rows (pip + orb + name + type/meta; honors List.defaultView)
│   ├── ViewFeatureBars.tsx        # View features on top of Default (List.defaultView.features): semantic search bar, ranking, lead cell with hit terms
│   ├── ListContentChecklist.tsx   # Checklist with complete checkbox
│   ├── ListContentIcons.tsx       # Per-item icon grid (✎ change icon). Desktop off: CSS flex wrap + HTML5 filing drag
│   ├── ListContentIconsDesktop.tsx # Desktop on: velvet free-drag, Auto-organize, Gravity (+ Reset / Skip to stable / settings knobs), PILE UP. Inspector Desktop rocker + Export / Import Canvas
│   ├── ListContentDetails.tsx     # Table/details mode; columns from List.detailsColumns
│   ├── InstagramProfileKey.tsx    # Visit profile key on Instagram Account rows (Default row end, Details Actions)
│   ├── ListContentSpreadsheet.tsx # Spreadsheet grid (wraps SheetGrid + in-app fullscreen)
│   ├── ListContentGallery.tsx     # Photo tiles; offered when the list allows `photo`, and the default then
│   ├── ListContentDocuments.tsx   # Document covers and excerpt; offered when the list allows `document`
│   ├── MediaAddBar.tsx            # Galleries' drop / describe / choose-files bar, and `MediaDropZone` (drop anywhere in every display)
│   ├── ListContentSpreadsheet.test.tsx # Width persist + centered header chrome
│   ├── SheetFullscreen.tsx        # Win95 maximized child window (`data-ui-name="Sheet fullscreen"`) around the live grid
│   ├── SheetFullscreen.test.tsx   # Fullscreen enter/exit, Esc, one grid, commit on close
│   ├── sheet-fullscreen.ts        # commitFocusedSheetEdit / isEditingField
│   ├── sheet-fullscreen.css       # Near-viewport overlay (not OS fullscreen)
│   ├── sheet-fullscreen.test.ts   # Blur-to-commit helper
│   ├── ListMissedButton.tsx       # Too-late control beside complete
│   ├── kanban-utils.ts            # Pure column helpers for the Modules Kanban view (see kanban.README.md)
│   └── types.ts                   # Shared list-content prop interfaces
├── dialogs/
│   ├── NewListDialog.tsx          # Create list (`data-ui-name="New list"`); optional bulk create lists (one name/line). Cancel / Create are `Keycap` word keys (`mod` / `primary`). Item template **Photo gallery** sets `itemTypeId`/`itemTypeIds` to Photo, so the list opens in the Gallery display (2026-11-24)
│   ├── NewFolderDialog.tsx        # Create folder (`data-ui-name="New folder"`); optional bulk create folders
│   ├── new-dialog-fields.tsx      # Shared New List/Folder chrome: BulkNamesField, ScheduleableSwitch, PlacementModeRadios
│   ├── EditListDialog.tsx         # List settings (~940px tabbed sheet: General · Places · Items · Rules · Views · Bulk edit · Behavior): item-type allowlist + default, New type…, habits, In folders, child/connected lists, auto-add rules, bulk edit, Duplicate/Clear/Delete; All Items view-prefs only
│   ├── list-properties/           # The sheet's furniture: monitor, Places map, panel switch, view cards, column table, safety cover, MembershipRulesEditor, BulkEditPanel, list-properties.css
│   ├── ListHabitRoutes.tsx        # Derived habit titles and roles on that settings dialog
│   ├── InstagramListsSettings.tsx # Same Instagram import as Settings; honest login note (those two lists only)
│   ├── EditFolderDialog.tsx       # Folder settings: parent/children editor, Duplicate folder, pin/All/scheduler
│   ├── FolderRelationsEditor.tsx  # Folder parent + child folders/lists; faint “auto” on auto-created rows
│   ├── ListChildrenEditor.tsx     # Nested child lists (`parentListId`) in List settings
│   ├── DuplicateSelectionDialog.tsx # Settings only vs settings+contents (select strip + settings)
│   ├── PasteSelectionDialog.tsx   # Cmd/Ctrl+V: Copies vs Same lists / folders
│   ├── GravitySettingsDialog.tsx  # Gravity field knobs (G + source gains); UI-only; does not toggle on/off
│   ├── GravitySettingsDialog.test.tsx
│   ├── MergeConfirmDialog.tsx     # Shared merge confirm copy (items vs lists); wrappers keep stable imports
│   ├── MergeItemsConfirmDialog.tsx # Thin wrapper → MergeConfirmDialog(entityLabel="items")
│   ├── MergeListsConfirmDialog.tsx # Thin wrapper → MergeConfirmDialog(entityLabel="lists")
│   ├── MergeFieldGroup.tsx        # Shared merge radios / keep-all / membership toggles (plans stay in dialogs)
│   ├── MergeItemsDialog.tsx       # Item merge plan UI (ItemMergePlan)
│   ├── MergeListsDialog.tsx       # List merge plan UI (ListMergePlan)
│   ├── ChecklistViewSettings.tsx  # View mode settings host (Default + Checklist + Details + Spreadsheet)
│   ├── DefaultViewSettings.tsx    # Default view mode settings → List.defaultView
│   ├── ColumnPickerPanel.tsx      # Shared searchable column checklist shell (Details + Spreadsheet)
│   ├── DetailsViewSettings.tsx    # Details column picker → List.detailsColumns (not spreadsheet)
│   ├── SpreadsheetViewSettings.tsx # Spreadsheet columns → List.sheetConfig.columnIds
│   ├── InFoldersEditor.tsx        # Searchable folder membership + Show nested (direct vs inherited); faint “auto”
│   ├── ConnectedListsEditor.tsx   # Membership links: pick a list + direction (not nesting)
│   ├── ListRulesEditor.tsx        # Per-list rules + implied actions (logAction / incrementHabit)
│   ├── ImportWizardDialog.tsx     # Import wizard: Source, Fields, Match (Import Items only), Review
│   ├── ImportWizardDialog.test.tsx # Walks both modes; merge plan
│   └── import-wizard.css          # Wizard steps, field and match tables
├── toolbar/
│   ├── ListsToolbar.tsx           # Main toolbar — New / View / Organize (no archive buttons). _2026-11-02:_ every key on both rows is a house keycap on desktop (`filemanager98.css`, end of file): silver default, `fm-cap-mod` grey (Import, Settings), `fm-cap-seafoam` (New List), `fm-cap-cornflower` (New Folder, BIMBY); a latched key (Select, view/display, Gravity) stays CRT glass. The phone keeps its own cap rule. _2026-11-02:_ a BIMBY key (chat icon) after Select
│   ├── ListsHelperKey.tsx         # Helper key: opens the Lists BIMBY chat (`components/Lab/ListsHelper/`) in a dialog, starting in the open list
│   ├── ToolbarSearch.tsx          # Local search field — never overwritten by filter results
│   ├── SelectModeActionChrome.tsx # Shared select strip actions (count, keep/move, merge/delete); dest picker slotted
│   ├── SelectionToolbar.tsx       # Select mode control strip (beside Add to folder; Duplicate selection)
│   ├── ItemSelectionToolbar.tsx   # Item select: merge, move, add to lists
│   └── ViewModeControls.tsx       # Display/View mode deck (latching `Keycap` from components/chrome on phone and desktop, 2026-11-30; Gravity ModeKey LED On/Off + gear settings; captions via listDisplayCaption)
├── __tests__/                     # Integration + open-target reducer tests
├── filemanager98.css              # Scoped Lists Explorer skin (`.fm98`): milled fascia frame; velvet/orbs untouched; type floor 10px, reading chrome 11–13px
├── lists-settings/                # Global Lists settings
│   ├── settings-dialog.tsx        # Dialog: notes and ingest, library navigator, import/export
│   ├── lists-settings-nav.tsx     # Library navigator inside global Lists settings
│   └── lists-settings.css         # Navigator well: search, breadcrumb, drag rows
└── …                              # attribute-editor, list-picker (+ css), item-picker, daily-habits-list, objectives-list
```

Related pure helpers in `lib/`:

| File | Purpose |
|------|---------|
| `lib/lists-grid-entries.ts` | `buildGridEntries()` — folder/list grid entries (Map-keyed, no duplicate entries). A folder with `contentsOrder` paints that mix after All Items. |
| `lib/lists-navigator.ts` | Lists settings library: place order, search, drag into/out of folders and sublists. Writes `Folder.order`, `Folder.contentsOrder`, and `List.order`. |
| `lib/folder-tree.ts` | Nested folder sidebar tree (`buildFolderTree` / `flattenFolderTree`), editable-folder guards, scheduled-folder sort. `order` on both folders beats the name sort. |
| `lib/folder-membership.ts` | Direct `Folder.listIds` (a list may be in many folders) + inherited ancestors for **Show nested** |
| `lib/string-utils.ts` | `hashString`, `hashIconSlot` — stable orb/slot indexing |
| `lib/folder-all-items.ts` | Per-folder **All Items** category sync |
| `lib/scheduled-lists-sync.ts` | Next Actions period To Do smart lists, nested scheduled folders, and per-period To do / Done / Undone lists (`To do 8/31-9/6`, `Done 8/31`, `Undone 8/31`) |
| `lib/archive-lists.ts` | Completed / Missed Opportunities real-list membership |
| `lib/checklist-checkbox-vars.ts` | Default Completed-only checklist columns; extra ticks sanitize |
| `lib/details-columns.ts` | Details table column ids (`List.detailsColumns`); catalog shared with spreadsheet, persist is not |
| `lib/default-view-prefs.ts` | Default reading-row chrome: unset = built-in layout; `List.defaultView` custom show/hide + extra meta. **Tags** stay off by default — they are item names; a bead appears when a name is also a Tracking tag (hint in Default view settings). |
| `lib/list-links.ts` | Connected-list membership (`List.linkedTargetListIds`) — not nesting |
| `lib/lists-duplicate.ts` | Duplicate folder/list plans (settings vs settings+contents), bulk name parse, faint-auto helpers |
| `lib/lists-clipboard.ts` | In-app select-mode clipboard payload + paste (Copies vs Same); keyboard guard (text fields/dialogs only — not checkboxes/radios); visible-surface gate |
| `lib/folder-selection.ts` | Destination folders for select strip (sibling-first when a folder is open) |

`buildListsTaskIndex` in `lib/lists-task-index.ts` returns the previous index object when every per-list array and every smart-list array was reused and the totals and active count still match. A title edit keeps that same index object when the edited task is not a member of those arrays; replacing a listed task returns a new index even though its list ids are unchanged.

### What mounts

Each display mounts a different slice of the open folder or list. **Select All** uses the full data arrays (`openTasks`, `entries`, `searchResults`), not the mounted slice. A hidden desk collapses the Default and Checklist window to the overscan, so a long list under item detail keeps that overscan mounted.

| Display | What mounts |
|---------|-------------|
| Default, Checklist | `useWindowedSlice` — fixed row height, overscan, spacers. Scroll listener is passive. |
| Spreadsheet | `SheetGrid` windows rows and keeps the editing or active row mounted. Filter and sort run on the full task array. |
| Icons (inside a list) | Desktop off: every task, wrapping flex grid. Desktop on: all icons under 60; at 60 or more, a scroll band (same cull as folder Icons). PILE UP paints the full set while the orbs fall. |
| Details | Every task × every column. No window. |
| Folder Icons | All icons under 60. At 60 or more, a scroll band. Drag offset is a transform; positions are `left` / `top`. |
| Folder List, Folder Details | Every entry. |
| Folder Cards | First 12, then more per frame. Off-screen cards use `content-visibility: auto`. |
