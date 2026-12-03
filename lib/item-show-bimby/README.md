# `lib/item-show-bimby/` — Item Show BIMBY

_Last mapped: 2026-12-01_

Opens one vault item from BIM chat. Lane `item-show`, after `list-show` and before `self`. Code only, works with LLM off.

On 2026-12-01 “can you pull up the item card for Brain2? the concept of brain2? Brain2 a computer project among many other things” was read as a question about what BIM can do (`self`), because “can you” plus the word “things” looked like a capability question. It is a request to open that item.

## What it takes

A line that asks to open an item: “pull up”, “bring up”, “open”, “show me”, or “the item card for …”, “the concept of …”, or a named type (“computer project”).

- **By title.** Exact title wins. A computer project named Brain2 beats another Brain2 that is only an operation when the line says “computer project”.
- **Must.** “Item card”, “the concept of”, a type name, or “pull up” / “bring up” means this lane answers even when the item is missing (“I don't have an item called …”). A loose “open the fridge” is left alone unless an item is titled exactly that.
- **Not a list.** “Pull up my shopping list” stays with `list-show`.

The reply carries `listShow` with that item (or the tied matches) and `openItemId` when there is one. The chat opens the item popup and folds BIM into the dock (`OpenItemNow` in `components/Bim/go-keys.tsx`).

## Files

| File | Role |
|------|------|
| `read.ts` | Pure. `readItemAsk`. |
| `run.ts` | `tryItemShow`, the lane body. |
| `item-show.test.ts` | The Brain2 computer-project line, a miss, a list left alone, and `sendToBim`. |
