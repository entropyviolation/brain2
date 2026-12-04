## Agent card

_Last mapped: 2026-12-01_

This room shows one item with its tags, typed links, lists, schedule, body, and history. On a phone (`max-width: 767px`) the tab keys are content-wide keycaps in normal flow, so a wrapped key sits above the panel instead of covering it. The fascia word keys (type, stage, Saved, Save, Complete, Missed, Delete) use that same silver skirt. Fields are 16px, and the popup is a sheet that starts below the status bar so Close can be tapped. In the iOS shell that offset is `--phone-sheet-top`. A click on the dimmed page still saves and minimizes. Desktop chrome is unchanged. Item detail → Subtasks is one of the three task editors, and it is the whole record. The drawer and the task card stay in To do. See `components/Home/ToDo/README.md`, section "Three ways to edit a task stay separate".

Write door: `task-store.ts` persists items (`useTaskStore`). Saves of an existing item go through `commitItemEdit` (`lib/commit-item-edit.ts`), from `useItemDetailDraft.commitDraft`, and land in `updateTask`. Edits save on their own: `useItemDetailAutosave` writes the draft 800ms after the last edit, on both shells. Save and Cmd/Ctrl+S still save at once. When a finish spans stores, `action-history.rememberWorld` takes one undo snapshot first. Public door: `TaskDetailPopup` from `ItemDetailPopup.tsx`, and `EnhancedTaskDetail` from `ItemDetailPage.tsx`.

Readers that must stay in step: Lists, Scheduler, Tracking, and the To do drawer and task card.

Test: `npx vitest run components/ItemDetail/ItemDetailPage.test.tsx`

Plan: `docs/archive/TODO_REDESIGN.md` (resolved). `docs/LINKS_REDESIGN.md` (links still open). `docs/RESOURCE_LINKS.md` (linked files).

Do not touch: the three task editors stay separate. Do not rebuild the To do drawer or the task card. Do not merge the popup and the page. Do not add an item writer in this folder.

# ItemDetail

_Last mapped: 2026-10-27_

Purpose. This room shows one item with its tags, typed links, lists, schedule, body, and history, so Lists, Scheduler, Tracking, Modules, Reviews, and Data can use the same record. _Last mapped: 2026-10-27._ DM Mono (`--font-dmmono`) loads with the page and the popup (`lib/fonts/dm-mono.ts`), on `.id95` and on `<html>`.

Invariants. Item detail → Subtasks is one of three task editors. It stays separate from the To do drawer and the To do task card (`components/Home/ToDo/README.md`). The popup (`ItemDetailPopup.tsx`) and the page (`ItemDetailPage.tsx`) stay two shells. `popup/` and `page/` stay private to each. Shared tab bodies live in `tabs/`. Type desks live in `type-views/`.

Write door. The item graph’s public door is in `lib`. `task-store.ts` persists items (`useTaskStore`). Saves of an existing item go through `commitItemEdit` (`lib/commit-item-edit.ts`). When a finish spans stores, `action-history.rememberWorld` takes one undo snapshot first.

Readers. The popup and the page read the vault through `useItemDetailDraft`. History (`ItemActivityPanel`, `lib/item-activity.ts`) only reads. Lists, Scheduler, Tracking, and the To do drawer and task card read the same items and must stay in step.

Tests. `npx vitest run components/ItemDetail/ItemDetailPage.test.tsx`

Plan. `docs/archive/TODO_REDESIGN.md` (resolved). `docs/LINKS_REDESIGN.md` (links still open). `docs/RESOURCE_LINKS.md` (linked files).

Do not touch. Do not merge the three task editors. Do not merge the popup and the page. Do not add an item writer in this folder.

The consolidated **Brain2** item-detail surface (Spec §5.5 / docs/SPEC_MAPPING.md §5). This is
where one record shows every honest join — tags, typed links, lists, schedule,
body, history — so the same item can be **used in as many rooms as possible**
(Lists, Scheduler, Tracking, Modules, Reviews, Data). Isolation is a bug.

> Every way out is guarded. See **Unsaved guard and known gaps**.
>
> The Links tab is in `tabs/links/` (composer, ledger, radial plate, matrix, path).
> What that redesign still leaves open is the status board in
> [`docs/LINKS_REDESIGN.md`](../../docs/LINKS_REDESIGN.md).

## Public door

_Last mapped: 2026-10-27_

Popup and page are both public entries.

- **Popup** — `TaskDetailPopup` from `@/components/ItemDetail/ItemDetailPopup`. Callers: the app shell (`app/page.tsx`), Lists, Scheduler, Home, Plan, To Do, Mobile, Operations Home (**Open item detail**, over the operation page), the friend mission sheet, and friend mission detail. _Last mapped: 2026-10-27_
- **Page** — `EnhancedTaskDetail` from `@/components/ItemDetail/ItemDetailPage`. Callers: the app shell, the module popout, and the sheet popout. _Last mapped: 2026-10-27_

`useItemDetailDraft` is an interior. Its callers are the popup and the page.

Popup panels are private modules in `popup/`, imported only by `ItemDetailPopup.tsx`, so that file can be read in pieces. They are not a shared density mode with `ItemDetailPage`. Date fields, analysis, dependencies, and the rail stay duplicated on purpose. The page, the To do drawer, and the task card do not import them.

Page panels are private modules in `page/`, imported only by `ItemDetailPage.tsx`. The popup and To do do not import them. `EnhancedTaskDetail` stays the export. `data-ui-name="Item detail"` stays on that door. A `page` | `popover` density mode is declined, because it would merge the two shells.

Interiors (imported from this folder): `useItemDetailDraft`, `ItemSaveFlag`, `useItemDetailSaveHotkey`, `BodyPanel`, `HabitLinkedDetail`, `TodoCommitmentFields`, `ItemEstimateField`, `ItemRewardField`, `ItemScheduleFlags`, `ReminderScheduleFields`, `ItemAttributesSection`, `AttributeCreator`, `TagInput`, `tabs/links/RichLinksPanel` (and its parts), `ItemActivityPanel`, `ItemExpertKey`, `ItemSettingsKey`, `ItemSettingsPanel`, `ItemTaskCardKey`, `WorkingNowBanner`, `ItemTimeLedger`, `AttributeSettingsDialog`, `ItemDetailDock`, `useItemDetailUnloadGuard`, `CycleConfirmDialog`, `SubtaskTree`, `InboxClarifyKey`, `chrome/item-detail-chrome.css`.

Item writes: save / complete / status / reminder / notes / Sent go through
`useItemDetailDraft.commitDraft` → `commitItemEdit`. The optional second
argument is an `ItemWriteAttribution`; omitted means item detail. That save lands in
`updateTask`, which appends one History line per field that changed.
`useItemDetailDraft` still forwards `updateTask`, `addTask`, and `deleteTask`
for create, delete, and a few interiors. The page calls `addTask` and
`deleteTask` for Task-backed subtasks; both shells call `deleteTask` to delete
the open item. A list-scoped attribute calls `updateList`. `BodyPanel` calls
`updateTask` for `body`. `TodoCommitmentFields` calls
`useTaskStore.getState().updateTask` for `todoMarks`. Missed opens an optional
why (`MissReasonDialog`). Skip still calls `markMissedOpportunity`
(`taskRepository.update`) with no `missReason`. Save writes `Task.missReason`.
Tag, link, list, and dependency helpers patch the draft until `commitDraft`.

Chrome is the house [milled fascia](../../docs/DESIGN_STYLE.md#milled-fascia)
(`.id95` / `.id95-dialog` in `chrome/item-detail-chrome.css`): brushed silver bays,
engraved nameplates, CRT title readout (`#74c695`), raised metal action keys,
and sibling detail tabs as latching keycaps in one bay (silver skirt at rest;
active = CRT + round power lamp, dim when off). _Last mapped: 2026-10-27._ **Body** and **Scheduling** lead the bay; **Analysis** / **Time** /
**History** use quieter `.id-tab-secondary` keys (still real tabs — not a
separate “More” route that would break `resolveDetailView`). Action keys:
**Save** and **Complete** are primary (`.id-btn-primary`); **Missed** is
secondary; **Delete** is danger-quiet (`.id-btn-danger.id-btn-quiet`). A save
lamp sits with those keys on both shells (`ItemSaveFlag`): green **Saved**
while the live draft matches the stored item, pink **Unsaved changes** as soon
as it does not (including keystrokes that have not re-rendered the rest of the
view). It stays up the whole time the item is open, so Save is confirmed by
the lamp returning to Saved. _Last mapped: 2026-12-01._ The lamp also returns to Saved on its own: `useItemDetailAutosave` commits the draft 800ms after the last edit (keystrokes included) and keeps the undo history, so Cmd/Ctrl+Z still steps back and the undone state saves too. It holds while the unsaved prompt is open, so Discard still discards. Each autosave writes its own History lines, so a long edit with pauses can log more than one line per field. **Cmd/Ctrl+S** saves that same draft while this
surface is in front. A dialog stacked on top keeps the chord. An inbox item (stage chip INBOX, not completed) gets a smaller **Clarify** key beside that chip. It commits the live draft (including uncommitted keystrokes) through `clarifyInboxItems`, the same leave-inbox path as inbox Save & Clarify. Hover is pale cyber blue. Velvet / orb
contents inside the panel are not flattened.

Both
detail variants share their load/draft state and the category/dependency mutators
through a single hook, plus small shared sections (`ItemEstimateField`,
`ItemRewardField`, `ItemScheduleFlags`, `TodoCommitmentFields`, …) that only hoist wiring that is
literally the same. Popup chrome and page layout stay separate; save / complete /
missed / delete handlers are not merged. **Which tabs and chrome appear is resolved from the item
type + list settings**, not assumed to be Task. A **History** tab is always
offered (append-only ledger in `lib/item-activity.ts` — not last-write undo).
Adding a dependency that would loop is refused with a Win95 confirm.

A habit’s standing item is a generic item (`sourceHabitId` on `attributes`). Its Details main column would otherwise be empty, because Task Information only renders for tasks. That column instead shows the item’s existing **Notes** field (`task.notes`, the same editor the Analysis tab uses) and a read-only completion summary from the source habit: name, frequency, goal, how this period stands, recent completions, and display-only tag wiring — **Counts:** the `taggedTaskTag` name, **Minutes:** catalog names from `trackingLink.tagIds` (`HabitLinkedDetail`, `lib/habit-completion-summary.ts`, `habitTagWiringSummary` in `lib/habit-source-square.ts`). No second habit-tag editor here. **Habit settings** arms that habit id and leaves through Back, which reopens the habit edit window. The button is hidden when `sourceHabitId` is missing. Other items do not get this panel.

`resolveDetailView` (`lib/item-types.ts`) starts from the type's `detailPanels`
(or infers them from capabilities), unions list `detailPanels`, then filters by
capabilities and list `hiddenDetailPanels`. Next Actions membership still treats
an item as a Task (full hardcoded Task surface) until you switch the view.
_Last mapped: 2026-10-27._ When an item is assigned more than one type — its
own type, a parent type such as Operation on a Computer Project, or a type
pinned by a list — the fascia shows type cards (`ItemTypeViewCards`). Clicking
a card passes `viewAsTypeId` and the panels, capabilities, and layout become
that type's. The item's stored type does not change. The primary type is the
default. A pick that is not assigned is ignored (`activeDetailTypeId`).
Double-click still opens the type editor. A generic `item` or catalog
type such as Book / Furniture shows Details (and a cover / featured fields when
`detailLayout` is set) without Scheduling unless you opt in. **Computer Project**
(`lib/computer-project-types.ts`, parent Operation) opens on a desk
(`ComputerProjectDetail`): status, mission, repository, branch, local path,
stack, next milestone, linked next actions (`has-part`), phases as milestones
(`has-phase`), project notes (the item note log, `Task.noteLog`), tracked time, and **Open in Operations**.
A phase is not listed again under next actions. Those fields
are real attributes, links, and tracked minutes.
The Subtasks tab stays the existing item-detail tree. Switching the card to
Operation shows the operation profile instead of that desk.
_Last mapped: 2026-10-28._ **Log**, **Thought Process**, and the log subtypes except Count
(`LogItemDetail`) stay on the item for `trackingEntryId`. A missing entry says it is no longer on the grid and is not recreated. **Edit the clock** opens EntryDialog, and Close dismisses that editor so the item close stays reachable. **Food** (`log-food`) opens FoodDetailDialog from **Food**. Line edits stay on EntryDialog. **Count** (`log-count`) is a read of the count name and ticks. Editing stays on the Tracking count shelf. TickEditor is not mounted. A log entry pointer also has **Count toward** and **Attach** on the item. While the clock editor is open they sit inside it, because that dialog is modal. Count toward lists counts that already have a tick for this entry (`sourceEntryId`) and adds or removes it with `incrementCountForEntry` and `removeCountTickForEntry`. Attach copies or moves another log onto this one. The other log is the child: that item stores `related` pointing at this log. Copy calls `duplicateLogEntry` and links the new pointer. Move links the existing pointer and does not change that entry's date or `startMin`. **Timeblock** (`TimeblockItemDetail`) opens EntryDialog only when the entry exists and is not an instant. Close dismisses the editor and leaves **Edit the clock** on the item. The page and the popup gate these desks the same way as Computer Project. These desks do not write spend, clocks, or intake back onto the task. Records stay in the time grid and the count store. The item is a pointer. Timeblock is an item type whose detail view is the existing block editor. Painted blocks are not copied into the task vault.

Complete / duration / status chrome is gated on
`capabilities.completable`, `capabilities.duration`, and
`capabilities.scheduleable` (**Scheduling fields**: the type may use dates and
deadlines; it does not send the item to the Scheduler). The Scheduling tab
offers **Send to Scheduler** (checked = currently appears in the Scheduler via
`isTaskScheduleable`): off forces `scheduleable: false`; on inherits
(`undefined`) when a list is already sent, else forces `true`. Dates, a
deadline, and a trip itinerary do not turn it on. Date inputs store the local calendar day (`parseLocalDate` / `dateInputValue`), so a picked Monday stays Monday west of UTC. A list of tasks does not
include its items unless that list is sent. **Auto-push** sits beside it
and is off unless turned on (`autoPush: true`). **Required and prioritized**
(`tabs/scheduling/TodoCommitmentFields.tsx`) sits with it: one row per day, week, and month the
item is already assigned to. Required must be done (its own To Do list).
Prioritized stays on Assigned and is marked. A task-card star that has not been reaffirmed for 14 days is cleared on read here too (`components/Home/ToDo/priority-star-sweep.ts`). _Last mapped: 2026-10-25._ Scheduling still assigns the item. It is a To Do setting, not a
Scheduler setting: when a day, week, or month ends unfinished, that period stays
Undone and the task is scheduled on the next one (`scheduledDate` /
`scheduledWeek` / `scheduledMonth`). It does not mark the item schedulable. Completable items offer **Complete** (primary) and **Missed**
(secondary, too late) side by side; missed files the row on the automatic
Missed Opportunities list instead of Completed. When one of the item’s lists has **Sent this week** on, Details shows a **Sent** control. Sent is not complete and not delete. Lists that leave the option off have no Sent control.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/unsaved-guard-and-known-gaps.md`](readme/unsaved-guard-and-known-gaps.md) (9 KB): Unsaved guard and known gaps · Undo and automatic structure links · Layout (Details, Notes, Resources, Links)
- [`readme/files.md`](readme/files.md) (29 KB): Files
- [`readme/linked-resources.md`](readme/linked-resources.md) (11 KB): Linked resources · History · Planned — differential and formulations (Wave 13) · Time and pens · Steps as items, stacked popups, one step tree · Dependencies · Tags & Links · Import paths
