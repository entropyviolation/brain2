<!-- Part of `components/ItemDetail/README.md`. Its Sections list names every part. -->

## Unsaved guard and known gaps

_Last mapped: 2026-10-24_

- Every way out is guarded (plan steps 0.1–0.3). `useUnsavedGuard` takes
  `isDirty` as a function (`isDraftDirty` from the draft hook, read at call
  time) and returns `guardAction(action)`. The page routes opening another
  item, the list-badge jump, Back, and habit settings through it. The popup
  opens another item in its own window and minimizes this one with its
  draft, so it does not ask. A list-badge jump or the minimize
  key on the popup leaves the draft mounted on the dock instead of closing.
  Close on that dock still asks. A click on the dimmed page behind an open
  popup saves the draft and minimizes onto that dock; the × still asks.
  Refresh or a closed window does the same save, and the next load opens
  the dock (`useItemDetailSession` in `draft/useItemDetailUnloadGuard.ts`, pin
  `brain2-item-detail-dock`) instead of the full editor or a browser
  leave prompt. Back on the page, and × on the popup, drop the pin.
- Nothing else changes room under an open popup: only the shells call
  `requestNavigateToListAfterPaint`, so there is no global leave guard.
- Person text fields are isolated (step 1.1): keys go to `touchDraft`, blur
  commits, so typing does not re-render the popup.
- Render diet (step 1.2): the popup's `detailView` memo keys on the item's
  `type` and `lists` only. Attribute editors were already isolated; their
  keys now reach the draft through `onLiveValue` → `touchDraft`.
- The person block passes the Company pens editor into `PersonDetail`'s
  `pipelines` slot and its guarded `handleNavigateToList` (step 3.1).

## Undo and automatic structure links

_Last mapped: 2026-10-20_

- **Cmd/Ctrl+Z** undoes the last edit to the open draft; Shift+Z or Ctrl+Y redoes
  it (`useItemDetailUndoHotkey`, both shells). `useItemDetailDraft.setTask` keeps
  the history: bursts within 500 ms are one step, capped at 50, and loading an
  item or saving starts fresh. Text fields keep the browser's own undo, a dialog
  above keeps the chord, and with nothing to undo here the chord falls through to
  the app-wide stack (`hooks/useUndoHotkey.ts`). The page writes subtask edits
  straight to the store, so undo writes the restored subtasks back there too.
  **Planned:** the keystroke fields (`touchDraft`) are not stepped.
- **Links tab, structure edges.** `lib/structure-edges.ts` derives edges from
  `parentTaskId`, `stepOf`, `subtasks`, `penLinks` and `lists`: parent task and
  enclosing steps (`part-of`), each subtask (`has-part`), tracking pens (own or
  inherited by a step), and lists. Always on, never stored, no Pin. Pens, lists
  and steps with no item yet are virtual nodes (`pen:`, `list:`, `step:`);
  `useLinkItems.factsFor` names them. A step node opens by making its item. Pens
  and lists have nothing to open. Dismiss still hides one.

## Layout (Details, Notes, Resources, Links)

_Last mapped: 2026-10-24._ While the pen clock is on this item, or on a descendant of it, the fascia leads with a small electric-blue strip (`WorkingNowBanner`, `lib/working-now-banner.ts`). The lamp is the one electric-blue accent for that live clock. On the item itself it reads **Working on this now**. On a parent it names the item the clock is on. A sibling, a child of the clock task, and an unrelated item stay quiet. The rule is pure: the clock's step item when that step has one, otherwise the clock's task, plus every ancestor (`parentTaskId`, the owning task, and ancestor step items).

Identity leads: the fascia holds the CRT title, then the item's **type plates**
(lamp in the type color; double-click opens the type editor) and the stage
chip, then the keys. Details is two regions: the main column starts with the
**Attributes** instrument (`ItemAttributesSection`), then the description and
task fields. The Detailed Description field keeps the height you drag it to while you switch tabs or reopen that item in this session (`sizeKey` on `IsolatedTextarea`, `brain2-textarea-h`). The rail beside it is where the item lives: for a task, **Open task card** first (`ItemTaskCardKey`), then Lists, Tags, a
**Notes** peek (one-line add for today plus the latest entries), Sent, Status. The page's right column leads with the same key.

Every item, not only tasks, gets these tabs:

- **Notes** — a dated log (`ItemNotesLog`, `Task.noteLog`). _Last mapped:
  2026-10-16:_ for a person the tab is `PersonNotes`
  (`components/People/person-notes.tsx`): the standing note is the `notes`
  attribute, old `personProfile.noteLog` entries fold in (persist v19), and
  ingest text on `Task.notes` shows as **Captured**. The tab count counts
  folded entries. Each entry has a
  local day and optional clock, newest first under day plates; entries edit in
  place and can be removed. The old single `Task.notes` string stays as the
  pinned **Standing note** (ingest still appends there). Analysis no longer
  repeats it as "Additional Notes".
- **Resources** — any file attached to the item (`ItemResourcesPanel`,
  `Task.resources`): drop on the tray or Attach files. Bytes go to the
  attachments IndexedDB like `file` attributes; an image shows itself, PDFs /
  audio / video / text preview in the viewer well, with Open, Download, and a
  caption. **What this is for here** is `ItemResource.useNote` — the same
  field the operation Resources tab writes, because both edit this list. A
  web link is the same record with `url` set (`uri` is `url:<id>`). Remove
  takes it off the draft and keeps the stored bytes so Discard can bring it
  back. Text is extracted in the background where possible.
  On desktop a file or folder can be **linked** instead of copied (see
  Linked resources below). _Last mapped: 2026-10-27._
- **Links** — the Related picker and backlinks (moved out of the rail).

Notes and Resources are `ItemDetailPanel`s that `resolveDetailView` adds to
every item; a list can hide them (List Settings → detail panels). This item can hide or show its own tabs from **Item settings** (`hiddenDetailPanels` / `shownDetailPanels` on the item). **Details** stays. Links and History are shell tabs and can be hidden on this item. Item settings is not a tab. The chrome gear (`ItemSettingsKey`) is the brushed gear with no keycap, the same 26px hit target as Minimize. It opens Settings as a dialog on top of the item (`data-ui-name="Item settings"`). The popup keeps that dialog inside the item, so the gear does not close the item. On the popup the gear, minimize, and close sit in the title row beside the CRT, under a step item's breadcrumb bar so they do not cover the readout. Settings has a header and plates for the item id, attributes, and tabs, with room for later controls. Opening a list from the popup minimizes it and keeps the draft. That dialog can hide an attribute on this item (`hiddenAttributeIds`) and open **Attribute settings** for the shared definition. Tab keys carry phosphor counts. Notes, resources, and
attribute edits all go through the draft, so Save and the lamp cover them,
and `commitItemEdit` keeps `noteLog` / `resources` as item fields. Search reads
note text, resource names, captions, use notes, web addresses, and extracted text.

**Attributes** sit at the top of Details with a count of filled cells and an
**Add attribute** key that opens `AttributeCreator` right there. **Add attribute** is a pale silver keycap (`.id-keycap`), the same cap as To do word keys. Each cell
shows a type glyph, the name, and where it comes from (the type, a list, or
"This item only" with a remove key). Every type has a readable editor in
`components/Lists/attributes/AttributeValueField.tsx` (option keys, toggle
chips with lamps, chip entry, goal meter, formula readout, Today / Now with
"in 3 days", link host key, searchable item reference, list chip, galleries,
file chips with kind plates). `lib/attribute-type-catalog.ts` holds each
type's glyph, one-line description, and example.

_Last mapped: 2026-10-24._ A **text list** (`multistring`) can show **Bubbles** (chips; drag to reorder) or **Lines** (one entry per line; the cell header already names the attribute). The choice is remembered per attribute id (`brain2-text-list-view`). Double-click an entry to edit it in a white box that grows with the text. Enter commits. **Make Brain2 List** creates a list whose default name is the attribute name, plus one item per line, then turns an item-only text list into a **list reference** (`asListReference` in `lib/text-list-to-list.ts`). A shared definition stays a text list and keeps `textListIds`, and the cell shows that list's items instead of the old lines. A **list reference** uses the same Bubbles and Lines face for that list's items. In Bubbles, a click opens that item in a popup over this one. In Lines, double-click renames the item. The list title is a card with that list's orb. Double-click it to open the list. In Bubbles, each item is a card with its own orb. An item reference searches the whole vault, can create an item, and uses the list's orb in place of a color dot. Renaming the list or the attribute does not rename the other.

**Attribute Demo.** `lib/attribute-demo.ts` seeds an "Attribute Demo" list
with one attribute of every type and one item, "Cybernetics (attribute
demo)", with every value filled, an item-only attribute, three dated notes,
and three resources. In the creator, **See every type filled in on the
Attribute Demo item →** creates it if missing and opens it.
