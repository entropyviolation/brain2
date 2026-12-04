# `lib/list-build-bimby/` — List Build BIMBY

_Last mapped: 2026-12-02_

Makes a list, an item type, items, and attributes from one BIM line. Lane `list-build`, after `kitchen` and before `list-add`. Code only, so it works with LLM off.

The code router already called a line like this `build` and passed it through. The ladder then logged it (`Logged: …`, chip `BUILD · code`). The switchboard plan (`docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md`) left that label as a pass-through. This lane does the list form before the ladder. A habit, a widget, a countdown, and "add this to …" stay with the lanes that already do them.

## What it reads

> create a list called "Foxtide Show Episodes" with 10 items (new item type "Episode"), with temporary titles episode 1 - episode 10. Give each episode item a text type attribute called "Outline".

The same lane also reads a shorter count-first shape with no `called`:

> Create a list of ten chapters, type Chapter, a text field Synopsis

(`make a list of 10 …`, `text field` without `a`, and digit or word counts through forty.)

| Part | Read as |
|------|---------|
| create / make / build / set up a list called (or named, titled) | A new list. The name is quoted, or the words up to `with` |
| make a list of 10 chapters (digit or word count, then a noun) | A new list named from that noun (e.g. Chapters), that many numbered items |
| type Chapter (comma clause, not only `item type`) | That item type |
| a text field Synopsis (`field` / `attribute`, `called` optional) | A text (`string`) attribute |
| add N items to a list / give the X list an attribute | A list you already have. A missing name is not created |
| new item type "Episode", item type Episode, of type Episode | That type. A type you don't have is made. A built-in type is used as it is |
| with 10 items | Ten items. With no titles, they are named from the type (`episode 1` …) or `item 1` … |
| titles episode 1 - episode 10 (also to, through, or `episode 1-10`) | Those titles |
| with items Dune, Emma, and Neuromancer | Those titles |
| a text / number / yes/no / date attribute called "Outline" | That attribute. Text is stored as `string` |

More than 40 items in one line is refused. "Add this to …", "add to grocery list: …", "make a list" with no name, and "create a countdown widget" are left alone.

## What it writes

One undo step (`BIM: build …`). Send `undo` and the list, the items, and a type this line made come back off.

- The list uses the new-list blue (`#3B82F6`), is not sent to the Scheduler, and points at the type.
- The attribute is on the type and on the list, and each new item carries it (a text attribute starts empty). A built-in type is left as it is, and the attribute goes on the list.
- Saying the line again adds only what is missing.
- The reply carries `listShow`, so the chat draws the list.

## Files

| File | Role |
|------|------|
| `parse.ts` | The read. Pure. Null when the line is not this |
| `run.ts` | Writes the stores, one undo step, the reply |
| `list-build.test.ts` | The Foxtide line, the smaller shapes, the lines left alone, and `undo` in BIM chat with LLM off |
