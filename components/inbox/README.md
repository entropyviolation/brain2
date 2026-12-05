# `components/inbox/` — Inbox parts

_Last mapped: 2026-10-27._

The public import is `@/components/inbox`, which is the file `components/inbox.tsx`. That file is the client door: it imports `components/inbox.css` once and re-exports `Inbox`. There is no `index` file in this folder. An index here would be ignored, or it would steal that import.

Links stay in `components/inbox-links.tsx`; its Link BIMBY strip is `link-guess.tsx` here. Behavior stays on the `inbox.tsx` / `inbox.css` row in [`components/README.md`](../README.md).

`inbox-view.tsx` owns the state, the handlers, the selection effect, and the order of the dialogs. The other files are the leaves it composes.

## Keys

_Last mapped: 2026-11-06_

Every button on every Inbox screen is the house silver keycap (`docs/DESIGN_STYLE.md#keycaps`). That covers the Inbox, Monkey brain, and Links tabs, the foot keys, the row tools, the Link BIMBY strip, Clarify, and the four small dialogs. The paint is one rule in `components/inbox.css` ("Word keys"). The dialogs sit outside `.todo95`, so it does not reuse `.todo-cap`. It uses `!important` and a long `:not()` chain to beat the win95 mill rule and the `.fm98-dialog` key rule. Any override (primary, short cap, lit filter) needs that same chain, or the base wins. Apply list and Set deadline now carry `inbox-dialog` so they get the cap.

- Primary cap: `inbox-cap-primary` on Save & Clarify, Apply, Select, and Yes, delete. Navy legend, navy lamp, navy ring.
- Short cap: row tools, Links kind filters, and the BIMBY strip.
- A latched filter (Links kinds, To review) is the dropped cap in CRT glass. An approved verdict stays down in sage, a rejected one in brick.
- Left out: the partition keys (already latching caps), row titles, the chip ×, list picker rows, and the title-bar close cap.

## Mast and device body

_Last mapped: 2026-12-02_

The Inbox body reads as a 1970s personal computer (`docs/DESIGN_STYLE.md#personal-computer-ancestors`). The mast does not.

- The mast is the plain caption: the Inbox icon and "Inbox — Clarify Your Ideas" (or Monkey brain, Links) on the engraved mill strip ("Caption / nameplate" in `components/inbox.css`), with the description under it. A smoked-glass nameplate band with a KEYS slide switch was tried on 2026-12-02 and removed: it was not liked.
- The chord legend always shows on Inbox and Monkey brain, and is hidden on Links.
- The body (only the window with the mast, not the Clarify sheet): 10px corners on a dark plinth, a gunmetal partition recess, the legend in a shallow tray, and the idea well behind a graphite bezel.
- No orange: the old rim was the browser ring on the focused dialog panel, now off for every `.ui-dialog-content` in `app/win95.css`.

## Mark completed

_Last mapped: 2026-12-04_

Checked ideas get **Mark completed** in the foot (`F`), and the Clarify sheet carries the same key. Both go through the store's completion path (`completeTask` in `lib/services/completion-service.ts`) inside one `runAsAction`, so the day is stamped, the item's points are awarded, and it lands in Done while one Cmd/Ctrl-Z puts the batch back. `runWithoutCompletionPopup` keeps the global completion popup down, because the pile keeps the screen; the Inbox still credits the handle and the sitting through `lib/inbox-credit.ts`. With no check the foot button is absent, like the rest of the selection actions. On the walk sheet the button finishes the idea and advances; at rest it closes the sheet. The undo banner reads "Marked completed." (`undo-banner.tsx`).

## Scoreboard and play

_Last mapped: 2026-12-01_

The foot is a scoreboard for this sitting. Three CRT wells count Cleared, Pts and Left (the whole pile, not the slice). A 16-cell meter fills as the sitting walks the pile toward zero. A gain flashes "+N" over the Pts well. "Zero bonus 50" stands for the clear bonus in `lib/inbox-credit.ts`. "· N selected" stays one text node, because the tests read it.

- The chord legend is a row of small silver key legends (`CHORDS` in `chrome.tsx`), not one run-on line.
- A day plate carries its idea count in a CRT well.
- A row puts its chips on the title line. The aside drops below. The scroller never scrolls sideways.
- The age mark is cornflower plastic. It was yellow.
- The waiting strip is a wide word key: a blinking lamp, the sentence, then Review at the right.
- At zero the empty well shows a big lit 0.
- Motion stops under `prefers-reduced-motion`.

## Folders

_Last mapped: 2026-10-27_

- `dialogs/` — Apply list, Set deadline, Select N, Are you sure?
- `clarify/` — Clarify / walk sheet, the stored door, assigned list plates
- `hooks/` — scroll pin, window chord listener
- `helper/` — the Inbox Helper BIMBY dialog

| File | What it paints or holds |
| --- | --- |
| `inbox-view.tsx` | `Inbox`. Session, credit, walk, batch, transfer, and the dialog order |
| `time.ts` | Clocks, age marks, sticky day plates |
| `caret.ts` | `inboxCaretAfterRemoval` |
| `capture-chips.tsx` | Smart-parse chips on the walk sheet and on each row |
| `clarify/walk-origin.tsx` | Stored door under the walk subtitle |
| `clarify/assigned-list-plates.tsx` | Assigned lists by folder, × remove, double-click preview |
| `clarify/clarify-dialog.tsx` | Clarify / walk sheet (`data-ui-name="Clarify idea"`) |
| `trigger.tsx` | Header key when the pin bar does not own `open` |
| `chrome.tsx` | Caption mast, partition keycaps, chord legend as key legends. Links sits between the keycaps and the legend |
| `undo-banner.tsx` | Undo sentences |
| `helper-waiting.tsx` | _2026-11-07._ Strip above the rows: "Proposed timeblock awaiting approval" while blocks sent from BIM chat to the Tracking BIMBY wait for Add. Click closes the Inbox and opens the Tracking chat. Hidden when none are open. _2026-11-09:_ a second strip, "Proposed habit change awaiting approval", for cells the Habits BIMBY proposed from BIM chat; click opens the Habits chat |
| `rows.tsx` | Search, scroller, day plates, rows. The well stays mounted on Links (`hidden`) |
| `foot.tsx` | Scoreboard (cleared, points, left, meter, +N flash) and foot keys |
| `dialogs/apply-list-dialog.tsx` | Apply list |
| `dialogs/deadline-dialog.tsx` | Set deadline |
| `dialogs/select-n-dialog.tsx` | Select N |
| `dialogs/delete-confirm-dialog.tsx` | Are you sure? |
| `link-guess.tsx` | Link BIMBY on the Links tab: the shared guess queue (`useLinkGuesser`, Guess all, Stop), `LinkGuessBar` (tally, To review), and the guess strip with ✓ / ✗ and a comment. _Last mapped: 2026-11-06_ |
| `helper/inbox-helper-dialog.tsx` | Inbox Helper BIMBY (`lib/inbox-bimby/`). The **Inbox helper** foot key opens it. _2026-12-02:_ a small BIM console like the Habits BIMBY: it reuses `habit-helper.css` for the frame, nameplate, lamp, CRT glass, compose well and keycaps. Cards are grouped by need (Duplicates, Past reminders, Split, Ready to file, Close matches, Needs clarifying). Each has one best pick on the primary key, two chips, a sure meter, Clarify and Skip. Keys: Up/Down, 1 2 3, M, C, X. The pass strip at the foot of the glass shows scope and progress, with Ask or Stop. Minimize hides it into the dock. `inbox-view.tsx` owns `helperFile` / `helperMerge` / `helperSplit` / `helperDone` / `helperCommand`. _2026-12-04:_ the card is a door: clicking its face, or its title, opens the idea's item detail over the console (`TaskDetailPopup` via `useItemDetailPopup`, `stackAbove`). Enter or O opens the focused card. The three doors at the top right are 26px icon caps in a recessed tray: clear (eraser, off while it reads), minimize, and the house `KeycapClose`; `hideClose` keeps the auto corner key off. A group is a lit chapter mark, its name and a count well, then a rule; the group tint carries to the card's left rail and sure meter (teal for a pick, blue for a past reminder or close match, violet for needs clarifying). Clarify and Skip sit in their own slim column on a wide glass. The sure meter reads the percentage beside its five blocks. _Last mapped: 2026-12-04_ |
| `helper/command-box.tsx` | _2026-12-02._ The command line. `useInboxCommand` keeps its state in the helper store, so minimizing loses nothing. `CommandView` puts your line, the reply and the preview on the glass. The preview shows the counts, every row and Apply. `inbox-view.tsx` owns `helperCommand`, which re-plans before it writes (`lib/inbox-bimby/command.ts`) |
| `helper/helper-dock.tsx` | _2026-12-02._ The minimized helper: a mill key in the lower right with the lamp, the nameplate and a CRT status ("Reading 7 of 25", "Preview ready"). Mounted by `inbox-view.tsx`, so it stays when the Inbox is closed. Pressing it opens the helper where it was. _2026-12-04:_ it portals to `body` and carries `pointer-events: auto`, so it sits above an open Inbox dialog (whose modal sets the body inert and whose overlay is z-50). `inbox-view.tsx` ignores a pointer-down outside on `.ih-dock`, so pressing the dock leaves the Inbox open |
| `helper/inbox-helper.css` | _2026-12-02._ The Inbox helper's own pieces on the BIMBY console: preview readouts, cards, sure meter, pass strip and dock. _2026-12-04:_ the three icon doors and their tray, the chapter group header, the card accent and focus glow, the slim Clarify/Skip column, the percentage readout, the reply rail and the busy lamp on the pass strip |
| `helper/inbox-helper-dialog.test.tsx` | _2026-12-04._ A card opens the item detail from its title and from its face; Enter opens the focused card; Clarify stays its own key; the top corner is the three icon keys |
| `bulk-edit-host.tsx` | Bulk edit. `afterAdd` keeps arrival, door, and monkey |
| `hooks/use-inbox-rows-scroll.ts` | Scroll refs, restore, release, and the layout restore |
| `hooks/use-inbox-chords.ts` | Window chord listener |

## Leftover

_Last mapped: 2026-10-27._

The caret `scrollIntoView` effect stays in `inbox-view.tsx`, after the selection effect. The scroll hook is called with the state, before the memos. Putting that effect inside the hook would register it before the selection effect, and it needs `nestedOpen`, which is known only after the walk and the batch mode are decided. The layout restore did move. It still runs before the passive effects, with no dependency array.
