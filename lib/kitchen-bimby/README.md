# Kitchen BIMBY

_Last mapped: 2026-12-01_

Shopping lines, cooking ideas and food trips said in BIM chat, filed so they can be found again. Code only, no model: it answers at once with LLM on or off.

Before this BIMBY, on 2026-12-01:

- "add to grocery list: miso, eggs, garlic (bulbs), meat to slow cook" became a Stream card with the whole line filed four times, two made-up links, and a question about Carl's paperwork.
- "stuff to get at japanese grocery store: …" and "order online: super dark cocoa, popping chocolate" each became one item that held every thing.
- "cooking - want to pick cheaper cut of steak …" was read as food planned, "cooking: …" went to Inbox, and the bao-bun line was logged whole as a brain dump.
- "fish order at it's raw: … ok go tomorrow" was logged, and passing notes added "Can get, about 1 PM" to Tracking.

## What it reads

| You say | BIM does |
|---------|----------|
| "add to grocery list: miso, eggs, garlic (bulbs)", "grocery list: …", "add ghee to grocery list" | One item per thing on the live grocery list (`findGroceryList`). A thing already open there is not twinned. A short aside stays in the title ("Garlic (bulbs)"). A long aside ("(turbinado sugar or something idk, for lemonade and stuff)"), an "if they ever have it", or a "that were super lemony …" becomes the item's note. "(asap)" is hurry, not part of the name, and the item is A+. Commas inside brackets do not split |
| "stuff to get at japanese grocery store: …", "things to buy at costco: …", "get from amazon: safety pins, extension cord", "buy at costco: paper towels" | The same, on the list whose name holds the store's words (the one with most items wins), else a new list named for the store. "get from amazon:" is the store, not words in the first item's name. On 2026-12-01 "get from amazon: heavy duty safety pins, wood glue (asapppp), extension cord" became three grocery items, the first titled "From amazon: heavy duty safety pins" |
| "order online: …", "buy online: …" | The same, on the list named as you said it, else any "order … online" list, else a new "Order online" |
| "cooking: confit egg yolks", "cooking - …", "cook:", "recipe idea:", "meal prep:" | Each idea on the cooking list named as you said it, else "cooking", else a new "Cooking". Ideas split at "also" or ";". The title is your own words cut short ("BBQ pork bao buns"); a pasted article alone is titled by its subject ("Carpaccio"). Your words and the pasted text are kept whole as the note. "this week", "today", "tomorrow" put the idea on that To Do; "asap" or "!!!" makes it required. An idea you already had gets the new words as a note, not a twin |
| "cooking idea: create a little sharpie scissor white tape labeling station for deli cups to label dates … idea relation to cleaning kitchen as well" | A thing to set up, not a dish. "create a little" and a purpose ("to label dates …") leave the title: "Sharpie scissor white tape labeling station for deli cups". Saying cleaning the kitchen ("cleaning kitchen", "kitchen cleaning", "organize the kitchen") puts it on Tidy's Kitchen too (else a list named for kitchen cleaning, else a new "Kitchen cleaning"). An open item you wrote before that shares three rare words ("sharpie", "label", "deli") is linked as `related` and named in the reply. On 2026-12-01 this line was kept with the whole sentence as its title, only on "cooking idea", with the reply "Kept a cooking idea on cooking idea" and "a note on each" for one idea, and the Oct 23 chicken-stock line that already asked for Sharpie, labels and deli cups went unmentioned |
| "fish order at it's raw: … ok go tomorrow" | A To Do "Go to It's Raw for fish" on "Places to eat" (made if missing), on To Do for the day said. The order is kept whole as its note |
| "what are some things I was thinking of cooking", "what did I want to cook?", "cooking ideas", "what are my cooking ideas", "things i want to cook list", "what should I make for dinner" | Every cooking list (cooking, cook, want to cook, recipes, meal ideas; not Tidy's Kitchen or a grocery list) as one card. The reply names every idea still open. On 2026-12-01 "cooking ideas" and "things i want to cook list" were logged as thoughts (no "?" and no ask-word), and "what are my cooking ideas" showed only the list named Cooking idea |
| "what are big expensive things i want?" | Never taken here. Lane `wants` (`lib/wants-bimby/`, before this one) answers from the want and need lists. "things I want" counts as a cooking ask only with "to cook", "to make", "to bake" or "to try" after it. On 2026-12-01 this line got 54 cooking ideas |
| "if I were to go to the store right now, what should I get?", "what do I need from the store?" | The grocery list as a card, its open items in the reply. Cooking ideas on To Do today or this week are named after it ("Cooking this week: …"), since the shop is likely for them. The `?` may sit mid-line ("…what should i get? respond with a good approximation of the grocery list"). On 2026-12-01 these lines got a general chat answer and then, through the overdue reader, a "Which one?" of unrelated to-dos |
| "what did I want from the japanese grocery store?" | That store's list as a card, its open items in the reply |
| "get soda water to make sparkling lemonade (and simple syrup lol)" | Each thing on the grocery list (the bracketed "and …" too), "for sparkling lemonade" as each one's note |
| "i want to cook scallops soon", "cook fries in beef tallow", "make tiramisu at home, also make …", "use those beans in the fridge" | Cooking ideas with no header. "make" counts only with "at home" or "from scratch", so "make a call" is left alone |
| "carrots over whipped feta", "fries in beef tallow tonight", "want to make bao buns this week", in a kitchen chat | A cooking idea (a day at the end puts it on that To Do). A kitchen chat is one named for food ("grocery and cooking", "dinner ideas", "Costco run"), or with a KITCHEN reply in its last 30 minutes. To-do verbs (figure out, plan, call …), names, numbers and questions are never read this way. "making garlic confit now" is a log, not an idea |
| "need eggs", "out of olive oil", "running low on rice", "get feta", "need to buy butter", "miso, eggs, garlic", "ponzu", "also milk", in a kitchen chat | Each thing on the grocery list. Which way the chat leans decides a bare word: the last Kitchen reply (a grocery one or a cooking one), else the chat's name when it names one side only. A bare word goes on the grocery list unless the chat leans to cooking. Not food: "out of time", "need a nap", "get the mail", "pick up Carl at 5". A BIM command is never an item: "habits", "lists", "today", "groc", "list", "undo". On 2026-12-01, after a grocery add, "habits" was filed as a grocery item named "Habits" |
| "with hot honey and cashews", right after a cooking idea | Added to the idea kept in the last 15 minutes: "Carrots over whipped feta with hot honey and cashews" |
| "what was the corn chowder recipe?", "how did I make the corn soup?" | Recipe cards first, then every item and log that names the dish or a kin of it (chowder, soup, bisque, stew) with its other words ("corn"). The clause is quoted with its date, and a key keeps it on your cooking list. The corn chowder was "soup which was 1 can of corn …" in the food log of Nov 22. A Google search that names the dish is quoted too, with the page opened right after, when search history is saved |
| "how did i make that muffin tin monkey bread like a while ago? check my google search history" | The dish is "muffin tin monkey bread" ("a while ago" and the history ask are not part of the name). Answered from Google searches kept on this computer (Sources → Browser), preferring one at least two weeks back, plus the page opened within 20 minutes. "A week ago" still narrows to that window. With no history saved, the reply says so. A log of the question itself is not quoted as the recipe. On 2026-12-01 the 7:13 log of this line was quoted back at 7:36 as “what you wrote” |
| A pasted recipe (a heading Ingredients, steps, and amounts), after that question | Kept as a Food-book recipe card named for the dish just asked (“Muffin tin monkey bread”), the paste whole as its text. Undo removes the card. It is not a brain dump. On 2026-12-01 the paste was a dump card: old flour to-dos amended, “Bake for 20–25 minutes” filed to Inbox |
| "summarize my cooking ideas list", "summarize my cooking ideas" | Never taken here. Lane `list-about` (before this one) sums up every cooking list (`cookShow`). On 2026-12-01 this line was kept as a cooking idea |
| "list all the complete recipes I have saved in brain2", "what recipes do I have?", "how many recipes have I saved" | The Food book's recipe cards. A card is complete when it is saved (not a draft) and has ingredient lines or written steps of 40 characters or more (`recipeComplete`). Complete ones are named with ingredient count and servings, the rest are counted and named, and recipes written out on a list named for recipes are named after. On 2026-12-01 this line was logged as a note. "recipes I want to make" stays a cooking-ideas question |
| "we're out of eggs", "ran out of olive oil", in any chat | On the grocery list, and every live Kitchen lot of it marked used up, in one undo step. Outside a kitchen chat only when every thing named is a food the Kitchen knows (a lot in stock or the catalog). "out of time", "ran out of tape" are left alone |
| "i made it like a week or so ago", after a recipe answer | The same search, narrowed to about then; "That fits" when it matches |

Every write is one undo step. Shopping and cooking replies carry the list card (`listShow`), so you can tick and open items there. A cooking reply names the list once ("Added to cooking idea" when the list is itself named for ideas) and says "its note" for one idea.

## Flow

_Last mapped: 2026-12-01_ (second pass: lines with no header, the store question, recipes.) Lane `kitchen` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), after `list-show` and before `list-add`, `food`, `stream` and the ladder. Skipped while a ritual or a clarify question is open. A photo still waiting on "journal, outfit, log, or inbox" does not count, unless the line is that answer. On 2026-12-01 a held photo ("periods of history europe") made the muffin-tin monkey bread question a log line. The lane body in `lib/ingest/bim-chat.ts` names each write for BIM chat's `undo` (`notePhoneWrite`). A recipe question also loads the Google searches kept on this computer (`loadKeptVisits`) and passes them to `tryKitchen`. Passing notes skip a `KITCHEN` reply.

## In step with the Kitchen and Tracking

_Last mapped: 2026-12-01._ `lib/kitchen-sync.ts` keeps what this BIMBY files in step with the rest. The grocery list it writes to is the same one the Kitchen panel in Tracking, Food shows (its old own rows move onto it). Ticking a thing there, in Lists, or with "got milk" puts it away in the Kitchen. A Kitchen lot used up puts it back on the grocery list. A plate of a recipe logged in Tracking ticks off the cooking idea of that dish. `fileGroceryThing` is the one way the sync and the panel add a thing.

## Files

| File | Role |
|------|------|
| `parse.ts` (+ `.test.ts`) | Pure. `readKitchen`, `asksCookIdeas`, `readShopItems`, `readShopItem`, `readCookIdeas`, `readCookIdea`, `readWhen`, `splitTop`, `itemKey`. Tests use the real lines of 2026-12-01 |
| `run.ts` (+ `.test.ts`) | `tryKitchen` (the lane), `fileGroceryThing`, `recipeComplete`, `findStoreList`, `findOnlineList`, `cookLists`, `cookShow` (every cooking list as one show, for `list-about`). Tests file the real lines into a store seeded with the vault's list names |
| `recipes.test.ts` | Through BIM chat: "list all the complete recipes I have saved in brain2" answered from the Food book, and the muffin-tin monkey bread question answered instead of logged |
| `chat.test.ts` | Through BIM chat: a chat named "grocery and cooking" files plain shopping lines and dish lines; after a Kitchen reply, a bare thing goes on the grocery list |

## Limits

Checked on 2026-12-01 against the 13,328 item titles in the vault: four lines were taken, all rightly, once "Order from Chaos: …" (a book) was ruled out. Not checked in the running app. Lines already filed before this BIMBY stay as they were. A cooking line without a header and without a cook verb, and a shopping line without "grocery list", are taken only in a kitchen chat. BIM chat passes the chat around a line as `KitchenContext` (`kitchenContext` in `lib/ingest/bim-chat.ts`): `kitchen`, `lean` (grocery or cook), `lastIdea`, `lastRecipe`, and `isFood` (filled by this BIMBY). Older chat lines before the last 30 minutes, and other chats, are not read.

Undo does not snapshot the Kitchen store; the sync and the used-up undo hook reverse their own Kitchen writes instead.

**Planned:** ingredients of a cooking idea offered for the grocery list; a recipe card's missing ingredients offered when its idea is put on To Do; a store item shown on the grocery card when you are at that store.

Test: `npx vitest run --exclude ".claude/**" lib/kitchen-bimby`
