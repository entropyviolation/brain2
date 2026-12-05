# `lib/item-show-bimby/` — Item Show BIMBY

_Last mapped: 2026-12-02_

Opens one vault item from BIM chat. Lane `item-show`, after `list-show` and before `self`. Code only, works with LLM off.

On 2026-12-01 “can you pull up the item card for Brain2? the concept of brain2? Brain2 a computer project among many other things” was read as a question about what BIM can do (`self`), because “can you” plus the word “things” looked like a capability question. It is a request to open that item.

## What it takes

A line that asks to open an item: “pull up”, “bring up”, “open”, “show me”, or “the item card for …”, “the concept of …”, or a named type (“computer project”).

- **By title.** Exact title wins. A computer project named Brain2 beats another Brain2 that is only an operation when the line says “computer project”.
- **Must.** “Item card”, “the concept of”, a type name, or “pull up” / “bring up” means this lane answers even when the item is missing (“I don't have an item called …”). A loose “open the fridge” is left alone unless an item is titled exactly that.
- **By words.** Failing that, every word of the name in the title, any order, plural "s" dropped: "pull up the cybernetics demo item" opens "Cybernetics (attribute demo)" (2026-12-02; before, it missed).
- **Not a list.** “Pull up my shopping list” stays with `list-show`.

The reply carries `listShow` with that item (or the tied matches) and `openItemId` when there is one. A miss carries no card. _2026-12-02:_ it drew an empty card with Done and "Open in To Do", as if every item were a to-do. An item pick on `ListCard` (`itemIds`, no list or period) now opens the item ("Open item") and never To Do; a one-item pick has no Done row. The chat opens the item popup and folds BIM into the dock (`OpenItemNow` in `components/Bim/go-keys.tsx`), and draws an "Open item" key under the line to open it again. _2026-12-02:_ when the line's one-item card is there, that card's key is the only one (`keyed` on `OpenItemNow`); two keys read as a bug. The reply says "Opening Cybernetics (attribute demo)." for a plain item, and "a" or "an" before a type ("an operation"); it had said "a item".

_2026-12-02._ "Pull it up", "open it", "show it again" and the like reopen the item BIM last opened or named (`notedItem()` in `attrs.ts`, `asksOpenIt` in `run.ts`). The Attribute Demo reply in the self lane notes its item too. With nothing noted, the line falls through to the next lane. Tests: `open-it.test.ts`.

## Files

| File | Role |
|------|------|
| `read.ts` | Pure. `readItemAsk`. |
| `run.ts` | `tryItemShow`, the lane body. `findItemsNamed` (2026-12-04) is the same title match for the Notes BIMBY's "attach that to …". |
| `attrs.ts` | Lane `item-attrs`, code only. `tryItemAttrs`: "which of my items has the most attributes?" counts filled values per item over its schema (`resolveItemSchema` plus the item's own fields); "what are its attributes?" lists the fields of the item last named (`noteItem`, also set by `item-show`), else a quoted title in the last BIM line. Before this, the Ask lane guessed both from log rows. |
| `attrs.test.ts` | The lane on fiction items. |
| `item-show.test.ts` | The Brain2 computer-project line, a miss, words in any order, "a" / "an", a list left alone, and `sendToBim`. |
