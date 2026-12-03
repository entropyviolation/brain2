# Agent lab: what to test next

_Last mapped: 2026-12-01_

A research note. Nothing here is built. It answers one question: given the real BIM and BIMBY chat history, the
plans, and how the app connects, what tests, labelled sets, tools and pieces should Agent lab add, and in what order?

Read with: `docs/BIM_CHAT_USAGE.md` (the Nov 21 usage map, 713 real lines), `docs/BIM_CHAT_IMPROVEMENT_PLAN.md`,
`docs/AGENT_LAB_PLAN.md` §6, `docs/BIMBY_IDEAS.md`, `lib/bim-scorecard/README.md`, `lib/test-runs/types.ts`.

**This repo is public.** Every example below is a real line with names, places, amounts and private details taken
out. A friend or partner is written as Marilyn Monroe. Lines about drugs, sex or health are left out or paraphrased
to their shape. The real lines stay in the gitignored files under `data/`.

## 0. The short answer

Yes, expand. The scorecard is good, but it grades 26 coarse "kinds" while BIM chat has 45 lanes. Most new lanes
(kitchen, list-add, room, before, timer, rename, screen-time, list-about) have unit tests on their parsers and no
labelled real line. No test checks a line split into parts, whether BIM should ask, what was actually written, a
chain across modules, or a line said after another. The newest week of real use (Nov 22 – Dec 1) shows new failure
kinds the Nov 21 map lacks: false "secrets are off" refusals, Ask timeouts resent eight times, lost turns, and a
follow-through question stuck on every unrelated line.

The top 10 to add first is §7.

## 1. What is tested today

### Counts

| Set | Where | Size | What it checks |
|---|---|---|---|
| Lists tool cases | `lib/agents/bench-cases.ts` (`LISTS_CASES`) | 15 lines, 11 tools | Which Lists BIMBY tool a line means. Tags: plain, no jargon, question, negation, names, two verbs |
| Swarm vote points | `lib/swarm-vote/points.ts` | 2 points: `lists-tool` (the 15 above), `bim-lane` (19 lines, 18 lanes) | Voters agree on one closed pick |
| BIM scorecard fixture (CI) | `lib/bim-scorecard/fixture.ts`, `real-lines.test.ts` | 40 paraphrased lines, a floor | Lane right, action right, no invented write, code only |
| Real labelled lines | `data/bim-log-export/real-lines.labelled.jsonl` (gitignored) | 514 lines, 26 kinds | Same three checks, live opt-in (`real-lines.live.test.ts`) |
| Dec 1 line sets | `data/bim-test-sets/2026-12-01-full-range.jsonl`, `…-long-inputs.jsonl` | 94 + 98 | Same three checks; long inputs back to September |
| Real-feed hand lines | `lib/bim-flow/real-feed.ts` | 108 | Line family, activity, lists, no invented block (14B) |
| Flow scenarios | `lib/bim-flow/scenarios.ts`, `.live.test.ts` | 104 results kept | Ask, `log-phone`, `log-routed`, `day` flows |
| Critic gold bench | `lib/critic-bimby/bench.ts` (`GOLD`) | planted faults + clean plans | The critic finds the fault where it is |
| Doc retrieval | `lib/doc-retrieval/fixture.ts` | one made-up manual, about a dozen questions | Exact vs paraphrase retrieval |
| Food BIMBY live | `lib/food-bimby/food-bimby.live.test.ts` | a few meals | The local model's read of a meal |

Test files: 1,166 `*.test.ts(x)`. Live tests: 6. `lib/ingest/` alone has 66 files and 553 cases, the BIM chat turn
itself 39 (`bim-chat.test.ts`), the switchboard 24, the lane table 8.

### Lab pages

| Page | What it can test |
|---|---|
| `/lab/agents` (`AgentBench.tsx`) | Variants on labelled lines: keyword baseline, one model, swarm. Only the Lists tool question today |
| `/lab/bim-tests` (`components/Lab/BimTests/`) | Every stored BIM scorecard: lane table, stages, neuron map, line timeline, run vs run |
| `/lab/bim-flow` | Edit and run a BIM flow; flow tests; kept runs |
| `/lab/swarm-vote` | One line through voters, reword keys, replay bench on a point |
| `/lab/tracking-helper`, `/lab/habit-helper`, `/lab/lists-helper` | Dry run of that BIMBY's chat, copy-report key |
| `/lab/plan-bimby`, `/lab/overcome`, `/lab/critic-bimby`, `/lab/link-bimby`, `/lab/inbox-bimby` | Dry run; Critic also runs the gold bench and qualifies a model |
| `/lab/finance-bimby` | The real Finance chat (writes) |
| `/lab/idea-swarm`, `/lab/skills-evolve`, `/lab/geniuses`, `/lab/node-detail` | Proposals only; geniuses council |

### Coverage map, lane by lane

Columns: **real** = labelled real lines whose kind maps to the lane (the scorecard's `ACCEPTS`); **unit** = cases in
the BIMBY's own folder, or the `lib/ingest/` file that owns it; **vote** = a `bim-lane` swarm case; **lab** = a lab
page. "—" means none. "cost" is the lane's `cost` in `lib/ingest/bim-lanes.ts`.

| Lane | cost | real | unit | vote | lab |
|---|---|---|---|---|---|
| hello | code | via chat (15) | lane table only | — | — |
| rename | code | — | `bim-chat.test.ts` | yes | — |
| handoff | code | 2 | `bimby-handoff.test.ts` | — | — |
| graph-tell | model | — | `lib/graph-bimby` 24 | — | `/lab/node-detail` |
| commands | code | via command (21) | `lib/commands-bimby` 14 | — | — |
| song | code | — | `apply-period-song.test.ts` | — | — |
| social-follow | code | — | `lib/social-bimby` 40 | — | — |
| web-home | code | — | lane table only | — | — |
| ask-back | code | — | lane table only | — | — |
| screen-time | code | — | lane table only | yes | — |
| follow-through | code | — | `lib/follow-through` 28 | — | — |
| timer | code | — | `lib/timer-bimby` 9 | yes | — |
| list-about | model | — | lane table only | — | — |
| list-show | code | via ask | `lib/list-show-bimby` 18 | yes | — |
| kitchen | code | via shopping (24) | `lib/kitchen-bimby` 41 | yes | — |
| list-add | code | via list (33) | `lib/list-add-bimby` 11 | — | — |
| flight-file | code | via paste (4) | `lib/flight-bimby` 14 | — | — |
| room | code | — | `lib/room-bimby` 20 | yes | — |
| before | code | — | `lib/before-bimby` 23 | yes | — |
| dump | code | via plan-day (22) | `lib/dump-bimby` 7 | — | — |
| owed | code | — | `bim-owed.test.ts` | yes | — |
| flight-ask | code | via ask | `lib/flight-bimby` | yes | — |
| food | model | via intake (29) | `lib/food-bimby` 18 + live | yes | — |
| day-log | model | — | `lib/day-log-bimby` 22 | yes | — |
| self | code | — | `bim-self.test.ts` | yes | — |
| remind | code | — | `bim-chat.test.ts` | yes | — |
| coach | model | — | `lib/coach-bimby` 21 | — | — |
| keep | model | — | `bim-keep.test.ts` | yes | — |
| mark | code | — | `bim-keep.test.ts` | — | — |
| money | model | 4 | `bim-keep.test.ts` | yes | `/lab/finance-bimby` |
| day | model | via plan-day | `lib/plan-bimby` 42 | — | `/lab/plan-bimby` |
| stream | model | via track | `lib/stream-bimby` 18 | — | — |
| person-tell | model | 3 (tell) | `person-tell.store.test.ts` | — | — |
| social | code | 1 | `lib/social-bimby` 40 | — | — |
| texts | model | 7 | `bim-texts.test.ts` | — | — |
| web | model | 1 | `web-ask.test.ts` | yes | — |
| fact | code | via tell | `bim-facts.test.ts` | — | — |
| tell | code | 3 | `bim-tell.test.ts` | — | — |
| wire | code | via build (10) | `lib/wire-bimby` 7 | — | — |
| habit-auto | model | 12 | lane table only | yes | `/lab/habit-helper` |
| report | code | — | `lib/report-bimby` 25 | — | — |
| resistance-outcome | model | — | lane table only | — | `/lab/overcome` |
| resistance | model | — | lane table only | yes | `/lab/overcome` |
| grammar | code | track, todo, intake, shopping, mood (168) | `bim-grammar.test.ts` 14 | — | — |
| ladder | model | everything else | `bim-switchboard.test.ts` 24 | — | `/lab/bim-flow` |

What the map says:

- **16 of 45 lanes ask a model.** Only `food` has a live test. Seven (`list-about`, `habit-auto`, `resistance`,
  `resistance-outcome`, `day-log` as a lane, `keep`, `money`) have no labelled real line that names them.
- **The real set is labelled by kind, not by lane.** 168 real lines land on "grammar kinds"; the scorecard cannot
  tell the kitchen lane from grammar's shopping shape, or `before` from `dump`.
- **Eight lanes are tested only by the lane table** (`bim-lanes.test.ts`, which checks order and guards, not what a
  lane does): `hello`, `web-home`, `ask-back`, `screen-time`, `list-about`, `habit-auto`, `resistance`,
  `resistance-outcome`.
- **BIMBY chats** (Tracking, Habits, Lists) have dry-run labs but no labelled set except the Lists tool question.
  Kitchen, Plan, Finance and Social have none.

## 2. The real history, mined

Sources: `data/bim-log-export/` (Nov 22 export: 713 distinct typed lines Sep 22 – Nov 21, already mapped in
`docs/BIM_CHAT_USAGE.md`), and the newer desktop transcript `2026-12-01-bim-chat-transcript.txt` (220 typed lines
Nov 22 – Dec 1). The other session ("BIM chat inputs and success optimization") pulled three more files:
`2026-12-01-long-chat-lines.json` (28 long lines, Nov 22 – Dec 1, full text) and the two line sets in
`data/bim-test-sets/`.

### Line shapes per kind (713 lines, Nov 21 map)

Links 233, activity now 64, asks to improve BIM 58, notes 43, commands 35, things for a list 33, to-dos 32, intake 29,
feelings 27, shopping 24, plans 22, photos 17, talk 17, thought process 16, asks about own data 12, habits in words 12,
build 11, texts 7, dreams 6, money 4, pastes 4, tell 3, hand-off 2, web 1, correction 1. Median line: 7 words.

### What BIM did with the newest 220 lines (Nov 22 – Dec 1)

| Reply | n | Share |
|---|---|---|
| Plain log (`event-log`) | 53 | 24% |
| A chat reply or answer | 49 | 22% |
| A filing reply (`tell`, `todo-today`, `grocery`, `track`, `mood`) | 46 | 21% |
| Ask timed out ("model did not finish") | 15 | 7% |
| Brain-dump card | 9 | 4% |
| Inbox capture | 8 | 4% |
| False "secrets are off" refusal | 7 | 3% |
| A follow-through question tacked on | 7 | 3% |
| Lost turn ("BIM was closed before this line's turn ran") | 4 | 2% |
| Habits board, status, today, info | 9 | 4% |

Many of the plain logs in this window became lanes on Dec 1 (kitchen, rename, list-add, before, timer,
screen-time). Nothing yet proves they stay fixed on the real lines that caused them.

The first code-only card on the 94-line Dec 1 set (`data/bim-scorecards/2026-12-01-16-09-05-code.json`) scores lane
right 39, action right 36, no invented write 89. Shopping is 1 of 12 and list 0 of 8, but 13 of those 20 "went to
answer". Those are kitchen and list-show filings that the scorer read only from the reply chip; `observedLane` learned
the kitchen chip after that run. The score was low because of how the scorer read the reply, not because BIM got it
wrong. That is the case for grading the store diff, not the chip (§5.3, write verification).

### Failure kinds, with real lines

| # | Kind | Seen | Real lines (cleaned) |
|---|---|---|---|
| F1 | **Misroute to a plain log** | 42% of non-link lines (Nov 21); 24% Nov 22 – Dec 1 | "starting to clean house rn" → logged. "add cinnamon to grocery list" → logged. "set a timer" → logged. "rename this conversation "grocery and cooking"" → logged. "what do i have to do before Marilyn gets home" → logged |
| F2 | **Part of a multi-part line lost** | about 5% of lines (`bim-split-route` memo, Nov 24) | "def danced, struggling to clean (both count for habits), made coffee, gonna take my meds" → logged whole, no habit marked. "to do: text Marilyn back, text Marilyn's sister back" → one To Do holding two. A latte line that also named a supplement → the latte on the Food book, the rest lost. "add sponge to shoppinglist also cinnamon also more spray bottles and disinfectant" → logged |
| F3 | **Question asked on an urgent or unrelated line** | 7 in 10 days | Four grocery adds in 15 minutes each got "What pulled you away from 'help Marilyn with paperwork ASAP'?". An ASAP to-do line got "What do you value most?" from the setup walk. "Remind me in 2 hours LAST CALL FOR SHOWER!" → a chat reply, no reminder |
| F4 | **Name collision** (list, person, book, mood) | about 15 | "who is Marilyn?" → "tell marilyn: 5 items, 2 done" (a list named after her). "what was Marilyn texting me about today" → "Which one: Marilyn Monroe or Marilyn?" (a twin node). Habits: "(hard days write)" → "No Book is called Hard Days Write". "grocery list: maple syrup" → "Which mood?" (Oct 31). "what did Marilyn last say to me over text?" → matched the self item |
| F5 | **A hello read as a command** | 6 | "hi" → the habits board (Nov 1, Nov 24 three times). "hey" → logged. "hi whats up" → logged (Nov 28). "inbox" → an Inbox capture called "inbox" |
| F6 | **False "secrets are off" refusal** | 7 | "what books do i own?", "how many minutes until 3:27?", "what was the corn chowder recipe?" → "I don't know… Secrets are off". The person flagged it: "keeps randomly thinking that stuff is secret when its not" |
| F7 | **Ask timeout, then resends** | 15 timeouts; one line sent 8 times | "how many minutes until Marilyn gets back?" sent 8 times in 40 minutes, each "timed out after 45s". "can you google how much water or broth to put in that?" sent 5 times, 3 "Mac hub did not answer" |
| F8 | **Lost turn** | 4 | "who do I need to text back?" twice, "Marilyn home now", a spend line → "BIM was closed before this line's turn ran" |
| F9 | **A follow-on line read alone** | 5+ | "carrots over whipped feta" then "with hot honey and cashews" → logged (now handled in kitchen runs only). "what are they about mostly?" after the book list → answered about Brain2. "i made it like a week ago" after a recipe question → logged |
| F10 | **Question read as a filing, or filing read as a question** | 8+ | "summarize my cooking ideas list" → kept as a cooking idea. "list all the complete recipes I have saved" → logged. With LLM on, "spent $80 on…" and "2nd energy drink" → Ask, 45 s, "I don't know" |
| F11 | **Paste explodes** | 4 | A recipe → 114 General items. A flight confirmation → a General list, filed by the Flight BIMBY three days later |
| F12 | **Done in words does not close the thing** | several | "TEXTED [friend] BACK! give it to me for done" → logged; the To Do "text back" stays open. "Finished cleaning" does not tick the cleaning habit |
| F13 | **An event said in passing is not filed** | several | "[friend's] holiday party december 12!!! must go" → a chat reply, no calendar event |
| F14 | **Wrong "Currently"** | 2 | "giving Marilyn brain 2 rn" → "Currently: Marilyn" |
| F15 | **LLM on scores below code only** | whole run | 32% vs 43% lane right (Nov 21). 42 of 72 bare links got a chat reply and were not saved |
| F16 | **BIMBY misreads its own thread** | 8 | Habits: "I did drink water yesterday" saved as why it was missed. Lists: a count answered from the list still in focus |
| F17 | **Too many questions** | 9 | A stream update → 10 things to confirm → "skip all". "starting dishes" → "needs clarification" |

## 3. Planned, with no test that would show it works

From `docs/BIMBY_IDEAS.md`, `docs/AGENT_LAB_PLAN.md`, `docs/LOG_DOCS_PLAN.md`, `docs/GENIUSES.md`,
`docs/BIM_CHAT_IMPROVEMENT_PLAN.md` and the **Planned** labels in the BIMBY READMEs (171 labels in all).

- **Resend as a verdict** (usage fix 6, `BIMBY_IDEAS.md` 8.1). No test feeds a resend and checks a verdict is kept.
- **Route corrections log** (8.1). No test that a correction becomes a replay case.
- **Confidence on every choice, early escalation, calibration** (§2, AGENT_LAB_PLAN EV-5). No reliability curve, no
  "right when sure" outside the Agent bench.
- **Paraphrase stability** (§3). No variant.
- **Score each stage** (§5). The scorecard keeps neurons, but no stage has its own expected verdict.
- **Reflection BIMBY on Ask** (10.1), **subquestions** (10.2), **search gate** (10.3). No Ask set with expected
  answers; the 17 Ask lines in the Dec 1 set have only a lane.
- **Forgetting curve** (9.1) and **refine one block** (9.2) each name their own test; neither exists.
- **Regression guard on save, drift on a schedule** (EV-4, EV-6). Nothing runs on a schedule.
- **Human verdicts as cases** (EV-7). Accept and reject are stored (`bimsuggest-verdicts-v1`, the Door) but never
  turned into cases. 17 of 17 suggestion verdicts are accepts: there is no negative case yet.
- **Day Log ↔ Tracking** (`LOG_DOCS_PLAN.md` §1–3): an amendment proposes row changes, dirty days rebuild in a
  minute, hand edits flow back. No round-trip test.
- **Week Log amendments flow down** (`lib/week-log-bimby/`). No test.
- **Kitchen**: a cooking idea's ingredients offered for the grocery list; a recipe's missing ingredients on To Do.
- **List add**: "closest to" for synonyms; a key to make a list when none matches.
- **List show**: a key per title when two fit equally.
- **Graph**: "same person?" ask for near-twins. F4 shows it is needed now.
- **Social**: birthday nudges, friends not seen, many people in one line (usage failure 1; the scorecard has one
  paraphrased copy, 0 of 6 checks).
- **Stream**: one undo for a whole card. **Plan**: waking time from sleep; a model pass for changes.
- **Habit helper**: split per habit (F2 for habits). **Flight**: fill a blank later; layover legs.
- **Finance**: a warning past a budget envelope. **Commands**: run a saved command on the hub after a confirm.
- **Geniuses** GN-4 relationship from sequences, GN-6 listening, GN-7 new geniuses: their slices list tests that do
  not exist yet.
- **Scorecard's own Planned**: replay a day in order; a CI floor per lane; the iPhone transcript.

## 4. Where a write lands, and what is not checked end to end

| Lane or BIMBY | Lands in |
|---|---|
| kitchen, list-add, room, before, grammar (shopping) | Lists (grocery, store, cooking, named lists, Tidy rooms), To Do |
| grammar (track), stream, Tracking BIMBY, timer | Tracking blocks, pens |
| food, Food BIMBY | Tracking food plates, the Food book, Kitchen stock |
| habit-auto, Habits BIMBY, wire | Habits cells, rules |
| day, Plan BIMBY, dump, before | To Do, Plan events |
| day-log, report | Day Logs, Week Logs; reports |
| graph-tell, person-tell, social, fact, tell | People / GRAPH nodes, facts, events |
| remind, timer (countdown) | Reminders, Telegram text |
| money, Finance BIMBY | Finance ledger, receipts |
| flight-file | Flight items, calendar |
| ladder fallback, capture | Inbox, plain event log |

The bridges that make these one system are sync modules with their own unit tests (`lib/kitchen-sync.test.ts` 10,
`lib/habit-tracking-sync.test.ts`, `lib/people-sync.test.ts`, `lib/scheduled-lists-sync.test.ts`, and others). The
lane tests stop at the first store. Flows that no test checks from a typed line to the last store:

1. **Kitchen loop.** "add to grocery list: miso" → Lists grocery → tick → `kitchen-sync` puts it in Kitchen stock →
   a Food plate draws it to zero → back on the grocery list. Also: a plate from a recipe ticks the cooking idea.
2. **Habit by words.** "played guitar today and yesterday" → `habit-auto` → Habits BIMBY proposal → accept → two
   cells, and the tagged Tracking time agrees (`habit-tracking-sync`).
3. **Done closes the To Do.** "texted Marilyn back" → the open "text Marilyn back" To Do is ticked (F12). No lane does
   this yet; a test would show when one does.
4. **Before → reminder.** "what I need to do before Marilyn gets back: …, shower (45 minutes)" → To Do with due times
   → "how many minutes until Marilyn gets back?" answers from them → a reminder fires.
5. **Day Log ↔ Tracking.** A timer stop or a Tracking block → today's Day Log line; an amendment in the Day Log → a
   Tracking BIMBY card → accepted row says `logSource: "day-log"`.
6. **Social trip line.** One line naming many people → a card per person, an event with its place, the flight dates.
7. **Telegram path.** The same line through Telegram (`telegram-feed`, executor, no model) and through BIM chat
   lands in the same place. 587 of 713 real lines came by Telegram; no test compares the two doors.
8. **Undo.** Every filing reply says "send undo". No test sends a line, then undo, and checks every store is back.
9. **Lost turn.** A line queued while BIM closes is run on reopen, not dropped (F8; `lib/ingest/chat-queue.ts`).

## 5. Proposals, ranked by value per effort

### 5.1 New labelled sets

Each row: a real line (cleaned), the expected lane, and the expected action. Store as JSONL beside the other line
sets (`data/bim-test-sets/`, gitignored), with a paraphrased copy in the CI fixture. Add a field `expectedChatLane`
(one of the 45 lanes) beside the coarse `expectedLane`, so the scorecard can grade lanes.

**S1. Recent misses, replayed (regression).** Every line from Nov 22 – Dec 1 whose reply was a plain log, a timeout,
a refusal or a lost turn, with the lane that now owns it.

| Line | Lane | Action |
|---|---|---|
| add cinnamon to grocery list | kitchen | grocery: cinnamon |
| add sponge to shoppinglist also cinnamon also more spray bottles and disinfectant | kitchen | 4 grocery items, no duplicate cinnamon |
| set a timer | timer | asks how long, or starts a stopwatch |
| rename this conversation "grocery and cooking" | rename | chat title set |
| what do i have to do before Marilyn gets home | before | lists the before-things with time left |
| i was doing it on photoshop so use screentime to see exactly when i stopped | screen-time | last sitting's end time |
| what books do i own? | list-show | Books I Own card |
| summarize my cooking ideas list | list-about | a summary, nothing filed |
| list all the complete recipes I have saved | kitchen | Food book recipes named |
| what is the cmd for running stem sampler | commands | the saved command, or "none saved" |

**S2. Multi-part lines (split).** Expected: a list of parts, each with its lane.

| Line | Parts |
|---|---|
| def danced, struggling to clean (both count for habits), made coffee | habit dance; habit clean; intake coffee |
| to do: text Marilyn back, text Marilyn's sister back | 2 To Dos |
| finished the dishes, now hitting the pen, going to clean more | track dishes done; intake pen; track cleaning now |
| took a pill before the walk, home from walk now | intake pill; track walk ended |
| plan holiday card with Marilyn (another good card expense) | To Do; money note |
| need to go to both dentist and ortho at some point | 2 To Dos (or one with 2 steps) |
| also need to do asap this week - make christmas list and book tickets home | 2 To Dos, this week |
| stuff to do with Marilyn: repair clothes with shoe goo, decorate candles | 2 items on a "with Marilyn" list, not Inbox |

**S3. Ask or not.** Expected: `ask: no` or `ask: yes, about X`. The rule from the logs: never ask on a line with a
clear verb, a list name or ASAP; never add an unrelated question to a filing.

| Line | Ask? |
|---|---|
| add to grocery list: sweet potato | no (and no follow-through question) |
| help Marilyn with paperwork ASAP, add to to do today | no |
| starting dishes | no |
| working on brain2 | no (Computer Work is the only fit) |
| at the show, hungry | no |
| who is Marilyn? | only if two people truly match |
| a stream update of 23 filings | at most 3 questions |
| feeling that for cooking, ghee is a must | no mood question |

**S4. Answers, not lanes (Ask set).** 17 Ask lines in the Dec 1 set have a lane but no answer. Give each an
expected fact and the row it comes from, so Ask, Reflection (10.1) and the search gate (10.3) can be scored.

| Line | Expected |
|---|---|
| how many minutes until Marilyn gets back? | minutes from the kept "home at 2 PM" fact |
| what time is my flight tomorrow? | the filed flight |
| what was the recipe to the soup i recently ate? | the logged soup line |
| how many days ago did Marilyn leave for tour? | days from the kept date |
| what is on my to do list for today? | today's To Do titles |
| what books do i own? | the list, never a secrets refusal |
| how many minutes until 3:27? | arithmetic, no vault, no refusal |
| who do I need to text back? | the waiting-on list |

**S5. Names that collide.** Expected: the right kind of thing, or a key per candidate.

| Line | Expected |
|---|---|
| who is Marilyn? | the person, not the "tell marilyn" list |
| what was Marilyn texting me about today | one person, or a "same person?" key |
| grocery list: maple syrup | grocery, never mood |
| did required reading today and yesterday (hard days write) | habit, the note kept as a note |
| giving Marilyn brain2 rn | not "Currently: Marilyn" |
| stop feeling sorry for yourself | a note, never the stop command |

**S6. Hellos and bare commands.** "hi", "hey", "hi whats up", "hi bim, what's my name?", "inbox", "status", "skip"
with nothing open, "undo" after a mood. Expected: hello reply; hello + answer; the Inbox view; status; no-op;
undo of that mood.

**S7. Follow-on lines (context).** Pairs, scored on the second line with the first one sent before.

| First | Second | Expected for the second |
|---|---|---|
| carrots over whipped feta | with hot honey and cashews | added to that cooking idea |
| what books do i own? | what are they about mostly? | list-about on Books |
| what was the corn chowder recipe? | i made it a week ago | narrows the search |
| need to book flights but im stuck | (resend) | resistance reply |
| how long until Marilyn gets home? (BIM: I don't know) | Marilyn will get home at 2pm | kept as the answer |

**S8. BIMBY thread sets.** Habits: "I did drink water yesterday" after "what got in the way?" is a done. Lists: "how
many Book items lack an author?" with a focus open counts all Books. Tracking: "bed at 9, woke at 1:30" proposes a
sleep block. Kitchen: "if I went to the store now, what should I get?" shows grocery + store lists.

### 5.2 New swarm vote points

`lib/swarm-vote/points.ts` takes a closed list and cases. Each is one more `VotePoint`:

1. **`chat-lane-full`**: all 45 lanes, cases from S1 plus one real line per lane. Grows `bim-lane` from 18 lanes.
2. **`split-or-whole`**: "one thing" / "several things". Cases from S2 and single lines.
3. **`ask-or-file`**: "file now" / "ask first" / "reply only". Cases from S3.
4. **`which-list`**: closed list of the person's list ids (grocery, store, cooking, Books, Wants, Brain2, Tidy
   rooms). Cases from "things for a list" and "wants" (57 real lines).
5. **`question-or-statement`**: F10. "spent $80 on…" is a statement; "summarize my list" is a question.
6. **`same-person`**: two node names → same / different. Cases from F4.
7. **`done-or-reason`**: for Habits' "what got in the way?" answers.

### 5.3 New test kinds

| Kind | What it checks | Code only? |
|---|---|---|
| **Write verification** | After a line, read every store and compare to an expected diff (`{ lists: +1 grocery "miso" }`). Not the reply text. Catches F2, F12, F14 and silent invented writes | code |
| **Multi-part split** | S2: parts found, each part's write present | code; model for the leftovers |
| **Ask or not** | S3: a question on the reply is a fail unless expected; counts questions per turn | code |
| **Regression replay** | S1, plus every line the person resent (a resend within 30 min marks the first reply wrong). Auto-grown from the transcript | code, then LLM |
| **Context pair** | S7: send the first line, score the second | code |
| **End-to-end flows** | §4's nine chains, each a vitest with the real stores and syncs started | code |
| **Day Log ↔ Tracking round trip** | a block → log line; an amendment → card → row with `logSource: "day-log"` → log rebuilt | code; model for prose |
| **Door verdicts as cases** | every rejected card and every "skip all" becomes a case with "this was wrong" | code |
| **Mode parity** | the same line set code-only and LLM-on; a lane where LLM-on is worse is red (F15) | needs model |
| **Door parity** | the same line through Telegram and BIM chat lands in the same store | code |
| **Refusal guard** | a non-secret question never returns the secrets refusal (F6) | code |
| **Latency budget** | each lane has a p95; a timeout is a named miss, not a pass (F7) | needs model |
| **Undo completeness** | line → undo → every store equal to before | code |

### 5.4 New lab tools and views

1. **Resend finder** in `/lab/bim-tests`: the transcript's resends and "skip all"s, one click to make a case. EV-7
   in practice.
2. **Lane coverage board**: the §1 map, live. Per lane: real lines, unit cases, vote cases, last pass rate. Red when
   a lane has no real line.
3. **Write diff view** on a line's timeline: the store changes, beside the neurons.
4. **Day replay**: a day's lines in order with context, as the scorecard README plans.
5. **Agent bench gets more questions**: S3, S5 and the swarm points as closed lists, so `/lab/agents` is no longer
   Lists only.
6. **Calibration strip**: per model, "said sure" against "was right", from the scorecard's router neurons.

### 5.5 Code only, or a local model

- **Code only, CI-safe:** S1, S2 (as split checks), S3, S5, S6, S7, write verification, end-to-end flows, door
  parity, refusal guard, undo. These run on every change with the paraphrased fixture, and on the real sets with
  `npm run bim:scorecard`.
- **Needs the local model:** mode parity, latency budget, S4 answers, the swarm points, Reflection and the search
  gate, Stream and Social reads, Food reads. Run on the Mac, opt-in, stored like today's `--llm` cards.

### 5.6 How each feeds the stored test-runs view

`lib/test-runs/types.ts` has one shape: a `TestRun` of `TestCase`s, each with `TestNeuron`s, sources
`bim-scorecard`, `agent-bench`, `swarm-vote`, `swarm-bench`, `critic-gold`, `flow-bench`, `idea-swarm`, `vitest`,
`live-test`, `model-eval`.

- S1–S8 run through the scorecard, so they are `bim-scorecard` runs; the set's file name rides on `file`.
- Swarm points are `swarm-bench` runs, no change.
- Write verification adds one neuron per store diff (`kind: "check"`, `actor: "store · lists"`), so the Tests page
  shows the write beside the lane.
- End-to-end flows, round trips, undo and door parity are `vitest` runs, one case per chain, one neuron per hop
  (line → lane → store → sync → store).
- Mode parity and latency are two `bim-scorecard` runs compared with the existing run-vs-run view.
- Door verdicts and resends are a new source, **`verdict-replay`**: a case per corrected line, `expected` from what
  the person did next.

## 6. New pipelines, tools, patches, architectures and roles

Asked for on 2026-12-01: what the logs and docs say should be built, beyond tests.

### Patches (small, each fixes a named failure)

1. **Refusal patch (F6).** Say "secrets are off" only when a secret row matched. Otherwise answer or say "I don't
   know". **Built 2026-12-01** (`secretsMayAnswer` in `lib/secrets.ts`, tests in `lib/secrets.test.ts`).
2. **Follow-through question gate (F3).** Ask "what pulled you away?" only on a line with no filing, never on a
   filing reply, and not twice within 30 minutes. **Built 2026-12-01** (`mayAskGap` in `lib/follow-through/ask.ts`).
3. **Setup walk gate.** The first-run walk never starts on a line that holds a task, and never on gibberish.
4. **Name priority (F4).** "who is X?" reads People before lists; a list named "tell X" is not a person.
5. **Currently guard (F14).** "Currently: X" only for an activity or a place, never a person.
6. **Lost-turn rerun (F8).** A queued line runs on reopen; the reply says it ran late.
7. **Ask budget (F7).** Return what code found at 10 s, not a timeout at 45 s; a resend within 5 minutes gets the
   code answer at once.

### Pipelines

1. **Split BIMBY.** One job: cut a line into parts on "also", ",", "and then", "^" and verb changes, then route each
   part. Code first, the 3B only for leftovers. The `bim-split-route` memo measured 5% of lines; F2 shows those are
   the lines that matter most (habits and intake lost).
2. **Done BIMBY.** "texted X back", "finished cleaning", "booked the tickets" → find the open To Do, habit or step
   and propose ticking it (F12).
3. **Event BIMBY.** "[event] december 12, must go" → a calendar event card (F13). Planned in Social as "social events
   as calendar events".
4. **Talk BIMBY** (usage fix 14). Feelings and venting get one or two warm lines and the mood row offered.
5. **Brain2 Ideas BIMBY** (usage fix 15). 58 real lines asked to improve BIM; 22 were lost in the log.
6. **Verdict BIMBY.** Reads resends, "skip all", rejects and undos each night; writes cases to `verdict-replay`.
   Never edits a lane. It is the learning loop the logs already carry.

### Tools

1. **Store diff** (`readStores` before/after a turn) for write verification and for undo checks.
2. **Self-knowledge read** for Ask: `docs/BIM_COMMANDS.md`, the commands list, the lane table (usage fix 21; F10
   "what is the cmd for…").
3. **Clock math** as a code tool: "how many minutes until 3:27?" never reaches a model.
4. **Thread read**: the last 3 lines and the last list shown, given to any lane that asks (S7, F9). `BIMBY_IDEAS.md`
   8.4's working memory.

### Architecture

1. **Confidence on every pick**, kept on the Trace (`BIMBY_IDEAS.md` §2): code sure, voter share, or model
   self-report marked as untrusted. The scorecard then reports "right when sure" per lane.
2. **One question budget per turn**, owned by the switchboard, not each lane. A lane asks for it; the switchboard
   grants at most one, and none on a filing (F3, F17).
3. **Model proposes, code places** (7.4) for `which-list` and `same-person`: the model picks from closed ids only.
4. **Two numbers per lane in CI**: a floor on lane right, and a cap on questions asked. A drop in either fails.

### Roles

1. **Verdict keeper** (the Verdict BIMBY above): turns the person's behavior into cases.
2. **Lane owner** per lane on the coverage board: the BIMBY Blueprint whose `checks` field names its labelled set,
   its floor and its low-confidence path. A new lane cannot ship without a set (`BIMBY_IDEAS.md` §2's rule, made a
   test in `blueprint.test.ts`).
3. **Critic on writes, not plans.** The Critic BIMBY reads the store diff and the line, and flags a write the line did
   not ask for.

## 7. Add first (top 10)

| # | Add | Why | Effort | Runs |
|---|---|---|---|---|
| 1 | **S1 regression replay** of the Nov 22 – Dec 1 misses, with `expectedChatLane` | Proves the Dec 1 lanes fixed real lines and stay fixed | small | code |
| 2 | **Write verification** (store diff per line) in the scorecard | Grades what was written, not the reply; catches F2, F12, F14 | medium | code |
| 3 | **Refusal guard + refusal patch** (F6) | 7 false refusals in a week; the person flagged it | small | code |
| 4 | **S3 ask-or-not set** + question cap per turn | F3 and F17: questions on urgent and unrelated lines | small | code |
| 5 | **S2 multi-part set** + split check | The lost-part failure, measured but untested | small | code |
| 6 | **Resend finder → `verdict-replay` source** | The person's resends are free labels; EV-7 | medium | code |
| 7 | **S4 Ask answers** with a latency budget | 15 timeouts, one line sent 8 times | medium | model |
| 8 | **Kitchen loop end to end** (grocery → tick → stock → plate → grocery) | The newest, most used module; only piecewise tests | medium | code |
| 9 | **S5 name collisions** + `same-person` vote point | F4: lists, twins, books and moods read as each other | small | code + vote |
| 10 | **Lane coverage board** in `/lab/bim-tests` | Shows which of 45 lanes have no real line; keeps this map true | medium | code |

Then: S7 context pairs, mode parity, Day Log ↔ Tracking round trip, undo completeness, door parity, the Split and
Done BIMBIES.
