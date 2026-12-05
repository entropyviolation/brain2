# Habits BIMBY

_Last mapped: 2026-11-02_

A BIMBY for one job: daily habits. Desktop only today: Home → Habits → **Chat**. Built the way the
[Tracking Helper](TRACKING_HELPER.md) was: **the model points, code computes**, self-hosted models only, and a
rules reader that still works with Ollama off. Every change is a proposal; nothing is written until the person
accepts a row or presses **Accept all**.

Named a BIMBY (BIM + baby: a small, single-job sub-agent; see `CLAUDE.md`). Code names say BIMBY (`useHabitsBimby`, `HabitsBimbyFlow`, `habitsBimbyBlueprint`). The paths the brief fixed keep `habit-helper`: `lib/habit-helper/`, `/lab/habit-helper`, the Blueprint id and surface, and the `habithelper-*` storage keys.

## What it does

| You say | It proposes |
|---------|-------------|
| "daily habits completed - drank water, read 10 pages, stretched" | Drink water off → on; Read 5 pages 0 → 10 pages; Stretch off → on |
| "walked for 30 minutes then ate a chocolate bar…" | Exercise 0 → 30 min, when Exercise lists walking (a keyword or a Tracking tag). The chocolate bar is ignored |
| "I didn't go outside today because I woke up too late and it was dark" | Go outside → missed, reason "I woke up too late and it was dark", exactly as written |
| "yesterday I read 20 pages" | Read 5 pages on yesterday's date → 20 pages |
| "I read for a while" (with Read 5 pages and Read the news) | Asks which one, with a key for each |
| "Give relevant shorthand names to all of my daily habits that don't already have them" | A table: habit → `shorthandName` ("read 5 pages" → read, "clean for 15 minutes" → clean, "go outside" → outside), unique, editable |
| "what's left today?" | Each open habit with one nudge from its own record |
| "show my reasons for go outside" | A count of reasons and themes, and a **Reasons** view |
| "which habits do I complete the most/least?" | A ranked rate over this week, last week, this month, the last N days, or the last 30 days: `Most:` three habits, `Least:` three, each `met/eligible (rate)`, plus today so far |
| "use my BIM chat logs to see if there are completed habits this week that got looked over or not logged" | The lines read, then one row per completion the cells do not have, on the day the line was sent, for Accept |
| "propose new BIM chat keyword connections for my existing habits" | One row per repeated BIM line a habit does not listen for yet: habit ← “drank water”, said 14 times on 9 days. Accept adds the whole-message keyword and turns the BIM Keywords source on |
| "mark all daily habits done today" / "mark water and stretch missed yesterday because I was sick" | One row per habit, from the same code a log line uses |

| "delete all existing habits" | A list of every habit (all frequencies) and "Are you sure?". Only "yes, delete them" deletes them, with every cell |
| "delete all built-in habits" | The same, for the stock habits Brain2 started with (`task-*` ids) |
| "delete all habits I have never completed" | The same, for habits with no cell ever done or met. "built-in habits I never did" uses both filters |

These are the shipped tests in `lib/habit-helper/tests.ts`, replayed with no model, and read by rules, on every
test run.

**Asking why.** On open, and after each answer, the BIMBY may ask why a habit was missed: first a cell marked
missed with no reason, then a habit missed 3 of the last 7 days. One habit at a time, at most 3 a day. The
answer is saved word for word as the cell's `missReason` (after approval). "skip" passes. A message that is a
question, a request for the record, or a bulk mark is answered instead of saved, and the why-question stays open.

**Encouraging.** On open, once a day, it lists today's open habits with one nudge each, most specific first:
the time it is usually done ("You usually do this before 11 am; it's 9:40 am", from when met cells were written),
how much is logged so far, a streak, a rate, or when it was last done.

## The idea: the model points, code computes

A small model asked to "update my habits" invents habit names, rounds numbers, mixes up days, and paraphrases
the reason. So the model does only what code cannot: **decide which clause is about which habit.**

1. **Tag in code** (`tags.ts`): clauses `[C1]`, amounts `10 pages[N1]` (an hour is 60 min), days `yesterday[D1]`,
   negations `didn't[X1]`, reasons `because …[B1]`.
2. **One schema-bound call** (`match.ts`). Every field is an enum of ids that exist, so the model cannot name a
   habit, a number, a day or a reason that is not there.
3. **Code does the rest** (`compute.ts`): unit conversion to the habit's own, the goal when no amount is said,
   "another" adds, the day by calendar, the reason as written, and an ask when two habits fit the words equally,
   whatever the model said.

Matching words come from the habit's name, its shorthand, its keyword phrases (`lib/habit-keyword-source.ts`)
and the names of the Tracking tags that fill it (`trackingLink`, `lib/habit-tracking.ts`).

## An expert on the record

_Last mapped: 2026-12-04_

The BIMBY also answers from the person's own cells and BIM lines, in code and with no model. **Stats** rank
daily habits by completion rate over a window the words name (this week, last week, this month, last month, the
last N days, all 60 days it can see, else 30). Only ended days count; today is a separate "so far" line. The reply
gives `Most:` and `Least:` with `met/eligible (rate)`, and the habit the question names gets its rate, streak and
last done.

**The BIM log audit** reads the person's own lines in the window (the BIM chat transcript and the ingest log). A
line is placed on the day it was sent and read with the same tags and lexicon as a log line. A clause counts only
when it says it was done — a done verb ("did", "finished", "drank", "walked", "started") or an amount in a real
unit — and one habit's words win outright. A bare mention is not a completion, so a values list ("honesty, kindness,
health"), a shopping note ending "add to christmas list", a task dump, a link, a question or a want ("bought
water", "need to") is left alone. A short message that is only a yes/no habit's own word ("skincare") is taken;
a goal habit needs a cue. A cell already met is not proposed again, and neither is a row already waiting for
Accept. What is left becomes an ordinary row on its own day, so a reading line still logs its Book. The reply says
how many lines it read and lists what looks unlogged.

**Bulk marking** reads "mark all daily habits done today", "mark water and stretch missed yesterday because I was
sick" and "mark read and clean undone". The status, the `all` or the list, and the day come from code; each habit
becomes the same row `computeItem` builds for a log line. Nothing writes until Accept.

**Keyword connections** (`lib/habit-helper/connections.ts`) read the person's BIM lines and find short whole
messages they sent at least twice, on two different days, that one habit's words clearly name and the habit does
not already listen for. "drank water" for Drink water, "skincare" for Skin care. A line with a number ("read 10
pages"), a want ("bought water"), a command or a question is left alone. The row says habit ← phrase and how often
it was said. Accept adds the phrase to the habit's BIM Keywords (`textTriggers`), turns the `keywords` source on,
and adds the BIM Keywords pipeline row with "true if received" — the same fields the habit form writes. Edit the
phrase on the card first if the words should be different. A habit whose BIM Keywords row is a logged pattern or a
count is skipped, because one row has one use.

A question is never an answer. `looksLikeQuestion` (`lib/habit-helper/insight.ts`) runs before the why-question
branch, so "which habits do I miss most?" asked while a why-question is open is answered, not saved as that
habit's miss reason. The why-question stays open, and one line at the end says so. The same guard keeps a
question with no why-question open out of the model's `log` route, where it could have been read as a completion.

## Where things are

| Piece | Path |
|-------|------|
| Logic, flow, tests | [`lib/habit-helper/`](../lib/habit-helper/README.md) |
| Chat dialog, proposal table, Reasons view | [`components/Home/Habits/helper/`](../components/Home/Habits/helper/README.md) |
| Flow lab | [`components/Lab/HabitHelper/`](../components/Lab/HabitHelper/README.md), route `/lab/habit-helper` |
| Blueprint | `lib/agents/adapters/habit-helper.ts` |
| Shared model plumbing | `lib/bim-flow/ollama.ts`, `crew.ts` (`escalate`), `chat-models.ts` |

## Writes

Approved rows go through `useHabitsStore.updateCompletion` and `updateTask`, the calls a hand edit makes.
_Last mapped: 2026-11-30_ A cell write passes `source: "llm-suggestion"` and a `HabitCellChange` note with the
person's whole message and the day it was said: "Accepted from BIM chat, in your own words: “…” on 11/30/2026"
("Neutrally accepted" for the Neutral key). A reading row that names a book also logs its pages on that Book
(`lib/habit-helper/subject.ts`, see the folder README).

**Deleting in bulk.** _Last mapped: 2026-12-01_ The one write that skips Accept, and the one that cannot be
taken back, so it is read in code and asked twice (`lib/habit-helper/purge.ts`). The reply names the habits and
asks "are you sure?". Only a plain typed yes within 15 minutes deletes, through `applyPurge` →
`useHabitsStore.deleteTasks` (one write: the habits, every daily, weekly, monthly and season cell, and their
exemptions). "no", or any other message, keeps them. Said in BIM chat, it reaches the BIMBY the same way, and so
does the yes (see `lib/habit-helper/README.md`).

## Limits and Planned

- Daily habits only. Exemptions are not read when counting misses.
- While a why-question is open, a statement is its answer unless it reads as a log. A question or a data request
  is answered, and the why-question stays open.
- The BIM log audit is code-only and reads only the person's own lines; a doubtful line is left alone.
- **Planned:** mass edit a habit's definition (goal, name, frequency); weekly, monthly and season habits in the
  stats and the audit.
- **Planned:** BIM hands a habit message to the BIMBY.
- **Planned:** push or notification reminders for open habits.
- **Planned:** the phone shell; weekly, monthly and season habits.
