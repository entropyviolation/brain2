<!-- Part of `components/Lists/README.md`. Its Sections list names every part. -->

## Open-target state machine

List/folder/habit/smart views are opened via a reducer in `open-target.ts`:

| Action | Result |
|--------|--------|
| `OPEN_CATEGORY` | Open a list by id |
| `OPEN_SMART` | Open Daily/Weekly/Monthly smart list |
| `OPEN_HABITS` | Open habit shortcut |
| `OPEN_FOLDER_ALL` | Open folder All Items view |
| `CLOSE` | Return to folder browser |

Managed by `useListsNavigation`; auto-closes if the underlying category is deleted.
External jumps (item detail list chip, global search, Data) call
`applyListsNavigation` / `requestNavigateToList`, which persist state and fire
`cogs-navigate-to-list`. The hook applies `location` / `openTarget` in place — the
app shell no longer remounts `EnhancedCategoryView` via a nav key.

## Stores

| Store | Role |
|-------|------|
| `task-store` | Tasks, categories, folders |
| `lists-ui-store` | Home pins (`homePinned`), folder view, icon positions, per-location `iconLayoutMode` (`auto` / `freeform`), list Icons `listIconsDesktop` (per `openTargetKey`, default off, persist v7), hidden orbs, uncategorized filter, `hiddenItemTypeIdsByTarget` (persist v10). Item desktop positions use `items:${openTargetKey}`. Built-in singleton lists are added by `lib/home-system-lists.ts` and put back if removed |
| `habits-store` | Habits lists (`daily-habits-list.tsx`) |
| `folder-all-items` helpers | `lib/folder-all-items.ts` — All Items category sync; view prefs on the backing list, including Home All `__all-items__root` ([`FOLDER_ALL_ITEMS.md`](../FOLDER_ALL_ITEMS.md)) |

## Mount cost

_Last mapped: 2026-10-27._

Every task-store write re-serializes the whole vault (3.7 MB on a 6,900-item vault). In Electron it also re-parses it to count records before the hub POST (`lib/persist-storage.ts` `postHub`). So the idle shelf sync in `hooks/useListsShelfMaintenance.ts` must not write when nothing changed. The orchestrator calls that hook. The hook does not subscribe. `sameFolderTree` / `sameListShelf` (`lib/lists-shelf-sync.ts`) still bail out so a wash sync does not publish a new folder tree or list shelf, and `scheduleMaintenanceKey` still ignores title edits:

- `addListToFolder` / `removeListFromFolder` return the same state when the list is already filed (or not filed). Module Lists sync calls them for every module list on each mount.
- The Trip/Tidy import (`mergeImportedItem`) keeps an item's schedule once the record's day sits in `schedulePlacements`. Otherwise the import and the day rollover (`hooks/use-day-rollover.ts`) undo each other.
- The import does not re-create an item listed in `removedTaskIds`.

Global All rows: `selectGlobalAllItems` (`lib/module-lists.ts`) keeps the active set (not cleared, not hidden with Module Lists) in one pass and reuses that array when those rows did not change. The All grid count and the open list share it. Opening All Items paints from that membership. Past about 800 rows, item-only sort traits and the type-filter checkboxes fill in after the rows are up — the first paint does not read notes or attribute values. A long reading-row snippet looks at the front of the note. Details windows its rows. Spreadsheet and Details catalogs paint from list and type schemas first when the vault or the open set is past that same size, then read item payloads. Period ledger lists (`tasksForLedgerKind`) scan a cached pool of only scheduled or completed items. About 400 ledger lists still cost ~0.3 s whenever the All grid recomputes.

## Tests

| Location | Coverage |
|----------|----------|
| `hooks/__tests__/` | `useListsNavigation`, `useListsSearch`, `useListsSelection` |
| `toolbar/ToolbarSearch.test.tsx` | Typed text is not clobbered; resetKey clears |
| `navigation/__tests__/` | `FolderTree` |
| `dialogs/__tests__/` | `OrbPickerDialog` |
| `dialogs/InFoldersEditor.test.tsx` | Add/remove folders, Show nested (direct vs inherited), cycle guard, + New folder |
| `dialogs/EditListDialog.test.tsx` | Tabbed sheet (~940px; tests open the tab a person would), item count, Rules preset adds a draft rule, Bulk edit applies tags now and Undo reverts, In folders section, Save still writes name/color; habit routes quiet line and a sent / list-length row; Clear list confirm cancel / yes empties membership; folder All Items and Home All omit Delete / Clear / filing / links; item-type allowlist + orphan default Select |
| `dialogs/ConnectedListsEditor.test.tsx` | Connect A→B, mirror on B, unlink without mass-delete; searchable row picker + selected chip |
| `list-picker.test.tsx` | Rows, search, single/multi select, excludeIds, selected chips, Enter picks first hit, New list seeds from a search that names no list; multi checkbox is not nested in a button; row label click toggles. **Any list** pin clears the choice; a search that misses the pin hides it. Folder All: `cleaning: all` / `all cleaning` plate, bare `all` still finds a list named All, ambiguous folders stay separate |
| `item-picker.test.tsx` | Search filters, single id, multi ticks, long catalog asks to keep typing |
| `__tests__/open-target.test.ts` | Reducer transitions |
| `list-content/ListContentPanel.test.tsx` | Default reading rows; no item checkboxes unless selectMode (mixed completed+open); checklist keeps labeled Completed; All Items filters live in the inspector, not the item pane; select mode; Icons desktop off stays the flex grid; desktop on uses the velvet canvas; Default plain-text copy is read-only and copies names |
| `list-content/ViewFeatureBars.test.tsx` | A semantic search bar draws its label; typing ranks rows, leads with the attribute right after the name, lights hit terms, dims rows with no hit; clearing restores order |
| `list-content/ListContentDefault.test.tsx` | Unset = current chrome; custom hide type/date; Select ticks; no complete checkboxes |
| `list-content/ListContentChecklist.test.tsx` | Default = one Completed column; extra missed column only when configured |
| `dialogs/ChecklistViewSettings.test.tsx` | View mode settings host includes Default + checklist extra ticks |
| `dialogs/DefaultViewSettings.test.tsx` | Use default layout vs custom; hide type/date; extra attributes searchable / on-this-list first |
| `dialogs/list-properties/list-properties.test.tsx` | Type / Show / Hide maps onto `detailPanels` / `hiddenDetailPanels` (hidden wins, Details never hides); merged column table writes Details and Spreadsheet separately, vault folded until searched; safety cover keeps the action out of tab order until lifted |
| `lib/list-membership-rules.test.ts` (lib) | Auto-add: empty / disabled rules match nothing; due within N days and overdue; other lists, attributes, tags, done; manual removal never re-added; sync removes only rule-added items; store fills on save and on create |
| `dialogs/DetailsViewSettings.test.tsx` | Details picker lists attrs; persist `detailsColumns` only; spreadsheet selection unchanged |
| `list-content/ListContentDetails.test.tsx` | Default schema columns; persisted order including built-ins; empty = Name only; no complete/missed ticks; Select checkboxes only when selectMode |
| `list-content/ListContentSpreadsheet.test.tsx` | Persist `sheetConfig.columnWidths` per list; header chrome |
| `list-content/SheetFullscreen.test.tsx` | Fullscreen enter/exit; Esc; one live grid; commit on close |
| `list-content/sheet-fullscreen.test.ts` | `commitFocusedSheetEdit` blurs a focused field |
| `toolbar/ListsToolbar.test.tsx` | Completed / Missed Opportunities buttons gone; New / Settings / Select remain |
| `toolbar/ViewModeControls.test.tsx` | Gravity ModeKey LED On/Off; gear settings does not flip on/off; Reset + Skip while on |
| `toolbar/SelectionToolbar.test.tsx` | Select mode control strip beside Add to folder; Duplicate selection; folder search filters |
| `lib/lists-duplicate.test.ts` | Bulk name parse; copy naming; settings vs settings+contents plans |
| `lib/lists-clipboard.test.ts` | Clipboard payload filter; Same vs Copies paste; keyboard guard (checkbox/radio allowed); surface-active gate |
| `lib/folder-selection.test.ts` | Destination exclusions + sibling-first order |
| `views/SearchResultsView.test.tsx` | Select mode toggles folders/lists/items instead of navigating |
| `lib/velvet-icon-grid.test.ts` | Column count = floor((W−pad)/C); LTR fill; freeze moves one key; freeform does not re-pack siblings; auto still packs; sparse drag is not auto |
| `lib/list-icon-pile.test.ts` | Fixed-dt; freeze reshape; floor bounce; grab/throw/held; motionPos clear; finalize without compact morph |
| `lib/list-icon-pile-camera.test.ts` | Floor-pin pan; overview/follow floor clamp; scale easing; pointer→world invert; settle scroll |
| `lib/list-icon-gravity.test.ts` | Pair weights; gains/G identity; grab kinematic; throw/stir; heavier rest closer; snapshot Reset; reduced-motion settle; `settleGravityField` / time-sliced `settleGravityFieldSlice`; Skip honors current globalG + source gains; edge cap + large-N build budget; idle swirl re-energize (why Skip freezes) |
| `dialogs/GravitySettingsDialog.test.tsx` | Global G + source sliders; Reset to defaults; Done closes; does not flip Gravity on/off |
| `toolbar/ViewModeControls.test.tsx` | Gravity On/Off LED language; gear settings separate; Reset + Skip to stable visible only while Gravity on |
| `lib/list-icon-gravity-paint.test.ts` | Glow / held / hot chrome attributes |
| `lib/list-icon-force-links.test.ts` | Weight→opacity/width; curved path bulge; stroke budget keeps heaviest; proximity edges; fling sample prune |
| `lib/list-icon-force-links-overlay.test.tsx` | Overlay heavy pulse vs reduced-motion static; PhysicsJuice gravity mount from tasks |
| `lib/lists-ui-store.test.ts` (under `lib/`) | Desktop flag migrate v6→v7 stays off and keeps folder `iconPositions`; v8 Gravity default off; Desktop off clears Gravity; item `commitIconLayout` does not touch a folder key |
| `views/FolderViewIcons.test.tsx` | Drag one icon → sibling `left`/`top` unchanged; canvas stays freeform (not CSS flow); default pack fills width; reduced-motion skips organize trail canvas; motion mounts trail without changing packed coords |
| `views/FolderViewList.test.tsx` | Search pin; select mode; folder context rename |
| `lib/lists-location-choice.test.ts` | Search clears before folder navigation |
| `__tests__/enhanced-list-view.integration.test.tsx` | Open list, search, Quick Access clears search, quick-add, complete; Default reading rows + list-name inner caption + inspector facts; caption one-list search (names vs All fields); Default Sort persists on the list (no sidebar Delete); List Settings has Clear list + Delete; folder All Items List Settings persists view prefs without delete; item/list merge stamps tombstones (in-list and **search-result** Select) |
| `enhanced-list-view.test.tsx` | Smoke tests (title bar, search, settings); search-clear on Quick Access / folder tree; status This folder / Tree labels; toolbar separators |
| `e2e/lists.spec.ts` | Playwright critical paths (`npm run test:e2e`) |
| `e2e/item-types-detail.spec.ts` | Furniture/Book detail (no Schedule tab) + pages-read implied action |

Also: `lib/string-utils.test.ts` for hash helpers used by icon layout and orb selection.

Run unit/integration tests: `npm test`. E2E requires dev server (started automatically by `playwright.config.ts`).

## Plans for Lists chrome

- Clickable Address crumbs (and an Address / Search tab pair like Explorer) so the sunken path is a control, not only a label. _Last mapped: 2026-10-29._ The phone **Address** label already opens and closes the folder tree. Crumb clicks are still planned. Wide desktop keeps the plain label.
- Snap-to-grid while dragging with Shift, matching the packed cell size (freeform stays the default after a drag; snap is opt-in).
- A pip click that does **not** become a hidden complete checkbox (status lamp stays a lamp). See [`DEFAULT_VIEW.md`](../DEFAULT_VIEW.md).
- More checklist checkbox variables (cancelled, deferred) if a list wants them — [`CHECKLIST.md`](../CHECKLIST.md).
- Quick Access pins beyond Home / All / Item Types / Module Lists (user-chosen folders) without growing the sidebar into a second tree. Item Types itself is the virtual type folder, not a user pin.
- Badge in the folder tree when a list is filed in more than one folder (see [`LIST_FOLDERS.md`](../LIST_FOLDERS.md)).

## Related sync

`lib/scheduled-lists-sync.ts` keeps Next Actions period To Do smart lists, the Scheduled folder hierarchy, and each period's To do, Done, and Undone lists in sync. `lib/archive-lists.ts` keeps **Completed** / **Missed Opportunities** membership on `Task.lists`. Details: [`CHECKLIST.md`](../CHECKLIST.md).

**From Notes** (Settings and Lists settings) can auto-create folder **Mac Notes** and list **notes to ingest** (`lib/apple-notes.ts` `ensureIphoneNotesIngestDestination`) when a note is parked for later bulk-add. Parked items store the full note body. Listing talks to Notes.app on this Mac (Electron IPC or localhost `/api/notes`), walking folders instead of one library-wide query. The ingest dialog can be closed while that first listing is still running; reopen **From Notes** to return to the same session.

<!-- MODULE LISTS IMPORT (data lane — merge-friendly; UI workers: do not rewrite this block) -->

## Module Lists import

Tidy chores, Trip days, and other module-created lists file under **Module Lists /
{Module} Lists**. Tidy areas become nested lists under **Whole house** with full
priority / estimate / actual / completed / subtask fields. Details, field map,
merge rules, and future plans: [`MODULE_LISTS.md`](../MODULE_LISTS.md).

<!-- /MODULE LISTS IMPORT -->

<!-- LIST LINKS (settings lane — merge-friendly; icon/display workers: do not rewrite this block) -->

## Connected lists

Two lists can share **membership** without one being a child of the other
(`List.linkedTargetListIds`, not `parentListId`). In **List Settings**,
**Connected lists** uses the shared searchable `ListPicker` (same as item **in
lists** — rows, search, selected chip) plus a direction. Full model
(directions, exclusions, unlink, future plans): [`LIST_LINKS.md`](../LIST_LINKS.md).

<!-- /LIST LINKS -->

## Photo gallery display

_Last mapped: 2026-10-23._ `LIST_DISPLAY_MODES` has a sixth mode, `gallery` (`list-content/ListContentGallery.tsx`). It is not a pick in List Settings: a list whose types include `photo` (`lib/photo-types.ts`) offers it automatically and opens on it by default. Other lists and smart lists hide it.

_Last mapped: 2026-10-23._ A sixth/seventh display, `documents` (`ListContentDocuments.tsx`, a shelf of covers with preview text), is offered the same way for lists that allow `document` (`lib/document-types.ts`). Both galleries share `MediaAddBar.tsx`: drop files, or type a description and/or choose files, then Add. `lib/media-ingest.ts` stores bytes in attachments, reads photo size and file date, and for PDFs renders page 1 as the cover (pdfjs, worker from unpkg like `bank-statement.ts`). Text files fill `docExcerpt`. A Document can also be only a pointer (`docUrl`, no file).

_Last mapped: 2026-12-01._ **Default item type drives the open list.** The row label (Add Photo, Bulk add photos, inspector Type, empty text) comes from the list's default type when the list has no own label (`getItemLabel` takes the types). Saving List Settings with a new default of Photo or Document switches that list's display to Gallery or Documents (`handleEditCategory`). **Files drop anywhere.** When a list takes files (`listTakesFiles` in `lib/media-ingest.ts`: it allows Photo or Document, or its default type has an image or file attribute), the whole list pane is a drop target in every display, empty or not, and the add row has **Add files…**. Several files make several items. A picture goes to Photo if the list allows it, any other file to Document, else into the default type's own image or file attribute (`attrsForDroppedFile`). The gallery bars stop the drop so a file is not added twice.
