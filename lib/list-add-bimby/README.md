# `lib/list-add-bimby/` — List Add BIMBY

_Last mapped: 2026-12-01_

Files one thing on the lists and To Do days a BIM line names. Lane `list-add`, right after `list-show` and before `room`, `before`, `dump`, `keep` and `grammar`. Code only, works with LLM off. With LLM on, BIM chat mends the title's spelling first (`tidyTodos`, the same pass the keep lane uses).

_2026-12-01, later:_ the first real try missed the list. The phone typed `it’s` with a curly apostrophe and the line ended `called."`, so "or whatever it's called" stayed glued to the name and nothing matched. Fixed, with the fuzzy reads below.

Before, this line was read by the shape lanes as several plans or one To Do, and a name you were unsure of could become a new list ("Carl asked I do it", "Auto-created from capture", next to the real "Carl Asked That I Do It").

## What it reads

> I need to help Carl with some paperwork for his lease ASAP. Need to help with 3 documents. so far almost done with 1 :/ add this to to do today list as well as "Carl asked that i do it" list or whatever it's called.

| Part | Read as |
|------|---------|
| "add this to …" (also put, file, stick, throw, pop, save; this, that, it, these) | The rest of the message is the thing. "add buy stamps to …" names the thing itself |
| First sentence of the thing | The title, with the lead ("I need to", "gotta") and "some" taken off: **Help Carl with paperwork for his lease** |
| "ASAP" (also amap, urgent, right away, immediately) | Urgency and importance 5, and Required on the To Do day |
| "3 documents", "almost done with 1" | Steps Document 1–3. "done with 2" / "finished 2" ticks the first two. "almost done" is said back, not ticked |
| "to do today list", "today's to do", "my to do list", "tomorrow's to do" | The To Do day (`scheduledDate` plus a day mark), never the list that happens to be called "to do today" |
| "as well as", ",", "plus", "and the / my / to" | More than one place |
| "Carl asked that i do it" list | The list you have whose name is closest. Near twins go to the one with more items. The app's own To Do windows ("To do 12/1", "To Do - Dec 1, 2026") and system lists are never a target |
| "or whatever it's called", "or something" | A looser match is allowed, and the reply names the real list with "(closest to …)" when your words differ |
| Typed on a phone | Curly apostrophes ("it’s") and a stray closing quote are read like plain ones. A quoted name is tried on its own when the words around it match nothing |
| A name with typos or other word forms | "karl askd me", "carl asks me to do", "things carl asked", "grocerys" still find the list: word endings are folded ("asks" = "asked"), one typo is allowed from 4 letters and two from 7, a short form must be most of the word ("elija" for "carl", not "good" for "goodwill"), and most of your big words must be in the name |
| No name holds your words | Fuzzy fallback: the name most alike letter by letter (Dice on letter pairs), only when one of your big words looks like one of its words and the whole is close. Nothing close: "No list matches …" |

A name that matches no list is said in the reply ("No list matches …"). No list is made.

Only a line whose target words say "list", a To Do word, or a quoted name is taken. "def add those to the phone" and "add it to a list with a name" go on to the other lanes. Checked against 756 past BIM, Telegram and BIMBY lines (`data/bim-log-export/`) with the real list names and item counts: none was taken. "add it to a list with a name" (no list in particular) and a quoted or "to …" phrase as the thing are left alone.

## What it writes

One task, or the open task with the same words (`matchTask` from the Dump BIMBY), so a second telling amends it instead of making a twin. It goes on every list named and on the To Do day. Steps are added only when the task has none. Your whole line is kept as a dated note (`noteLog`). One undo step: "undo" in BIM chat takes it all back.

## The reply

```
Added “Help Carl with paperwork for his lease”, marked ASAP, to:
• To Do today (ASAP, required)
• Carl Asked That I Do It

Steps: Document 1 (almost done), Document 2, Document 3.
Nearly through the first one; two more after it.

Your words are kept as a note on it. Send undo to reverse it.
```

Route chip: `LIST ADD · 2 places · code`.

## Files

| File | Role |
|------|------|
| `parse.ts` | Pure. `readListAdd`, `readTargets`, `matchListName`, `readTodoTarget`, `titleFrom`, `readSteps` |
| `run.ts` | `fileableLists`, `readFromStore`, `fileListAdd` (the write and the reply), `tryListAdd` (both, no spelling pass) |
| `list-add.test.ts` | The lease line against the real vault's list names, near twins, loose names, missing names, lines left alone |

The whole turn through `sendToBim`, undo included, is in `lib/ingest/bim-chat.test.ts` ("add this to two lists"). Not checked in the running app.

**Planned:** words that mean the same ("carl wants me to" still lands on **To do before carl gets home**, said as "closest to"); a key to make the list when a name matches none; a date said in the line ("by friday") as the deadline; "almost done" kept on the step itself once steps have a partial state.
