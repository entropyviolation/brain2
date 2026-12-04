## Agent card

_Last mapped: 2026-10-27_

The Lists tab is the file manager for folders, lists, and items. One row is the same item the rest of the second brain can open. Visual work follows `docs/DESIGN_STYLE.md`. Lists is the visual standard.

Write door: list and folder records commit in `lib/task-store.ts` (`updateList`, `setLists`, `setFolders`). An existing item uses `commitItemEdit` (`lib/commit-item-edit.ts`), which persists through `updateTask`. `setTasks` is the bulk replace for merge and import. Other rooms import `EnhancedCategoryView` from `enhanced-list-view.tsx`.

Readers that must stay in step: Scheduler, Tracking, Modules, Reviews, Data, and Home To Do. The shell (`app/page.tsx`) and Mobile (`components/Mobile/MobileApp.tsx`) mount `EnhancedCategoryView`.

Test: `npx vitest run components/Lists/__tests__/enhanced-list-view.integration.test.tsx`

Plan: `docs/archive/LIST_SETTINGS_REDESIGN.md` (list settings sheet; shipped, this README is the behavior).

Do not touch: the desktop velvet photograph and photographed orbs. Phone Icons velvet is the 132px tile (`public/newvelv-tile.jpg`). The Module Lists import block and the Connected lists block. Hooks in `hooks/` stay inside this folder. Keep this one write door.

# `components/Lists/` — Lists (File Manager)

_Last mapped: 2026-10-28_

**Purpose.** The Lists tab is the file manager for folders, lists, and items. One row is the same item the rest of the second brain can open. On a phone (the iOS shell, or a window at `max-width: 767px`) the sidebar stacks under the list, pin and rename stay visible, fields are 16px, and list dialogs are bottom sheets. A long window title or list caption plays across the black bar on the first tap, opens downward on the next tap, and closes on the tap after that. **Import** is hidden. Up, New List, New Folder, Settings, and Select are pale keycaps. The Display and View codes share one short line. The folder tree has no per-row gear; Folder settings stay in the right-rail inspector and the context menu. Tree expand arrows are bare triangles. Sidebar and inspector buttons wear the same house keycap as the toolbar. The **Address** row is a slim brushed-metal strip: a dark charcoal ADDRESS plate and a black CRT field with the path in glowing green capitals and a trailing `›` (`.fm-address-bar` in `filemanager98.css`; the count status bar keeps its old look). The **Address** label opens and closes the folder tree on the phone. The Icons star and pencil stay in the outer corners: a 44px hit with a small disc, so the orb and the name stay clear. Phone Icons velvet repeats `public/newvelv-tile.jpg` at 132px (the even weave). Desktop velvet stays one cover of `public/newvelv.jpg`. A wide desktop window does not get this phone chrome.

**Invariant.** Lists is the visual standard for the app. See `docs/DESIGN_STYLE.md`.

**Write door.** List and folder records commit in `lib/task-store.ts` (`updateList`, `setLists`, `setFolders`). An existing item uses the door in `lib/README.md`: `commitItemEdit`, which persists through `updateTask`. `setTasks` is the bulk replace for merge and import.

**Readers.** Scheduler, Tracking, Modules, Reviews, Data, and Home To Do stay on those rows. The shell (`app/page.tsx`) and Mobile (`components/Mobile/MobileApp.tsx`) mount `EnhancedCategoryView`.

**Test.** `npx vitest run components/Lists/__tests__/enhanced-list-view.integration.test.tsx`

**Plan.** `docs/archive/LIST_SETTINGS_REDESIGN.md` (list settings sheet; shipped, this README is the behavior).

**Leave alone.** The desktop velvet photograph and photographed orbs. Phone Icons velvet is the 132px tile (`public/newvelv-tile.jpg`). The Module Lists import block and the Connected lists block. Hooks in `hooks/` stay inside this folder. Keep this one write door.

The **Lists** top-level tab. A Windows 95/98–styled file manager for folders, lists (categories), and items — the Explorer face of the **second brain**, not a silo. A row here is the same item Scheduler, Tracking, Modules, Reviews, and **Data** (the heart) can use. New rows default to generic `item` (or the list’s default `itemTypeId` from its type allowlist); they are not Tasks unless created as Next Actions. The write door is in the agent card.

## Public door

Other rooms may import the orchestrator `EnhancedCategoryView` from `enhanced-list-view.tsx`. The shell (`app/page.tsx`) and Mobile (`components/Mobile/MobileApp.tsx`) already do. No hook in `hooks/` is imported outside this folder.

The write door is in the agent card. View prefs go through `lib/lists-ui-store.ts`.

`views/`, `dialogs/`, and CSS are interior. Current practice: Inbox (`components/inbox/inbox-view.tsx`) imports `MergeItemsConfirmDialog` and `MergeItemsDialog` from `dialogs/`. The app shell (`app/layout.tsx`) and Operations (`components/Operations/panels/OperationTasksPanel.tsx`) import `filemanager98.css`.

**Visual gold standard.** Lists is the reference for Brain2 look-and-feel: milled
Explorer **frame** (brushed silver toolbars, Display/View mode deck with reserved
LED gutters and container-query short↔full labels, engraved nameplates, CRT title /
status counts — `filemanager98.css`), velvet desktop, photographed orb “trinkets,”
photographed folder cut-outs (assigned like orbs),
and useful motion such as auto-organize. Velvet and orbs are the cabinet; do not
sand them into gray metal.
Text-field focus is navy `#121266` (never WebKit orange), matching `win95.css`
app-wide. Other tabs should match both halves of that tension — never prettier
chrome, never plainer contents. See [`docs/DESIGN_STYLE.md`](../../docs/DESIGN_STYLE.md).

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/architecture.md`](readme/architecture.md) (20 KB): Architecture
- [`readme/top-level-files.md`](readme/top-level-files.md) (16 KB): Top-level files (not in subfolders) · Navigation model
- [`readme/key-features-continued.md`](readme/key-features-continued.md) (0 KB): Key features — continued
- [`readme/key-features-continued-2.md`](readme/key-features-continued-2.md) (33 KB): Key features — continued
- [`readme/key-features-continued-3.md`](readme/key-features-continued-3.md) (7 KB): Key features — continued
- [`readme/open-target-state-machine.md`](readme/open-target-state-machine.md) (16 KB): Open-target state machine · Stores · Mount cost · Tests · Plans for Lists chrome · Related sync · Module Lists import · Connected lists · Photo gallery display
