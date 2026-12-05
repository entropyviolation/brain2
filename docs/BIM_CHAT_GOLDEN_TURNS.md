# BIM chat: the golden turns

status: open
_Last mapped: 2026-12-05_

Seven lines from one evening (2026-12-04), what BIM did, and what the right handling is.
This is the acceptance test for “BIM chat actually works” — the rollout blocker in
[`BIM_CHAT_IMPROVEMENT_PLAN.md`](BIM_CHAT_IMPROVEMENT_PLAN.md).

Each turn names the read, the reply, what is written, and the seam in code. The lines are
paraphrased: the repo is public. The lane order they must satisfy is [`lib/ingest/bim-lanes.ts`](../lib/ingest/bim-lanes.ts).

**Status 2026-12-04:** turns 2, 3 and 4 are built and pinned in `lib/ingest/bim-chat-golden.test.ts`.
Turns 1, 5, 6 and 7 no longer end in "0 plans" or "that reads as a fix", but the card is not yet the
one written below. Each turn says what is still open.

**Status 2026-12-05:** the same file now also runs every turn at full length (`the full lines of
2026-12-04`). The trimmed lines had hidden a live bug: the full turn 1 says “the ios app … phone”,
and the Commands lane answers the whole plan with the iPhone reinstall command. It is pinned as
`it.fails` until fixed. Each open item below is an `it.todo` there.

## The turns

### 1. A deadline, plus foreign text

**Said:** a bandmate left to record; the model limit hit on both accounts; forced to work on
the band's CDs until at least midnight; the goal is to finish and ship them, including a 3D CD
file anyone can open by double-clicking. Then a quoted speech-to-text block about speakers.

**Read as:** one goal, one deadline, one definition of done — plus a block that is not the
person's words.

**Never:** “a brain dump with 0 plans”; a Coach memory (“my goals are …” is a life-goal
phrase, but the clock makes this tonight's objective, and `coach` is the lane that would
swallow it); a task made from the quoted block.

**Reply**
```
One goal with a deadline: ship the CDs by midnight — done when the 3D CD file opens on a double-click. The quoted block isn't yours, so I left it out.

Nothing is filed until you accept.
```
**Card:** one `to do today`, required, due 11:59 PM; the done-when as its note; a “break it
down” key. No question spent — a deadline dump knows its own next step.

**Built:** one brief, `Finish and ship the CDs, including the 3D CD file`, and the quoted block is
left out and named. **Open:** the deadline and the done-when on the card.

**Seam:** `lib/dump-bimby/parse.ts` (`readDump`). A single goal must count as a dump when it
carries a clock. The clock becomes the deadline; “done when …” becomes the note. A quoted
block (`“…”`, or a paragraph that starts mid-sentence) is dropped and named once. `looksLikeDump`
must not require several plans.

### 2. “what are my daily habits”

**Did:** 35.4 s in the Ask lane, a model answer from log rows: “includes playing guitar and …
the notes do not record playing guitar specifically for a recent day … built playlists on
November 24.”

**Read as:** a question about the habit board. The board is the owner of that fact.

**Never:** log rows, a model, a hedge (“the notes do not record…”), or a date that is not a
habit. A 35 s answer to a question code can answer in 5 ms is a bug on its own.

**Reply** (numbers are examples)
```
Six daily habits, from your habit board today:

• Skincare — done
• Make bed — done
• Water, 8 glasses — 5
• Read, 5 pages — 2
• Stretch — not yet
• Guitar, 20 min — not yet

3 of 6 done (50%). Best streak: Make bed, 41 days.
```
**Writes:** nothing. A `Habits` key under it.

**Built:** lane `habits` (`lib/ingest/bim-chat-habits.ts`), code only, with the `Habits` page key.

**Seam:** lane `habits`, `cost: "code"`, right after `nutrients` and before
`follow-through`, `skipWhen: OPEN`. Guard, so the executor's own `habits` menu is untouched:
the line must be a question (“what are my … habits”, “what habits do I have”, “am I on track
today”) — bare `habits` stays the command. Reads `useHabitsStore` (`WeeklyTask.frequency`,
goal, `WeeklyData` for today) and `lib/habit-week-streaks.ts`. “Daily” filters to daily;
“all my habits” groups daily / weekly / monthly / season.

### 3. “what's the hotkey to pull up bim chat”

**Did:** “Inbox: what's the hotkey to pull up bim chat…” — route `BRAIN2 IDEA · code`. A
question about the app was filed as a task.

**Read as:** a question about the app. `self` owns those; `brain2-idea` must never see one.

**Never:** a Brain2 list item, an Inbox item, or a model. The answer is a constant.

**Reply**
```
⌘J opens and closes BIM Chat from anywhere. Ctrl+J on Windows.

⌘K is search. On the phone, the BIM key in the bar does it.
```
**Writes:** nothing.

**Built:** lane `keys` + `lib/key-help.ts`, and `isBrain2IdeaLine` refuses a question.

**Seam:** lane `keys`, `cost: "code"`, immediately before `brain2-idea`, `skipWhen: OPEN`.
Takes only questions about the app's own keys and pages: `what/where/how/which … hotkey |
shortcut | key | open | page | tab | screen`, and “how do I get to X”. Answers from one sheet
(`lib/key-help.ts`) that `bim-self.ts` also uses, so the two can never disagree. Also tighten
`isBrain2IdeaLine` in `lib/ingest/brain2-chat-idea.ts`: a line ending in `?`, or opening with
what/how/where/why, is never an idea.

### 4. “brain2 :”

**Did:** “That reads as a fix to my last reply, but I can't tell what to change.”

**Read as:** an empty prefix. Nothing to file, nothing to correct.

**Never:** a correction, a model call, a question about what to change.

**Reply**
```
Nothing after “brain2:”. What's the item?
```
**Writes:** nothing.

**Built:** `lib/ingest/bim-chat-prefix.ts`, read first in `routeToBim`.

**Seam:** the prefix guard below, reading `brain2:` alone as empty.

### 5. The habits redesign brief

**Said:** simplify Habit settings “way way way down”; fix and improve the UI, the LEDs go, it
may have been better before; double-clicking a habit box should show more — its completions,
and derived completions (weekly/monthly from daily completion above a threshold you set); all
of it on the demo profile new users see. Then: “so many freaking texts to send. ugh.”

**Did:** “0 plans, 1 thought pattern.” The pattern was **Deferral** — fired by enthusiasm and
an unrelated to-do, which is a misread that will poison the ledger.

**Read as:** a design brief. Five work items, one of them an acceptance test. One side task.

**Never:** 0 plans; a Deferral pattern; “log the rest” around the enthusiasm.

**Reply**
```
That's a habits redesign brief: 5 items, and the double-click one depends on the settings one. Nothing is filed until you accept.
```
**Card**
1. `brain2: Simplify Habit settings — fewer switches, one page.` — “way down” was said about settings, and settings was called the worst part.
2. `brain2: Habit face pass — remove the LEDs, start from the older face.` — you said it was better before, so this is a restore, not a new design.
3. `brain2: Double-click a habit box → this cell's completions, who wrote them, and its derived source.`
4. `brain2: Show and edit the weekly/monthly derived-completion threshold where the cell shows the number.` — evidence: the daily-average rule, “above 50% or whatever you set”.
5. `inbox: Text people back.` — the rest is a real task, so it files as one, not as a log line.

**Built:** no Deferral, and 2 briefs on the brain2 list (“Fix habits habit settings”, “Add more to
double clicking habit box button”). **Open:** the full 5-way split needs a model, not rules.

**Seam:** `lib/dump-bimby/parse.ts` must read a brief (imperatives about one module) as
intentions, not as “the rest”. `lib/thought-patterns/patterns.ts`: Deferral needs its own
words (“later”, “tomorrow”, “not now”, “after”, “once I …”) — not “I'm pumped” and not a list
of other tasks. Item 4 already has its module: `lib/habit-daily-completion-average.ts`.

### 6. The rollout requirement

**Said:** much to do before the first multiuser rollout — BIM chat has to actually work, for
real, because it makes setup, maintenance and input easy, and it would dispense advice too.

**Did:** “That reads as a fix to my last reply, but I can't tell what to change.”

**Read as:** a requirement about the product, not a fix to a reply. The router guessed
`correct`; the correction lane must not get the line.

**Never:** a correction. Never a twin: said before, it amends.

**Reply**
```
Not a fix — a rollout requirement. Kept once: “BIM chat actually works, for real, before the first multiuser rollout — and it's where the advice comes from.”

You've said this before, so it amends that goal instead of adding a twin. Nothing is filed until you accept.
```
**Built:** no longer read as a fix; the line files on the brain2 list. **Open:** amending the
existing goal instead of adding a twin.

**Seam:** prefix guard, plus the correction guard below.

### 7. Tutorial and hosting

**Said:** before multiuser, bring the tutorial work back; an optional guided tutorial with a
cartoon BIM in the corner; first make BIM consistent for the inputs a new person would type,
and for me; and find how to host it — server and models up 24/7 for many users on other
devices and networks.

**Did:** `DUMP · code · 0.0s`, “0 plans, 0 thought patterns”, and the rest line wanted to keep
the whole thing as one log.

**Read as:** four items, with the person's own “need to first” setting the order.

**Never:** 0 plans; one log line holding four projects.

**Reply**
```
Four items — and you said “first” about one, so it goes first:

1. BIM consistent for the inputs a stranger actually types.
2. Tutorial work back.
3. Optional guided tour, cartoon BIM in the corner.
4. Hosting: server and models up 24/7, other people's devices and Wi-Fi.

4 is the long pole. 1 is what makes 2 and 3 worth showing. Nothing is filed until you accept.
```
**Built:** 2 briefs, one of them the tutorial. **Open:** the order, and hosting as its own item.

**Seam:** `readDump` reads “need to first …” / “before that …” as an order, and the card sorts
by it. Four items here are four intentions, not “the rest”.

## The reading contract

Ten rules, each earned by a turn above. A fix that breaks one of these is not a fix.

1. **A prefix outranks everything.** `brain2:`, `log:`, `inbox:`, `plan:`, `note:` are read in
   code before the correction lane, the router, and every shape lane. Empty prefix asks.
   (4, 5, 6)
2. **A correction must be able to answer the last reply.** No correction when: the last turn
   wrote nothing, the line carries a prefix, the line is a dump shape, or the last reply asked
   no question. (6)
3. **A question about the app is answered, not filed.** Keys, pages, commands: `keys`, then
   `self`. (3)
4. **Read from the module that owns the fact.** Habits from the habit board, lists from lists,
   money from finance. The Ask lane is the fallback, never the first reader of a well-shaped
   question. (2)
5. **A dump yields an effect, or says why not.** “0 plans, 0 patterns” is not a valid answer to
   a dump-shaped line: it either finds the items or files one project note. (5, 7)
6. **Foreign text is quoted out.** A pasted block, a voice-transcript artifact, or text that
   starts mid-sentence is not the person's words. Say it was left out. (1)
7. **Enthusiasm is not a thought pattern.** A pattern needs its own words in the line.
   (5)
8. **“First” reorders.** A sequence word in the line sets the card's order. (7)
9. **Code before model.** Any question a lane can answer from a store answers in code, under
   300 ms. 35 s is a bug. (2)
10. **Every answer names its source and its key.** “from your habit board today”, then the key
    that opens it. (2)

## Test table

| # | Line | Lane | Writes | Under |
|---|------|------|--------|-------|
| 1 | deadline + quoted block | `dump` | nothing until Accept | 200 ms |
| 2 | “what are my daily habits” | `habits` | nothing | 150 ms |
| 3 | “what's the hotkey to pull up bim chat” | `keys` | nothing | 50 ms |
| 4 | “brain2 :” | `prefix` | nothing | 10 ms |
| 5 | habits redesign brief | `dump` | nothing until Accept | 300 ms |
| 6 | rollout requirement | `dump` | nothing until Accept | 300 ms |
| 7 | tutorial + hosting | `dump` | nothing until Accept | 300 ms |

## Built, and still open

Built on 2026-12-04, each with a test:

1. **`keys` lane + the idea guard.** `lib/key-help.ts`, one row in `CHAT_LANES` before
   `brain2-idea`, `isBrain2IdeaLine` refuses a question. Turn 3.
2. **Prefix, read first.** `lib/ingest/bim-chat-prefix.ts`; `routeToBim` answers an empty prefix
   and keeps a prefixed line away from `tryCorrect` and the router's `correct` ask. Turns 4, 5, 6.
3. **`habits` lane.** `lib/ingest/bim-chat-habits.ts`, after `nutrients`, code only, with the
   `Habits` page key. Turn 2.
4. **Briefs in a dump.** `looksLikeBrief` / `briefTitle`, a quoted block left out, a list prefix
   taken off the first sentence, and a `briefs` count in the reply. Turns 1, 5, 7.
5. **Deferral no longer fires on “or whatever you set it as”.**

Still open, in the order that pays:

0. **Turn 1 is a command recall** (found 2026-12-05): “ios app” and “phone” in a long plan match
   the reinstall command's words. `readCommandAsk` (`lib/commands-bimby/read.ts`) must need a
   question about a command, not a plan that names a device. Then drop `.fails` in the golden test.
1. **The deadline card** (turn 1): a single goal with a clock and a “done when”, as a required
   To Do today.
2. **A brief that amends instead of twinning** (turn 6): the prefix line files, but it does not
   amend the goal it repeats.
3. **“First” reorders the card** (turn 7).
4. **The 5-way split** (turn 5) needs a model, not more rules. Until then the card holds two
   briefs and one log line, and that is honest.
5. **The demo-profile pass**: run all seven turns on `testpilot` with the starter data, and keep a
   screenshot per turn beside this file.

Re-run `npm run bim:scorecard` after each. Turns 2 and 3 can be lifted straight into
`lib/bim-scorecard/fixture.ts`.
