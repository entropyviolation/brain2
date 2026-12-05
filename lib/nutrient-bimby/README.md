# Nutrient BIMBY

_Last mapped: 2026-12-04_

How much of a nutrient, a food, caffeine or water you had, and what you are low on, added up in code from the Food book and your intake entries. Before this BIMBY, "how much sodium have i had in last month" went to the Ask flow. It reads log rows, not plates, so it said "I don't know … the notes do not record it" and asked to be told. No model, so it answers at once with LLM on or off.

## What it reads

| You say | BIM says |
|---------|----------|
| "how much sodium have i had in last month", "how many calories did I eat yesterday?", "what's my vitamin c intake lately?" | The total for the window, then about how much a day over the days with food logged and the share of the daily value (sodium 2,300 mg, fiber 28 g, …), the three biggest sources by entry, how many days have no food logged, and how many entries use an estimate |
| "average protein a day this week", "daily sodium" | The same, led by the daily average |
| "how much added sugar and fiber have i had this month" | Each nutrient named, in turn |
| "how many red bulls have I had this month?", "how many coffees this week" | How many plates and intake entries name it, on how many days, the servings when a count was said, what the plates add up to, and the caffeine. A food never logged is passed on to the other lanes |
| "how much caffeine have i had today" | Caffeine from plates (a looked-up number, else the drink table) plus drinks logged by name with no plate, against the 400 mg suggested daily limit |
| "how much water did i drink this week?" | Plain water (sparkling counts) from water entries and plates, in L and cups, the daily average, then the other drinks' liquid and the total fluid |
| "what nutrients am i missing most", "which vitamins am I low on?" | The six lowest nutrients against the daily value (a day's average over the days with food logged), with everyday foods rich in each; the limits that are over (sodium, added sugar, saturated fat, cholesterol, caffeine); what is at or above the daily value; and what has no numbers |

Left alone: "how much sodium is in a pickle?" (a fact about the food, no I/my), "what is sodium?", food said as a statement (the Food BIMBY files it), "how much did I spend" (money).

## How it counts

- **Nutrient words**: every Food book label (`NUTRIENT_FACE`, `NUTRIENT_LAB` in `lib/kitchen-nutrients.ts`) plus aliases ("cals", "carbs", "salt" for sodium, "b12"). Longest phrase first, so "added sugar" is not read as sugar.
- **Window**: "in (the) last month" and "past month" are the last 30 days; "last 2 weeks", "past 3 months" that many; "ever" is all time; a named span ("last month" alone, "this week", "yesterday") as `parseWhen` reads it. Bare "last month" is the calendar month. No time word: the last 30 days, and the reply says so.
- **Plates**: accepted plates whose tracking entry falls in the window. Each plate's nutrients are its accept snapshot, else the foods' numbers now (`nutrientsForPlate`). A source is the entry's title. An entry is an estimate when a food on it is named "(estimate)" (the Food BIMBY's guess).
- **Drinks** (`drinks.ts`): a table of usual servings (coffee 95 mg in 240 ml, espresso 63 mg, cold brew 200 mg in 16 oz, Red Bull 80 mg in 250 ml, Monster 160 mg, Diet Coke 46 mg, tea 47 mg, water a 250 ml glass…), the more specific first ("diet coke" before "coke", "decaf" before "coffee"). The amount is read from the words: a count ("2 coffees", "x2"), a volume ("16 oz", "500 ml", "1.5 liters", "2 glasses", "a bottle"), a size ("large" ×1.5, "small" ×0.75), or "100mg". On a plate, a drink line's grams are taken as ml. A plate's caffeine is its looked-up number when there is one, else the table. Every table number is marked an estimate. Why: the Food book had no caffeine number and no water at all, and most drinks come in as a bare intake from the BIM grammar ("had a cold brew" → intake drink "a cold brew").
- **Caffeine** is a Food book nutrient now (`caffeineMg` in `lib/kitchen-nutrients.ts`, group Other on the Food page's More), filled by USDA (ids 1057, 262) and Open Food Facts (`caffeine_100g`). Plates saved before read 0, so the table covers them.
- **What you are missing**: each nutrient with a daily value, averaged over the days with food logged. One counts only when at least half the plates have a number for it, because an estimate carries only calories, macros, sugar, fiber and sodium and would read as zero; the rest are named as having no numbers. Ceilings are listed only when over. Logged days under 1,400 kcal on average get a note that meals are probably missing. FDA adult daily values.
- **Secrets**: secret entries are left out, and spans stripped, unless secrets are shown in chat.

Route chip `NUTRIENTS · code · 4 entries`. The evidence fold has the totals, then one row per day with that day's amount and entries.

## Flow

Intake entries (`intakeClass` or an `intake` event kind) with no plate come in too, named by title or, with none, the pen's name. Lane `nutrients` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), right after `stats`, before `follow-through`. Skipped while a question is open. Body in `lib/ingest/bim-chat-lane-bodies.ts`.

## Files

| File | Role |
|------|------|
| `ask.ts` (+ `.test.ts`) | Pure. `readNutrientQuestion`, `namedNutrients`, `nutrientWindow`, `tryNutrients` over a `FoodLedger` |
| `drinks.ts` (+ `.test.ts`) | Pure. `DRINKS`, `drinkKind`, `readDrink`, `drinkByGrams` |
| `run.ts` | Reads the kitchen and tracking stores into a `FoodLedger` (`ledgerFromStores`): plated entries and every intake entry, with pen names. `askNutrients` |

Checked in the running app: the caffeine, water and missing questions reach the lane. The pane's data had no food or drinks, so only the empty replies were seen; the numbers are covered by tests.

**Planned:** Apple Health water and caffeine (the iPhone reader does not ask HealthKit for them yet); the Food BIMBY's guess carrying micronutrients, so "missing" covers estimated plates; a per-day chart in the evidence fold behind "Show the math"; the same totals as a `compute` fn in the Ask flow, so a question this lane misses still gets numbers.
