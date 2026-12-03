# `lib/wants-bimby/` — Wants BIMBY

_Last mapped: 2026-12-01_

Answers "what do I want to buy?" in BIM chat from every list that holds things to get. Lane `wants`, right before `list-show` and `kitchen`. Works with LLM off; with LLM on, the local model guesses prices in the background. Reads only, so no undo.

Before, on 2026-12-01, "what are big expensive things i want?" matched the Kitchen BIMBY's cooking recall ("things i want") and was answered with 54 cooking ideas. "What do i want on amazon?" and "what do i need for the house?" would have shown only the list named Amazon or "needed for the house", so the lane sits before `list-show`.

## What it takes

An ask (what, which, show, list, how many, … or a closing "?") with a want word: want, wish, wishlist, need, buy, purchase, splurge, saving up, looking for, shop for, "should I get". It also needs one of: a size word, a store, a room, "things", "stuff", "items", "purchases", or "want to buy / get / order".

| You say | BIM does |
|---------|----------|
| "what are big expensive things i want?", "what are the biggest purchases I'm saving up for?" | The big buys, grouped: trips and tickets, furniture and home, tech and gear, appliances, big buys, other big buys. Most expensive first when prices are known, with the total. Ten per group in the reply, all on the card |
| "what do I want to buy?", "show me my wishlist" | Every open thing, newest first, and how many read as big |
| "what cheap stuff do I need?" | The small things |
| "what should i be looking for on amazon", "what should I get at target?", "what do i want from ikea?" | **Kept for** the store first: on a list named for it ("Amazon", "get from amazon"), kept with it (`store`), or naming it ("spoon holder thing maybe amazon too"). Then **could get there too**: things of a kind that store sells (`STORES[…].sells`, `deptOf`) |
| "what else do i need for the bathroom?", "what big things do I want for the house?" | Things for that room: kept with it (`room`), on a list named for it, or named for it ("shower curtain", "bidet"). "The house" holds every room's things too |

Sizes, stores and rooms mix: "what expensive stuff do i want for my living room".

Left to other lanes: food and cooking, a grocery store (grocery, market, Costco, Trader Joe's), an unknown "from X" (the Kitchen BIMBY's store recall), a to-do, a day word ("today", "done"), a gift for someone else ("for Carl"), a bare "get" or "own", "want to <verb>" with any verb but buy, get, order, look, shop. A line with a noun of its own ("what books do I want to own / buy?", "what films do I want to watch?") names a list, so List Show takes it. A `:` line is never an ask.

## Which lists

`wantLists`: a name with wanted, wish list, needed, shopping, "to get", "to buy", "to order", "get online", online orders, Amazon, Temu, TikTok shop, "get me as gifts", "want to own". Not grocery lists (`isGroceryListName`), cooking, eps, texts, money, healthcare, a person's name, gift ideas for others, purchased, copies, or "wishing for". On 2026-12-01 that was 20 of the vault's lists and 262 open things.

One thing kept on several lists ("Essential oils" on five) is one row (`thingKey`). Done and cancelled items are left out. The card (`listShow.itemIds`) shows exactly the rows the reply counts.

## Size

Big is $100 and up (`BIG_AT`), small under $25 (`SMALL_AT`). A price comes from, in order:

1. The item's own `price` or `cost` (the Shopping item type keeps `price` and `store`), or a "$40" / "$1.2k" in its title or note. Shown as `$450`.
2. The model's guess (LLM on, a "big" or "cheap" ask). Shown as `~$150`. The chat never waits: the first ask answers by name and says it is guessing N prices in the background; the next ask uses them. Guesses are kept in localStorage (`brain2.wants.priceGuesses`), so each thing is guessed once.
3. The name (`bigKind`): furniture, tech, appliances, trips and other big words. Only the words before a `(` count. A part of a big thing ("omnichord cord", "stuff to mount circle mirror") and a thing said small ("little bench or shelf") are not big.

The reply says how many prices it had and where the rest came from.

Checked on the vault on 2026-12-01. By name: 30 big of 262. With `qwen2.5:14b-instruct`, every guess at once: 18 big, about $1,800 all told, in 7 minutes. That is why guesses run in the background. That run put many things at a round $100, so the prompt now asks for specific prices and gives hobby supplies and trip tickets as examples. Not re-run since. Stores: 12 things kept for Amazon, 115 Target could have. Rooms: 10 for the bathroom, 16 for the kitchen.

## Files

| File | Role |
|------|------|
| `parse.ts` | Pure. `readWantsAsk`, `STORES`, `ROOMS`, `deptOf`, `bigKind`, `isSmallThing`, `BIG_KINDS`. |
| `run.ts` | `tryWants` (the lane body), `wantLists`, `ownPrice`, `guessPrices`, `clearGuessedPrices`. Stores and the model come in as `deps`. |
| `run.test.ts` | The vault's list names and titles; asks left to other lanes; store, room, kept price, model guess and the background path; the 2026-12-01 line through BIM chat with LLM off. |

Not checked in the running app.

**Planned:** a key on the card to save a guessed price onto the item; a store said by the item's kind when no store is named ("where should I get the bookshelf?").

Test: `npx vitest run --exclude ".claude/**" lib/wants-bimby`
