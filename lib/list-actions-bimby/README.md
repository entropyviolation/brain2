# `lib/list-actions-bimby/` — List Actions BIMBY

_Last mapped: 2026-12-02_

Keeps buttons on a list for its selected items, made in plain words in BIM chat. Lane `list-actions`, right after `commands` and before `song`, `recap-reply` and every list lane. Code only, works with LLM off.

The BIM chat list card (`components/Bim/list-card.tsx`) shows them under the rows. **Done** (or **Not done**, when every pick is done) is always there. The rest are the list's own, kept on `List.selectionActions`, so they persist and sync with the list.

## What you can say

Only a line that says "button" or "buttons" comes here. The list is the one named, or "this list" for the card BIM showed in its last three replies (30 minutes). "That to do list" / "the to do list" / a period To Do card is the standing daily To Do (`na-smart-daily`), so a button put there is on every day's To Do, not only today's dated list.

- **Add.** "add a mark as owned button to books i want to own", "give this list an add to christmas list button", "add a button called "Got it" to books i want to own that moves them to books i own", "add a button to that to do list 'push' that pushes that to do item to tomorrow", "add done and tag gift buttons to this list" (one button each), "add a button to this list that marks done and tags gift" (one button, two effects). A name you quote wins. The same name again replaces that button.
- **Season.** "until christmas", "through dec 31", "for 2 weeks", "for the holidays", "seasonal" or "temporary" (through Christmas for a holiday button, else 30 days). A button that adds to a Christmas or holiday list, made October to December, ends after Dec 25 on its own; the reply says so. "make the christmas button permanent" keeps it. "keep the christmas button until jan 6" moves the day.
- **Rename.** "rename the owned button to Got it".
- **Remove.** "remove the christmas button", "delete all buttons from this list", "remove the old buttons" (only the ones whose last day has passed). With no list named and no list just shown, every list's buttons are searched. When more than one fits, BIM offers a key for each.
- **Show.** "what buttons does this list have?"

The reply shows that list's card again, so a new button is there to press.

A line that says "button" but is not about a list ("need a new button for my coat", "I pressed the button on the dryer") goes on to the next lane. A line is kept only when it names a list, says "list", or reads clearly as a button for the list just shown.

## What a button does

Effects, in order, on each selected item (`SelectionEffect` in `lib/types.ts`): complete, reopen, add to a list, leave this list, take off another list, set a field, add a tag, push one To Do period (tomorrow / next week / next month — the same patch as Home → To Do).

A state word ("mark as owned", "read", "watched") is read against your own data (`infer.ts`):

1. A list that holds that state for the same things: "owned" on **books i want to own** finds **Books I Own**. From a wish list (want, wish, to read, reading, ideas, need…) the button moves the item there; otherwise it adds it.
2. A field that holds it: a yes/no field named for it, or a choice with that option (Book **Status** → `read`). From a wish list it also marks the item done.
3. Otherwise it marks the item done, and the reply says no list or field holds that word.

"add to stocking stuffers" when no such list exists makes the list, and the reply says so. A name that is really two things ("christmas list, mark owned") is never made.

A press is one undo step (`runAsAction`, the same door as the Lists bulk edit). Lists and fields go through `updateTask`, adding to a list applies its defaults (`withListMembership`), and done goes through the completion service, so points and finish stamps match a checkbox. History reads "agent · List Actions BIMBY".

## Files

| File | Role |
|------|------|
| `read.ts` | Pure. `readButtons`: the five asks, every way an add's list and action words can sit, and the season (`readUntil`). |
| `infer.ts` | Pure. `inferButton`: words to effects and a name. |
| `until.ts` | Pure. `untilDay`, `forSpan`, `seasonalDefault`: the last day a button shows. |
| `actions.ts` | Pure. `liveActions`, `isExpired`, `describeAction`, `nextTask` (the non-completion effects on an item). |
| `run.ts` | `tryListButtons`, the lane body. Stores come in as `deps`. |
| `press.ts` | Browser. `pressButton`, `undoPress`. |
| `run.test.ts` | Reads, inference on the real vault's list names, seasons, rename, remove, lines left alone. |

Also checked by `components/Bim/list-card.test.tsx` (press, hidden ended button, Undo) and `lib/ingest/bim-chat.test.ts` (show, add, add-to-Christmas not filed as an item, rename, remove).

Checked in the running app on 2026-12-01: "add a mark as owned button to this list" after **books i want to own** showed MARK OWNED on the card; it was removed again. No button was pressed on real items. Before the lane moved ahead of `recap-reply`, "remove the owned button" was read as a recap correction.

**Planned:** the same buttons on the Lists page's own selection. A model reading (LLM on) for words code cannot place.
