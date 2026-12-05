# `lib/habit-helper/` — the Habits BIMBY's flow

_Last mapped: 2026-11-30_

Named a BIMBY (BIM + baby: a small, single-job sub-agent; see `CLAUDE.md`). Code names say BIMBY (`useHabitsBimby`, `HabitsBimbyFlow`, `habitsBimbyBlueprint`). The paths the brief fixed keep `habit-helper`: `lib/habit-helper/`, `/lab/habit-helper`, the Blueprint id and surface, and the `habithelper-*` storage keys.

A BIMBY for daily habits, built the way the Tracking Helper was. It reads what was done or missed from
plain words, asks why habits get missed, nudges about open ones, and suggests shorthand names. It is also the
expert on the person's own habit record: it can rank what is completed most and least, audit the person's BIM
chat lines for completions that were never logged, propose BIM keyword connections the habits do not listen for
yet, and mark many habits in one message. Every change is a proposal; nothing is written until the person accepts
it. The one exception is a bulk delete ("delete all existing habits"), which asks "are you sure?" and waits for a
typed yes. Reasoning and examples:
[`docs/HABIT_HELPER.md`](../../docs/HABIT_HELPER.md). The chat is
[`components/Home/Habits/helper/`](../../components/Home/Habits/helper/README.md). The bench is
[`components/Lab/HabitHelper/`](../../components/Lab/HabitHelper/README.md); its Blueprint is
`lib/agents/adapters/habit-helper.ts`.

## The flow

`ROUTE (code) → TAG (code) → MATCH (one model call) → COMPUTE (code) → PROPOSE (code)`

1. **ROUTE** (`run.ts` `routeOf`). `shorthand`, `reasons`, `nudge`, `insight`, `connections` and `bulk` by
   editable regexes and code readers (`flow.route`, `insight.ts`, `connections.ts`, `bulk.ts`); `question` when it
   is a question; `answer` when a why-question is open (unless the message reads as a log: two habits named, or an
   amount); else `log`. A question is never an `answer`: `looksLikeQuestion` (`insight.ts`) keeps "which habits do
   I miss most?" out of the reason slot. A **word rule** (`rule.ts`, route `rule`) is checked first; see below.
   Only `log` reaches a model. Quotes around a message are stripped before routing. An `answer` that says the habit
   was done ("i did do that", `claimsDone`, no negation or "because") is not stored as a miss reason: it proposes
   the habit done on the day asked about, and the chat moves to the next question.
2. **TAG** (`tags.ts`). Clauses (comma, "and", "then", dash), each led by `[C1]`. Amounts `10 pages[N1]`
   (hours become minutes; word numbers only with a unit; clocks skipped), days `yesterday[D1]` (resolved by
   the Tracking Helper's `resolveDay`, carried forward), negations `didn't[X1]`, reasons `because …[B1]`. A
   "because" part stays on its clause, and its words are kept exactly.
3. **MATCH** (`match.ts`). One schema-bound call. Every field is an enum of ids that exist: clause, habit,
   maybe (a second habit = ask), kind, amount, day, reason. With no model, `matchByRules` scores each clause
   against the habits' words (`lexicon.ts`).
4. **COMPUTE** (`compute.ts`). Units convert to the habit's own; an amount in a unit the habit does not count,
   or no amount, sets the goal and says so (the day's goal: `goalOn`, below); "another" adds; a day still ahead, a miss on a done cell, or a
   value already there is skipped with a note. A clause whose words score two habits the same is asked,
   whatever the model picked.
   The words beat the model (`trustWords`): when one habit's words clearly win a clause and the model picked a
   habit that scores lower, the words' habit is used and no ask is raised ("(skincare)" is Skincare, not the
   hemisync module). An ask lists word hits first, and the chat always adds **Other…**, a search over every
   daily habit; the pick runs through `computeItem`, so the habit's own kind decides what more is needed.
5. **PROPOSE**. A `Proposal` carries habit, day, old → new, the write, and the words it came from. A yes/no
   habit reads "undone" → "done". A goal habit with no usable amount carries `needs` ("How much (min)?") and is
   set to the goal until the person types one. Every part of a row can be changed before Accept through
   `reviseProposal` (habit, day, done/undone, amount, note, reason, start and end time); it re-reads the cell,
   so "old" stays true.

**Evidence from the BIM log** (`evidence.ts`, `logs.ts`). A minutes habit said done with no amount ("i did exercise
yesterday") does not get the goal if the person's own BIM lines for that day say when a session ended or began.
"home from my walk" sent at 6 pm means it ended at 6 pm (a cue like "home from", "finished", "heading out", plus an
activity word or the habit's own words; a clock in the line wins over the send time). The BIMBY keeps a
`PendingSpan` and asks for the other end. The reply is read in code (`readSpanAnswer`, route `span`): "started at
5 pm" is definite; "around 5" or "about an hour" is a guess, credited just the same. The proposal carries the
minutes and a `span`. On Accept, `applyProposals` writes the cell and paints the block on the habit's own Activity
pen (stamp `kw:helper:…`, so the keyword sync does not recount it), marked estimated for a guess. No cue, or no log:
the old goal default. Logs come from `bimchat-transcript` and the ingest log, read only.

**A list in one message, and words from BIM chat.** _Last mapped: 2026-11-09_ "i did skincare, stretched, drank water, unfollowed 1 person" is four clauses and four proposals. Three things keep a part from being lost. A word written closed or open meets the other spelling (`lexicon.ts`: "skincare" hits "Skin care", "skin care" hits "Skincare"). A clause the model left out, whose words name a habit, gets the rules' item (`fillFromRules` in `match.ts`). A part that named no habit is said in the reply ("No daily habit matched “…”"), when the rest matched. BIM chat hands a message over with "tell habits bimby …" (`lib/ingest/bimby-handoff.ts`): `send(text, { fromBim: true })` runs it as a message of its own, never as the answer to an open why-question or span question, and marks the line `fromBim`. `awaitingFromBim` counts what still waits; the Inbox shows it (`components/inbox/helper-waiting.tsx`) and `open.ts` (`openHabitsBimby`) opens the chat from there.

Outside the message flow, all code (`history.ts`): `whyQueue` (a cell marked missed with no reason, then a
habit missed `threshold` of the last `window` days; one per habit; `maxQuestions` a day), `nudges` (one line
per open habit: usual time, amount so far, streak, rate, last done; most specific first), `reasonsOf`
(reasons with days, common words, themes). `shorthand.ts` names habits in code: no model.

_2026-11-11:_ `accept(lineId, ids, "ok")` is the **Neutral** accept (Habits chat and the BIM chat card): the same write, and the line keeps `grades[id] = "ok"` so the row is never a good example (`lib/accept-grade.ts`).

## Files

| File | Role |
|------|------|
| `types.ts` | `Tag`, `Clause`, `HabitBrief`, `MatchItem`/`Matching` (the model's shape), `Proposal`, `Ask`, `TraceStage` |
| `words.ts` | Stems (with an irregular-past table), stop words, units, `displayName` (contract rule) |
| `tags.ts` | `tagText`: clauses, tags, marked text. A sentence ending in a list of days ("played guitar and exercised today and yesterday") sets `Clause.days` on the clause the list starts on and the day-less clauses before it; `computeAll` makes one proposal per day |
| `lexicon.ts` | `scoreClause` (closed and open spellings meet), `tiedAtTop`. `KINDS`: a general word in a habit's name is met by its kinds ("Practice an instrument" by "played guitar", "Exercise" by "gym", "yoga"; not "run" or "lift", which say other things too) |
| `match.ts` | `matchSchema`, `systemText`, `habitLines`, `match` (ladder via `escalate`), `matchByRules`, `fillFromRules`, `headOf` |
| `compute.ts` | `computeAll`, `computeItem`, `convert`, `editProposal`, `reviseProposal`, `trustWords` (private) |
| `evidence.ts` | `findEvidence`, `readSpanAnswer`, `spanQuestion`, `PendingSpan` |
| `auto.ts`, `auto.test.ts` | `readHabitLog`, `readsAsHabitLog`: does a plain BIM chat line read as a habit log (see "Automatic hand-off from BIM chat") |
| `logs.ts` | `bimLogs`: the person's BIM lines with times |
| `evidence.ts` | `findEvidence`, `readSpanAnswer`, `spanQuestion`, `PendingSpan` |
| `logs.ts` | `bimLogs`: the person's BIM lines with times |
| `history.ts` | `missDays`, `whyQueue`, `nudges`, `usualMinute`, `reasonsOf`, `pausedOn` |
| `insight.ts` | `readInsight`, `windowOf`, `looksLikeQuestion`, `completionStats`, `statsReply`, `auditLogs`, `auditReply`: questions about the record and the BIM log, in code |
| `connections.ts` | `readConnections`, `proposeKeywordConnections`, `connectionsReply`: repeated whole BIM lines a habit does not listen for yet |
| `bulk.ts` | `readBulk`, `bulkProposals`, `bulkReply`: mark many habits done, missed or undone in one message |
| `shorthand.ts` | `candidates`, `suggestShorthands` |
| `flow.ts` | `HabitsBimbyFlow`, `starterFlow`, `loadFlow`/`saveFlow` (`habithelper-flow-v1`), `HABITS_BIMBY_REV` |
| `run.ts` | `runHabitsBimby`, `routeOf`, `looksLikeLog`, `livePurge` |
| `accept.ts` | `briefOf`, `buildContext` (daily habits, 60 days, Tracking tag names), `applyProposals` (the writer for rows), `purgeData`, `applyPurge` (the bulk delete, after a yes) |
| `store.ts` | `useHabitsBimby`: chat lines, proposals, decisions, asks, the open why-question, the open bulk delete `pendingPurge` (`habithelper-chat-v1`); `awaitingFromBim` |
| `open.ts` | `openHabitsBimby`, `useHabitsBimbyOpenRequest`: go to Home → Habits and open the chat |
| `tests.ts` | `FIXTURE` habits, `SHIPPED_TESTS`, `replay`, `byRules`; user cases in `habithelper-tests-v1` |
| `subject.ts`, `subject.test.ts` | The reading lens: `readSubjects` (titles, pages, notes, liking; blanked before TAG), `attachBooks`, `bookLine`, `SubjectMemory` (`habithelper-subjects-v1`: `learnAlias`, `learnNotTitle`) |
| `rule.ts` | `looksLikeWordRule`, `parseWordRule`, `pickHabitForRule`, `ruleText`: the words-in-a-document rule |
| `purge.ts`, `purge.test.ts` | `readPurge`, `pickPurge`, `purgeQuestion`, `isPurgeYes`, `isPurgeNo`, `PendingPurge`, `PURGE_TTL_MS`: "delete all … habits", asked "are you sure?" first |
| `insight.test.ts` | Stats, the BIM log audit, the question guard, and bulk marking |
| `connections.test.ts` | Keyword connections: what is proposed, what is left alone, the ask, and the phrase edit |
| `habit-helper.test.ts` | Every shipped case by replay and by rules, plus tags, compute, routes, history, shorthand |

## Goals, notes, and the reading lens

_Last mapped: 2026-11-30_

**The day's goal** (`compute.ts` `goalOn`). A climbing habit ("Read at least 5 pages per day (+1/week)", type `INCREMENTAL`) has no `goal` field; its target lives in `incrementalData`, or is read from its name (`lib/incremental-habits.ts` `inferIncrementalFromName`, `incrementalGoalOn`). Before this date the BIMBY read only `goal`, so such a habit was "set to the goal" of 1. Now `briefOf` stores `HabitBrief.goals` per day for the 60 days looked back, and `goalOn` takes that, then `goal`, then the first number in the name, then 1.

**Goal words** (`tags.ts` `GOAL_WORDS`, editable as `flow.amount.goal`). "did at least required reading", "hit my goal", "the minimum": an amount tag with `goal: true`. COMPUTE sets the day's goal and asks no "How much?". `auto.ts` does not count these words as words a habit must cover, so the line still hands over from BIM chat.

**The note on the cell.** `store.accept` builds the note with `acceptNote`: "Accepted from BIM chat, in your own words: “…” on 11/30/2026" (the whole message the row came from, the day it was said; "Neutrally accepted" for Neutral; "the Habits chat" when typed there). `applyProposals` passes it with `source: "llm-suggestion"` to `updateCompletion`, which keeps it in the cell's `changes`.

**The reading lens** (`subject.ts`). Runs before TAG on the `log` route and in `auto.ts`. It is a `SubjectLens` row in `flow.subjects` (regexes for the topic, the habit it logs for, title cues, page cues, note, liked / disliked), so a new kind of subject is a new row. When the line is about reading ("read", "reading", "book"), a title in brackets or quotes is a book, and so is a known Book or a Capitalized Title after "of" / "from". A bracket that names a known Book counts with no topic word. Titles and page cues ("left off at page 52", "pages 30-52", "notes: …") are blanked with spaces, so offsets hold and "(hard days write)" never matches the Write habit. That blank is also what lets "today and yesterday (…)" end in a day list again, so both days get a row.

A title is matched to a Book in this order: a learned alias, the same title (case and apostrophes ignored), `findBookMatch` at 0.8. None: Accept makes the Book (`resolveSubjectItem`). After COMPUTE, `attachBooks` sets `Proposal.book` on each reading row (a goal habit counting pages whose name says read / book / pages): the pages it adds to that day, `timeUnknown: true`. A row with no amount takes a page range as its amount. The page started on goes on the earliest day, the page left off on, a note and liked or not on the latest.

On Accept, `applyProposals` → `logOnBook` sends a `ModuleOutput` (module `habits-bimby`, origin `hand`, `at` noon of the day, `timeUnknown`, the cell's note, `habitIds: []` so no habit is counted twice) through `applyModuleOutput`. That writes the day's "read N pages of …" row linked to the Book and moves `pagesRead` and status. Then the Book gets `lastPage` ("Left off on page") and a `noteLog` entry when a page, note or liking was said. The output id is `habits-bimby:<line>:<row>`, so a row never logs twice. `logOnBook` returns the Book's id; Accept keeps it on the line as `books[rowId]`, so the card can open that Book.

It learns from use. An accepted Book row saves its title words as an alias for that Book. "Not a book" on a row (`store.notABook`) drops the Book from the row and saves the words as never a title. Both in `habithelper-subjects-v1`, per device.

**Planned:** a lab editor for `flow.subjects` and the learned aliases; a time said in the line ("read at 9 pm") instead of time unknown; more lenses (a show watched, a course lesson); "Speed Read" naming the book's own module key.

## Word rules: a document's words count toward a habit

_Last mapped: 2026-11-07_

"Make it so that for every 300 words writing in the document called "pages writing" that are added in a day, it counts for 1 page written for that daily habit (write 3 pages)" is read in code (`rule.ts`: `looksLikeWordRule`, `parseWordRule`, `pickHabitForRule`; no model). The habit comes from the parenthesis, scored like a log line; a tie is asked, never guessed. The proposal is kind `rule`. On Accept, `applyProposals` saves `WeeklyTask.wordFeeds` (`lib/habit-word-feed.ts`) and seeds the document's word count, so what is already written does not count.

From then on every Docs save (`setDocumentBody` in `components/Docs/doc-actions.ts`) calls `noteDocWords` (`lib/habit-word-feed-apply.ts`). A small ledger (`brain2-doc-word-ledger`, localStorage) sums the words **added** today; deleting never takes credit back. Whole blocks earn the amount (650 words = 2 pages), and only the newly earned units are added to the day's cell, so Speed Read or a typed number in the same cell stay. A new day starts at zero.

Each credit goes through `applyModuleOutput` as module `doc-words` with `origin: "doc"`, verb "wrote", and the words behind it, so it is a logged action ("wrote pages writing") on the day, with a session and a clock time. On Accept the habit also gets a `doc-words` feed row and a double-click view: `sources`, `breakdown`, and an `entry` form (`attach: true`) for pages written by hand, which can carry scans or photos. Two habits fed by one document share that day's row total; **Planned:** split it per habit.

**Planned:** an editor for `wordFeeds` in the Add / Edit Habit window; word rules for weekly habits (they sum the daily one); a ledger that follows a renamed document by id; other measures (minutes typing).

## Automatic hand-off from BIM chat

_Last mapped: 2026-11-11_

BIM chat hands a plain line to this BIMBY without being told to when the line reads as a daily-habit log (`auto.ts`, `readHabitLog`; code only, the same tags and lexicon as the flow). A clause names a habit when the habit's words cover at least half of its content words. The line is taken when two or more clauses name habits and they are at least half of the clauses ("did skincare, stretched, drank water"), or when its one clause names a habit, covers every content word, has an amount and is not negated ("read 10 pages"). _Last mapped: 2026-11-21_ A yes/no habit needs no amount when the line says it was just done ("also just stretched", "just went outside"); a bare "stretched" is still left, so the old strictness holds for a lone word. A question, a line with a colon or a clock, and more than one line are left to BIM's other lanes. It is strict because a line taken here is filed nowhere else.

The lane is `habit-auto` in `lib/ingest/bim-lanes.ts`, after the wire lane and before the report lane; `tryHabitAuto` (`lib/ingest/bimby-handoff.ts`) runs it. BIM's own `did <habit>` command keeps a one-habit line; `did` with two or more habits comes here. A busy BIMBY takes nothing. BIM chat draws the proposals under its reply (`components/Bim/habit-card.tsx`), so they can be accepted there. The rows live only in this store; the Habits chat shows the same line in the same state.

## Questions about the record, and an audit of the BIM log

_Last mapped: 2026-12-04_

`insight` (`insight.ts`) answers from the cells and the log, and proposes nothing for a stat. **"Which habits do I
complete the most/least?"** ranks daily habits by completion rate over the window the words name: this week
(Monday to today), last week, this month, last month, the last N days, or the last 30 days (60 for "all time").
Only ended days are counted; today is a separate "so far" line so it is never read as a miss. A habit created
after the window starts is not counted. The reply names the top three and bottom three (`Most: … · …`, `Least: …`)
and the habit the question names, with its rate, streak and last done.

**"Use my BIM chat logs to see if there are completed habits this week that got looked over or not logged"** is an
audit. It reads the person's own lines in the window (`logs.ts`: the BIM chat transcript and the ingest log),
puts each line on its own calendar day, and reads it with the same TAG and rules reader as a log line. A clause
counts when it says the thing was **done** (a done verb like “did”, “finished”, “drank”, “walked”, or an amount in
a real unit) **and** one habit's words win outright and cover the clause, or the clause is short and names one
clearly ("went for a run after work"). A bare mention is not a completion: a values list ("honesty, kindness,
health"), a shopping note ending "add to christmas list", a task dump, or an Instagram link is left alone. The
one exception is a short, whole message that is only a yes/no habit's own word ("skincare"); a goal habit still
needs a cue. So is a line that is a question, a command, or a want ("bought water", "need to", "remind me"). If
the habit's cell is already met, or the same `habitId:day` row is already waiting for Accept, nothing is proposed.
Every other completion becomes an ordinary `set` row on the day the line was sent, so Accept logs it there, and a
reading line keeps its Book. The reply says how many lines were read and lists the rows; if everything is already
logged, it says so.

While a why-question is open, an `insight` route answers the question and leaves the why-question open, with one
line at the end saying it still waits. The store clears `pending` only on `answer`.

## BIM keyword connections

_Last mapped: 2026-12-04_

`connections` (`connections.ts`) answers "propose new BIM chat keyword connections for my existing habits". It
reads the person's whole BIM lines from the last 60 days and keeps a short line (2–60 characters, at most six
words) that they sent at least twice, on two different days, that one habit's words clearly name, and that the
habit does not already listen for. A number ("read 10 pages"), a want ("bought water", "need to"), a command, a
question, a link, or a note habit's words is left alone. A habit whose BIM Keywords row is `logged` or `after` is
skipped: one row has one use, and a whole-message phrase cannot share it.

Each accepted row adds the phrase to `textTriggers` (mode `done`), turns the `keywords` source on, and adds the
BIM Keywords pipeline row with `use: "received"`. Those are the fields the habit form writes, so the phrase shows
in **BIM Keywords** and the habit checks itself from then on. A phrase already on the habit, including the name
presets (`read`, `exercise`, `hemisync`, `chess`), is not proposed again. The phrase is editable on the card
before Accept; Accept all adds every open row.

**Planned:** propose a logged pattern for amounts ("read {n} pages"), and a counted connection ("after 3").

## Marking many habits in one message

_Last mapped: 2026-12-04_

`bulk` (`bulk.ts`) reads "mark all daily habits done today", "mark water and stretch missed yesterday because I was
sick", "mark read and clean undone". Code only: the status word picks done, missed or undone, the target is `all`
or a list split on commas / "and", each part is scored like a log line, and the day comes from TAG (else today).
Each habit becomes the same row `computeItem` builds for a log line, so a goal habit takes the day's goal and asks
for an amount when none is said, and a miss keeps the reason word for word. `undone` takes a yes/no cell back to
undone, a goal to 0 and a note to empty. An amount is used only when the message names one habit, since a list has
no way to say which amount is whose. Nothing is written until Accept; a wrong row is one dismissed card. Mass
editing a habit's definition (goal, name, frequency) is **Planned**; shorthand names already have their own route.

## Deleting habits in bulk

_Last mapped: 2026-12-01_

"Delete all existing habits", "delete all built-in habits", "delete all habits I have never completed" start fresh. Read in code (`purge.ts` `readPurge`), before ROUTE and never by a model. The words need a delete verb and "all" / "every" or "habits", so "delete the drink water habit" is not taken, and a line about cells ("clear all habits for today") is left alone. Two filters, said together or apart: **built-in** (the stock rows from `getDefaultHabits`, `task-*` ids, even renamed) and **never completed** (no cell ever `completed` or goal-met, in any of the four buckets). "All" means every frequency, not only daily.

`runHabitsBimby` returns `purgeAsked`: the ids and a reply that names them (twelve shown, the rest counted) and asks "Are you sure?". The store keeps it as `pendingPurge` (persisted in `habithelper-chat-v1`). The next message decides. A plain yes (`isPurgeYes`: "yes", "yes, delete them", "do it"; "ok" is not enough, and "yes but wait" is not a yes) within `PURGE_TTL_MS` (15 minutes) returns `purgeConfirmed`, and the store calls `applyPurge` (`accept.ts`). "no" keeps them. Any other message drops the question, says so, and runs as usual. Only ids named in the question are deleted, and only those still there.

`applyPurge` → `useHabitsStore.deleteTasks`: one write that drops the habits, their cells in all four buckets, and their exemptions, the same strip `deleteTask` does for one. It sets `purgedRev`, so the rehydrate merge's "hollow seed" heal (an empty or short list treated as a seed and filled back from disk) does not put the habits back from a copy older than the delete.

From BIM chat: the `habit-purge` lane (`lib/ingest/bim-lanes.ts`, right after `handoff`) hands "delete all … habits" to this BIMBY (`tryHabitPurge`, `lib/ingest/bimby-handoff.ts`), code only, so it works with LLM off. The question is then marked `fromBim`, and the yes or no typed next in BIM chat goes back here. "tell habits bimby delete all habits" takes the `handoff` lane and lands the same. The Habits chat is the direct way; BIM chat gets there in one more hop.

Not built, so a slip is not saved: no undo and no copy kept. The phone writes patches, and the vault refuses a patch that drops ten or more rows and a quarter of a collection ("mass removal", `lib/vault-guard.js`), so a big delete must be done on the Mac. **Planned:** delete in bulk by other filters ("paused habits", "weekly habits"), and an undo for a few minutes after.

## Writes

`applyProposals` writes a cell through `useHabitsStore.updateCompletion` (`{ completed }`, `{ value }`,
`{ text }`, or `{ missedOpportunity: true, missReason }`) and a name through `updateTask({ shorthandName })`.
These are the same calls a hand edit makes. `TODO(A)`: pass `source: "llm-suggestion"` and the reason as the
change note once session A's store takes a source (contract `HabitCellChange`). The `shorthandName`,
`pauses`, `changes` and `HabitCellChange` types are the contract's stubs, added word for word.

## Changing the shipped flow

Edit `starterFlow` / `MATCH_SYSTEM` / `MATCH_EXAMPLES` in `flow.ts` and bump `HABITS_BIMBY_REV`. A browser
with an older saved copy gets the new one; its own is kept under `habithelper-flow-v1:backup:<old rev>`.

## Limits

_Last mapped: 2026-12-04_

- Daily habits only. Exemptions are not read when counting misses or rates.
- While a why-question is open, a statement is its answer unless it reads as a log. A question, a stats request
  or a bulk mark is answered instead, and the why-question stays open.
- The BIM log audit is code-only: a doubtful line is left alone, and it reads only the person's own lines.
- Keyword connections are whole-message `done` phrases from repeated lines. A logged amount or a counted row is
  **Planned**; the habit form can make one by hand now.
- The stats count ended days only, so a Monday "this week" answer says the week has barely started.

## Planned

- **Planned:** mass edit a habit's definition (goal, name, frequency); weekly, monthly and season habits in the
  stats and the audit.
- **Planned:** ask which log line when several fit; read a clock typed in the question itself.
- **Planned:** the automatic hand-off below also takes a lone miss ("didn't go outside because it was dark") and a lone yes/no habit ("stretched"); "that wasn't a habit" in BIM chat teaches it; a switch to turn it off.
- **Planned:** push or notification reminders for open habits.
- **Planned:** weekly, monthly and season habits; exemptions read when counting misses.
- **Planned:** swap `pausedOn` for session A's `isPausedOn`.
- **Planned:** the phone shell (iOS Habits has no Chat key yet).
