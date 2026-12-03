# `lib/list-show-bimby/` — List Show BIMBY

_Last mapped: 2026-12-01_

Finds a list from BIM chat and shows what is on it. Lane `list-show`, right after `timer` and before every shape lane and the Ask. Code only, works with LLM off.

Before, "what books do i own?" went to the Ask flow. It read log rows that said "books" ("cooking carl's books for lease"), never the Books I Own list, and said it did not know.

## What it takes

Only a line that asks to see: an ask word (what, which, show, list, pull up, …) or a closing "?", or a bare "shopping list". A line with add, put, move, remove, mark or a `:` command is never taken. A bare `groc` / `store` / `grocery` / `groceries` / `shop` / `shopping` is the live grocery dump as this card (`pickGroceryList`), not the numbered Telegram pin. `groc milk` still adds.

- **By title.** Every content word of the line must be in the list's name, and every content word of the name must be in the line. "What books do I own?" finds **Books I Own**, not **Books** or **books i want to own**: the title with the most words said wins, then the one with words said whole ("grocery list" over "groc"), then the one with fewest words left over. Verbs like watch, read, buy, try are allowed beside the name, so "what films do I want to watch" finds **Films**. One name kept more than once (three "Reading List"s) is one list. Lists BIM never files to (`skipListIdsFor`: Instagram follows, word decks, Completed, All Items) are never shown.
- **By period.** A to-do ask with a window: today, tomorrow, this or next week, this or next month, a month's name ("to do in march" is next March once March has passed). Items are the ones scheduled in it (`taskScheduledOnDay`, `…InWeek`, `…InMonth`), because the "To Do - December 2026" lists are filled by schedule, not by membership. _2026-12-02:_ "What is my to do list?" or "show me my todos" names no window and means today; before, it fell to the Ask, which answered from message rows with a cooking list.

A want question with no list noun ("what do I want on amazon?", "what do I need for the house?") is taken first by lane `wants` (`lib/wants-bimby/`), which pools every want and need list.

A cooking-ideas ask ("cooking ideas", "what are my cooking ideas", "things i want to cook list") is left for the Kitchen BIMBY. On 2026-12-01 "what are my cooking ideas" matched the list named Cooking idea and showed only that list.

A question about something else ("what did Carl say about books?") has a word no title holds, so it goes on to the Ask.

A question about a person is never a list named for them. "Who is Carl?", "tell me about Carl", "what about Carl?" go to the Ask, which answers from Carl's person page and what you told BIM. A title with an act word ("tell carl": tell, show, give, read, …) is taken only when the line says that word or "list": "what's the list of things I want to tell Carl?" and "what do I need to tell Carl?" show it; "Carl?" does not. Before, "who is carl?" showed **tell carl** because "tell" is filler and the title was left as just "carl".

## The card

The reply carries `listShow` (`BimLine.listShow`): `{ title, listIds }` or `{ title, period }`. `itemIds` keeps only those items, in that order; the Wants BIMBY uses it to show its pick from many lists, with `listIds[0]` still where Open goes. `components/Bim/list-card.tsx` draws it from the live store. The box selects an item (it does not complete it); the title opens the item; **Open in Lists** goes to the page. Secret items show only when chat secrets are on.

## The Ask

Separately, `lib/bim-flow/retrieve.ts` now names the lists an item row is on (`item on Books I Own`), so "do I own Dune?" through the Ask sees the list.

## Files

| File | Role |
|------|------|
| `find.ts` | Pure. `asksToSee`, `readPeriod`, `findList`. |
| `run.ts` | `tryListShow` (the lane body), a bare `groc` dump, and `showItems` (what a show holds, open first). Stores come in as `deps`. |
| `find.test.ts` | Titles from the real vault's names, periods, writes left alone, person questions left to the Ask, `groc` as a card, and cooking-ideas asks left for the kitchen lane. |
| `about.ts` (+ `.test.ts`) | `asksAbout`, `describeShow`: what a list is about, or a summary from its titles. |

Checked against 757 past BIM, Telegram and BIMBY lines (`data/bim-log-export/`): none was taken. Not checked in the running app: the dev server on port 3000 did not answer. The card is checked by `components/Bim/list-card.test.tsx`.

**Planned:** when two different titles fit a line equally, offer a key for each; today the first one wins.

## What a list is about

_Last mapped: 2026-12-01_

Lane `list-about`, right before `list-show`. "What are they about mostly?" within 30 minutes of a list shown (or described) in BIM's last three replies, or a line that names the list ("what are the books I own about?"). `about.ts` reads the line; `lib/lists-helper/profile.ts` (the Lists BIMBY's read) counts the genre, subject, Dewey, tag, author and year attributes, with up to four example titles per term. LLM on: the `prose` model writes three or four sentences from those counts and examples. LLM off or a failed call: code writes them. The counts fold under the answer. The reply carries `listRef`, so a second follow-up still means that list.

Checked on the real Books I Own (173 items) with code and `qwen2.5:14b`. Not checked in the running app.

### Summarize any list

_Last mapped: 2026-12-01_

"Summarize my cooking ideas list", "summarize this list", "can you sum up that list?", "summarize my reading list" take the same lane. On 2026-12-01 "summarize my cooking ideas list" was kept as a new cooking idea: the ask test read `summar\b`, which never matches "summarize". It now reads `summar\w*`, sum up, recap, rundown, break down and tl;dr.

A list is found three ways: the card BIM showed in the last 30 minutes, a list title in the line, or a name a BIMBY keeps (`resolve`: "my cooking ideas" is every cooking list, from `cookShow` in `lib/kitchen-bimby/run.ts`).

A list that keeps no genre, subject or tag (cooking ideas, notes, a to-do list) is summed up from its titles. Route `LIST · summary`. Code says how many are open and done, the words that come back across titles (`recurringWords`: "steak (3)"), and the four newest (`titleSummary`). LLM on: the model groups the titles into a few themes with real items for each (`modelTitleSummary`). The recurring words fold under the answer. A list with genres or tags is still read by its counts, as above.

Tests: `about.test.ts` (the 2026-12-01 line through BIM chat, LLM off).

**Planned:** the 14B still says "delve" and "additionally" and quotes titles with single quotes; tidy that after the call. Unit tests for `codeSummary`.
