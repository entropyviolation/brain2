<!-- Part of `components/ItemDetail/README.md`. Its Sections list names every part. -->

## Linked resources

_Last mapped: 2026-10-16_

Desktop only. A linked resource keeps the file's path, not its bytes
(`ItemResource.link`, `uri` = `link:<id>`, helpers in `lib/resource-links.ts`).
Plan and limits: [`docs/RESOURCE_LINKS.md`](../../../docs/RESOURCE_LINKS.md).

- The tray has **Auto / Copy / Link**. It decides for drops and Attach files.
  Auto links folders and files of 50 MB or more. A folder is always linked.
  **Link folder** opens the system picker. The switch is not remembered.
- Cards and the viewer carry a **Linked** or **Missing** lamp. The viewer shows
  the path (`~/…`), Open (the file's own app), Show in Finder, Locate…, and
  Remove. Images, PDFs, audio, video, and text preview from disk through
  `brain2-link://`. A folder shows its file count and file list.
- When the tab opens, each link is checked once (`fileLinks.resolve`). A moved
  file is followed and the new path goes through the draft, so Save keeps it.
  Missing is shown only; it does not dirty the draft.
- Search reads the text pulled out once at link time: PDF text, a text file's
  head, or a folder's file list.
- On the web and the phone a link shows its name, size, and text, with a note
  that it lives on another computer.
- `write` sets `latest.current` before `onChange`. Extraction can land before
  the parent re-renders, and reading the prop then would drop the new card.

**Planned:** check every link at app start, not only when the tab opens.

## History

_Last mapped: 2026-10-29._ Both surfaces always offer a **History** tab
(`ItemActivityPanel`). The ledger is `lib/item-activity.ts`
(`brain2-item-activity`, legacy `cogs-item-activity`). `addTask` writes one
created line. `updateTask` writes every changed field as its own line,
`{date time} — {event} — {detail} — source …`
(`Estimate — 25m → 40m — source item detail, electron`). A save that changes
nothing writes nothing. Newest first. `commitItemEdit` does not append a
second copy; it passes an attribution object and an optional order through
that same write. A row with neither that object nor a legacy `source` string
reads `source recorded before sources`. Lines written before `source` or
`order` still load.

A Working-on-now sitting is recorded when it stops, on the item that was on
the clock. The pen clock (`taskId` / `stepId`) writes `Worked on — {duration} — {date} — source working on now`
on that task, and `Worked on substep — {name} — {duration} — {date}` with the
same source clause when a step was active. The shell is appended when this window has one. Duration is the active sitting (paused time left out), the
same minutes as the time log. Under a minute there is no time log, and the
line still records (`10s`). The operations clock writes the same Worked-on
line on the operation, one per day slice, and only when that item exists.
Opening the tab only reads. A sitting already stored is not written again.

This is a ledger, not Cmd-Z. Settings selective restore is a different lane.

## Planned — differential and formulations (Wave 13)

Not built. A Differential tab will show one record as event, object, label,
and higher labels, with strings for characteristics left out (GS-7). Dated
formulation wording lives on this same ledger and shows as a timeline (GS-10).
[`docs/ScienceandSanityBrain2.md`](../../../docs/ScienceandSanityBrain2.md) Part 3.

## Time and pens

_Last mapped: 2026-10-27._ The **Time** tab (`popup/PopupTimeTab.tsx` on the popup, and the page when the panel is on) shows estimated vs actual on the popup, then **Pens and tracked time** (`tabs/time/ItemPenTime.tsx`) in a milled bay. Each linked pen shows **clock** on the one ▶ paints with (the first `penLinks` entry). **clock** on another chip moves it first (`withClockPen`). Item detail leaves `chain` off, so this bay stays a chip list. The task card passes `chain` and draws the clock pen’s counts-as row there instead. For a task, that bay is `ItemTimeLedger`. The total is actual time for this task, or for this step when the open item is a step: minutes indicated only here, plus each part's actual minutes. A part's minutes are a block tagged to it or an objective tied to it. A saved actual counts only when it is larger than those minutes and the parts. Under the total, each direct part with time is one line (`26m on add the color effect`), and minutes that never named a part read `on this step only` or `on this task only`. Estimates stay as typed. A block whose objective names the step but records no worked minutes still lists here without adding, and a line under the total says how many minutes that is. Each block is one plate: day, length, and pen on the head, then When, Step, Label, and Notes, then **Objectives** (done, added → done, the step, and counts toward or finished step). A session, the pen clock, or a To Do ▶ already writes those blocks and logs (`sessionTimeLogs`, `logTaskClockSpan`). A log whose blocks are already listed stays out of the second list, so the minute is counted once. Logs with no painted block sit under **Logged, no painted block** and edit on the draft. Block clocks edit the time grid at once. **Add time** takes an optional start, end, and duration on the house clock. Any two fill in the third. Changing one, once all three are set, asks which of the other two to move. Objectives are a list of what that block accomplished, each marked done or still open. A start and an end paint on the linked pen (or the first pen); a duration with no clocks, or no pen, writes a log. The page ledger is read-only until Edit. A step's item shows that step's blocks and writes logs and step ticks onto the parent task. `ItemPenLinksField` edits `Task.penLinks` through the shell's draft; the first link is the clock pen. With no pen linked, the line says new clock paint counts once one is linked; blocks already tagged still show. `ItemTrackedTime` is the read-only total for an item that is not a task. Pen settings edits the same field (**Linked items**). Built for [`docs/archive/TODO_REDESIGN.md`](../../../docs/archive/TODO_REDESIGN.md) Phase 5 (slice E). Operations totals read `trackedTimeForItem` (slice F). The To Do rows and lid read it too (Phase 6, slice L; [To Do README](../../Home/ToDo/README.md)).

## Steps as items, stacked popups, one step tree

_Last mapped: 2026-10-27._ A step is still a `Subtask` in `task.subtasks`. Opening it makes an item for notes, files, and links (Phase 11). The redesign is resolved: [`docs/archive/TODO_REDESIGN.md`](../../../docs/archive/TODO_REDESIGN.md).
- **Phase 9.** _Last mapped: 2026-10-25._ **Built (slice K):** `tabs/subtasks/SubtaskTree.tsx` and the To Do lid's `TodoBreakdown.tsx` host one shared `components/steps/StepTree.tsx`, with drag and multi-select. Spent on a row is Phase 6. The ↗ is Phase 11.
- **Phase 10.** Steps carry a Bare minimum / Goal / Exceptional tag. The Subtasks tab and Time tab show the task's B / G / E percent (weighted by the tree, each child an equal share of its parent) and the level it is completed to. The step readout's percent changes from a flat leaf count to the weighted one.
- **Phase 11.** _Last mapped: 2026-10-25._ **Built (slice M).** A step becomes an item the first time it opens (`Subtask.itemId`; the item has `parentTaskId` and `stepOf`; `lib/step-items.ts`). The tree stays the source of truth for order, done, estimate, needs, tier and points; the item keeps a read mirror of name and estimate, and edits to them go back to the step (`updateStepField`, via `components/steps/StepItemStack.tsx`). `TaskDetailPopup` takes `layerHeader` and `onStepComplete`, and marks a layered popup `data-item-layer`; a popup underneath ignores clicks inside it (`layerSafeDismiss`). Escape closes only the top layer. _Last mapped: 2026-10-27._ On a step item: Complete ticks the step and closes the layer; Missed and the Status picker are hidden; Subtasks shows the steps inside that step, written to the parent's tree (`StepItemSubtasks`). `SubtaskTree` rows get the dot click and **↗** (`onOpenStep`) on a stored task, and the tier tags (`tierTags`). Step item ids are `step-item-…`, never a step id, so the page's legacy delete of a Task-backed subtask with the step's id (above) never hits one. **Card** on a step item is built (Phase 12). The step-item bar does not draw its own level gauge. The level stays on Subtasks and the task card. The resolved redesign did not add one.
- **Phase 12.** _Last mapped: 2026-10-25._ **Built (slice O).** A **Card** key (key row, after Missed) opens the To Do task card while a To Do panel is mounted (`useTaskCardStore` `hosts`) and the task is open and on today / this week / this month (`onCurrentPeriod`). A step item's **Card** opens the parent's card at the step. It closes item detail first (or clears the step layers). The card's **↗ Item** opens item detail back on top. Every task also has **Open task card** in the Details rail and on the page's right column (`ItemTaskCardKey`), including when the key-row **Card** is hidden. That key opens the same card; if To Do is not mounted, Home switches to To Do.
- **Phase 10 / 15.** Steps can carry a spark mark (`Subtask.sparkedAt`). A notice note from the To Do row lands in `noteLog`, tagged `notice`.
- **Phase 14.** The Dependencies tab gains an **Unlocks** list (what waits on this item) beside what it needs. Parts stay on Subtasks: an open step makes the item incomplete, never locked. A task cannot list its own part or parent as a prerequisite.

## Dependencies

Dependencies on the page and the popup are `ItemPicker` in multi mode (search, tick the items that must finish first). A loop still refuses. `addDependency` on the shared hook walks `findCyclePath`. A loop opens `CycleConfirmDialog` (“This would loop”) and does **not** write the edge.

## Tags & Links

Relation logic lives in `lib/links.ts` (pure, tested). Item tags are the same
string list: `TagInput` / `ItemTagChip` add and remove them; a catalog match
shows a bead; double-click opens tag settings (create-from-name when unmatched).
A Tracking catalog rename can rewrite a string that used the old normalized name.
Context badges are not Tags and never open tag settings. The detail view does not
grow a second habit-tag editor and does not store `TrackTag` ids on `task.tags`.
Both detail variants mount a "Tags" section (`TagInput` in edit; matching chips
in page view mode) and related items (`RichLinksPanel`: the
popup's **Links** tab, the page's Related card) wired to the shared draft mutators. "Open item" navigation is handled in-place:
each variant keeps a local `overrideId` so opening a linked row (through
the unsaved guard) swaps the detail view to that item without leaving the surface (reset when the
host opens a new item).

_2026-11-24:_ The Links view bar has a **graph in BIM** key. It opens BIM chat on its GRAPH tab centered on this item (`openBimGraph`, `lib/memory-graph/open.ts`), where the item's parts, steps, links, notes, mentions and chat turns can be walked and asked about (`components/Bim/README.md`).

## Import paths

Import the surfaces directly:

- `@/components/ItemDetail/ItemDetailPopup` → `TaskDetailPopup`
- `@/components/ItemDetail/ItemDetailPage` → `EnhancedTaskDetail`
