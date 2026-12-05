# `lib/bim-scorecard/` — BIM chat scored on real lines

_Last mapped: 2026-12-04_

Replays labelled lines through the real BIM chat turn and scores each one. It is the bench of
`lib/agents/bench.ts` (`runSuite`, `scorecardOf`, `compareCards`) pointed at `sendToBim`, not a new
framework. Why: `docs/BIM_CHAT_USAGE.md` (the usage map) and its step 3 fixes 1, 5 and 6.

## What a line is scored on

- **Lane right.** BIM took the line the way the person meant. The observed lane comes from the route chip,
  the cards and the writes (`observedLane` in `score.ts`). Near lanes count (`ACCEPTS`): a dream filed as a
  log, a Brain2 idea put on To Do.
- **Action right.** It also did the thing: a To Do sharing words with the line, an answer that is not "I
  don't know", a log that was written. For other lanes it equals lane right.
- **No invented write.** Nothing went to a room the line did not ask for. A plain log or an unsorted Inbox
  capture is a fallback, not an invention. A mood set from "grocery list: …" is one.
- **Chat lane right.** When the line names `expectedChatLane` (one of the 69 lanes in `lib/ingest/bim-lanes.ts`, 2026-12-04),
  the lane that took it on the Trace (`observedChatLane`: the top-level lane decision with status `ok`) must be that
  one. Finer than the coarse lane: it tells `kitchen` from grammar's shopping shape, `before` from `dump`.
- **Store diff right.** When the line names `expectWrites`, the stores are read before and after the turn
  (`store-diff.ts`) and the diff must match. The short form is `"lists +1 grocery 'miso'"`, `"lists +4 grocery"`,
  `"timers +0-1"`, `"chats ~1 'grocery and cooking'"`, `"todo +1 'tix'"`, `"lists =1-9 cooking 'scallops'"` (on that
  list after the line, new or already there) or `"none"` (nothing changed anywhere). `=` is for the real sets: the
  person's vault is newer than the lines, so a cooking idea filed later that day is already on the list and the
  kitchen lane rightly adds nothing. A removal from the ingest log is not counted: the log keeps a fixed number of
  events, so every turn pushes an old one out.
  When present it is the line's action check, so a filing is graded on what was written, not on the reply chip.
- **Fields caught** (`fields.ts`). Five facts a line can carry besides its lane: `mood`, `company`, `place`,
  `link` (an existing item touched or a block tied to one) and `intake`. A line expects the ones in `expectFields`;
  a mood or intake line expects its own field by default. A field is caught when the turn wrote it (an ingest
  write of that kind, a Tracking block tagged with it by `fieldTagsOf`) or proposed it on a card. Printed as a
  rate per field over the lines that expect it.
- **Silent drop** (`fields.ts`). The turn's only write is a plain Text log (`kind: event-log`, pen "Text log"),
  with no card, and nothing else changed but the parts of a plain log: the Text log block, its mirror on Lists →
  Tracking → Log, and the chat title. A line labelled `log` or `dream` is meant to end that way and does not
  count. Printed as a count, with the lines.
- **Time per stage**, from the turn's Trace (`stagesOf`): the code lanes, the crew check, the router, the
  Ask or chat lane, the executor's write, the follow-through read, the cues, every model call with
  Ollama's own load time. Stages nest, so they do not add up to the turn.

Each line starts from the same stores (`reset`), so it is scored alone. `resetLaneMemory` also clears what lanes
hold outside the stores: the commands lane waiting for a paste, a running timer, the money lane's question, the
last room or To Do shown. Before it, "get soda water…" after "what is the cmd for…" was kept as that command. Lines that lean on the line
before (a bare "2", "skip") are scored without it. Photo lines are left out; a text replay has no photo.

## Files

| File | Role |
|---|---|
| `score.ts` | `observedLane`, `observedChatLane`, `ACCEPTS`, `scoreLine`, `stagesOf`. Pure |
| `replay.ts` | `replayLine` (one line through `sendToBim`, origin `eval`, the store diff around it), `replayLines` (all of them as bench scorecards: lane, action, clean, and chat lane and store diff over the lines that name them), `resetLaneMemory`. Runs in vitest (jsdom) |
| `vault.ts` | `vaultReset`: loads the hub's vault copy (`data/shared-persist.json`) into the stores once and returns a reset to it. Moved out of `real-lines.live.test.ts` on 2026-12-05 so the learned gate's replay (`lib/bim-gate/`) shares it. Runs in vitest (jsdom) |
| `store-diff.ts` | `readStores`: every store a lane writes to as flat records (`lists`, `todo`, `list-defs`, `log`, `tracking`, `habits`, `kitchen`, `timers`, `events`, `chats`). `fieldTagsOf`: the field tags of a Tracking block (`mood`, `company`, `place`, `intake`, `link`, `text-log`) |
| `fields.ts` | `FIELDS`, `expectedFields`, `fieldsCaught`, `isPlainLogOnly`, `isSilentDrop`, `scoreFields`, `fieldTable`. Pure |
| `gate.test.ts` | CI gate: both committed sets, LLM off and LLM on. LLM on must not score below LLM off on any printed score; silent drops must stay within `gate-baseline.ts` |
| `gate-baseline.ts` | `SILENT_DROP_BASELINE`: the silent drops per committed set today, by line text. Only shrinks |
| `snapshot.ts` | `diffSnapshots`, `parseWriteExpect`, `gradeDiff`, `summarizeDiff`, `diffNeurons` (one `kind: "check"` neuron per changed or expected store, `actor: "store · lists"`, `ok` or `fail`). Pure |
| `card.ts` | `summarize` (the saved record, with `totals.fields` and `totals.silentDrops`), `chatLaneTable` (per chat lane: n, right, store diff, where the misses went), `diffRuns` (gained / lost per check, by `compareCards`), `formatCard` (the printout, with the chat lane table and the store diff misses). Each row keeps the whole reply, the writes, the cards, a card's proposed changes and its **neurons** (`neuronsOf`: every Trace step, data cut to 4000 chars). Pure |
| `contents.ts` | `testContents`: every test line (labelled, sets, drafts, line checks, conversations, committed fixtures) as one `TestLine` with its expectation and its newest scorecard row. `filterContents`, `contentTotals`, `isToday`. Pure. Read by the Test contents tab |
| `comments.ts` | The person's comments on a test line: `newComment`, `commentsFor`, `commentCounts`, `isComment`, `COMMENT_ON` (general, the line, expected, reply, as stored). Keyed by the line's text. Pure. Kept by `/api/bim-test-comments` in `data/bim-test-comments/comments.jsonl` |
| `contents.test.ts` | Rows per kind, the last-run join, the filters and totals |
| `neurons.ts` | `neuronMap` (per actor over a run: fired, took, pass, skip, errors, model calls, time, firings on misses), `lineChanges` (gained / lost by case id), `neuronTree` (a line's steps nested in time order). Pure. Read by the Test runs page |
| `fixture.ts` | 40 paraphrased lines in the shape of the real ones, for CI. No names, places or private details |
| `fixture-s1.ts` | S1, 23 paraphrased copies of the Nov 22 – Dec 1 misses, each with `expectedChatLane` and most with `expectWrites` |
| `s1-regression.test.ts` | CI: S1, code only, on a small seeded vault (a Books list, a cooking list), against `S1_FLOOR` |
| `snapshot.test.ts` | The diff, the short form, the grade and the store neurons |
| `real-lines.test.ts` | CI: the fixture, code only, against `FLOOR`. A drop fails the build. Raise the floor when a fix lands |
| `real-lines.live.test.ts` | Opt-in (`BIM_SCORECARD=1`): the real labelled lines, the person's vault copy, code only and optionally LLM on; adds the regressions set; saves and compares |
| `regressions.ts` | The regressions set: `REGRESSIONS_FILE`, `LABEL_LANES`, `labelProblems`, `draftLabel` (a corrected route names its lane), `regressionLine` (a correction plus the person's label, a priority line), `withRegressions` (adds them to a run, no line twice). Pure |
| `new-lines.ts` | `newLines`: the person's lines since a day that no set holds yet (not answers, not `\secret`), each with BIM's reply, as drafts to label. `flaggedFirst`: lines the person undid, corrected or resent first, then other flagged lines. Pure |
| `new-lines.live.test.ts` | Opt-in (`BIM_NEW_LINES=1`): reads the synced chats and the older exports, then every other user's synced chats (`data/users/<id>/private/bim-chats.json`), writes `data/bim-test-sets/drafts/<date>-new-lines.jsonl`. Each draft has `user`, and `flags` when `lib/bim-health/flags.mjs` flagged its turn |
| `new-lines.test.ts` | `flaggedFirst` order |
| `loop.ts` | The nightly loop: `carryProposals`, `proposalProblems`, `confirmRows` (a proposed label or `skip`, never a guess), `mergeLoopSet`, `laneSlips` (lanes that still miss, one fix branch each), `loopReport`. Pure |
| `suggestions.ts` | Improvement suggestions: `freshSuggestions` (labels to confirm, lanes to fix, failures per person), `mergeSuggestions` (keeps each status across nights), `weekByUser` and `weekReport` (the week per user). Pure |
| `suggestions.test.ts` | CI: the three kinds, the merge, the weekly rollup holding no chat lines |
| `loop.test.ts` | CI: carrying, confirming, refusing, skipping, slips and the report, on famous-name paraphrases |
| `loop.live.test.ts` | Opt-in (`BIM_LOOP=report` or `confirm`): numbers the drafts, confirms picks into `data/bim-test-sets/loop.jsonl`, writes the report |
| `regressions.test.ts` | Synced chats as a transcript, the merge, new lines, the label check, a regression line, `withRegressions` |

## Running it

```bash
npm run bim:scorecard
```

That is code only, on `data/bim-log-export/real-lines.labelled.jsonl` (gitignored), with the hub's vault
copy `data/shared-persist.json` loaded into the stores. Nothing is written back; the web, the texts hub and
the flow archive are cut off during the run. Options (`scripts/bim-scorecard.mjs`):

- `--llm` adds the live run on this Mac's Ollama with the chat crew. Each crew model is loaded once first;
  that load time is printed apart from the run.
- `--llm-only` runs the live variant alone.
- `--cold` skips the warm-up, so a cold load shows inside the turns.
- `--limit N`, `--lanes track,todo`, `--no-vault`, `--file path`.
- `--no-regressions` leaves out `data/bim-test-sets/regressions.jsonl`, which every run adds by default.

The card is saved as `data/bim-scorecards/<date>-<variant>.json` and printed with what was gained and lost
since the last card of the same variant and the same lines. The full code-only run takes about 10 minutes:
each line resets a 35 MB vault.

## Every user feeds the sets

_2026-12-04:_ Brain2 has more users. `npm run bim:new-lines` now drafts lines from every user's synced chats, not only
the device owner's, each tagged with `user`. Turns that `lib/bim-health/flags.mjs` flags carry `flags` and go first,
so a line someone undid, corrected or sent again is labelled before a line that went fine. `npm run bim:health`
prints each user's flagged turns; the private admin dashboard's Health page shows the same. The loop: a user's miss
→ flagged → drafted → labelled into a set → `npm run bim:scorecard` → fixed → the set keeps it fixed. Labelled real
lines stay in gitignored `data/bim-test-sets/`; a paraphrase goes into a committed fixture only with no names.

The loop now runs on its own each night; see [The nightly loop](#the-nightly-loop).

## The nightly loop

_Last mapped: 2026-12-04_

Every user's BIM misses become test lines, and the lanes that keep missing get a named fix branch. Nobody has to
remember to export or label.

1. **Each night at 5 AM** a Claude Code scheduled task on this Mac (`brain2-bim-loop`, in the app's Scheduled list)
   runs `npm run bim:loop` (`scripts/bim-loop.mjs`). That runs `bim:health -- --json` into
   `data/bim-loop/<day>/health.jsonl`, then `bim:new-lines --since <last run day>`, then the scorecard on
   `data/bim-test-sets/loop.jsonl` (code only, `--no-regressions`) when it has lines.
2. **The task proposes a label** for each flagged draft: `proposed` holds `expectedLane` (`LABEL_LANES`), maybe
   `expectedChatLane` (`CHAT_LANES`), maybe `expectWrites`, `expectedAction` and `why`. Or `skip` for a line that is
   not a test line (it needs the line before, a photo, dictation noise). It never fills `expectedLane` itself.
3. **The report** is `data/bim-loop/latest.md` (and `data/bim-loop/reports/<day>.md`): flagged turns per user and
   reason, a numbered table of proposed labels with any label problem, and the lanes that slip on the loop set's
   newest card. Each slipping lane names a branch (`fix/bim-<lane>-<day>`); a line right on the card before and
   wrong now is marked LOST and sorts its lane first.
4. **The person confirms** by number on the Suggestions page (below) or with
   `npm run bim:loop -- --confirm 1,3,4 --drafts <day>`, or `--confirm all`. A confirm that adds lines scores the
   loop set at once and rebuilds the report, so a lane that misses shows as a fix the same minute.
   A pick with no proposal or a bad label is refused and printed. Confirmed rows go to
   `data/bim-test-sets/loop.jsonl` as priority lines with `user` and `missedAs` (the flags); skips are marked done.
   To change a label, edit that row's `proposed` in the drafts file first. `--report` rebuilds the report.

Why a Claude Code task and not launchd: proposing a label needs a model that reads the lane sheet. The task runs
only while the app is open; if the app is closed at 5 AM it runs on the next launch. The scripts alone work by
hand. Everything the loop writes is under gitignored `data/`; real lines never go into commits, tests or docs.

Known limits. The new-lines drafts file is named by the UTC day, so a run in the local evening can write the
next day's name, and a second run that day overwrites it (proposals carry over by line). A proposal is carried
from earlier drafts files when the same line comes back. Lines from other users are scored on the device owner's
vault copy. The first dry run (2026-12-04) found 89 new lines, 16 flagged; a two-line check found the flight
question asked back as a tell (`flight-ask` 0/1).

**Planned:** a local BIMBY that proposes the labels so lines never leave the Mac; `--llm` on the loop set when
Ollama is up.

## Suggestions

_Last mapped: 2026-12-05_

Each report step turns what the loop found into suggestions (`suggestions.ts`) and merges them into
`data/bim-loop/suggestions.json`. A suggestion keeps its id and status across nights; an open one the loop no
longer sees resolves; a dismissed or queued one stays as it is. Three kinds:

- **label** (`label|<drafts file>`): proposed labels waiting, one per drafts file.
- **code-fix** (`code-fix|<lane>`): a lane that misses confirmed lines on the loop set's newest card. Only
  scorecard-proven misses become one, so confirming labels is what creates them.
- **reliability** (`reliability|<user>|<reason>`): a user's error, no-model, no-reply or slow turns in 7 days.

The week per user (flagged turns a day, by reason, open suggestions; no chat lines) is written to
`data/bim-loop/weekly/<day>.md` each night.

The admin dashboard (`data/private/admin-dashboard.mjs`, http://127.0.0.1:4791/loop, linked from the ledger and
Health) lists them by kind, per person, with the week below. Its buttons post to `/loop/act` with a per-process form
token: **Confirm picked** / **Confirm all** run `bim-loop --confirm` (the page waits for the scorecard), **Queue a
fix branch** sets `queued` and a branch `fix/bim-<lane>-<day>`, **Dismiss**, **Reopen**. Every action goes to
`data/bim-loop/actions.log`. `npm run bim:loop -- --set <id> <status> --branch … --result …` sets a status from a
script.

Queued fixes are made by a Claude Code task in its own worktree from `main`: the smallest fix, a paraphrased CI
line, the loop-set scorecard before and after, one commit on the branch, then `branch-ready` or `needs-you` with a
one-line result. It never pushes, merges or reinstalls the phone. That task is `brain2-bim-fixes` in Claude's
Scheduled list, run only when the person starts it (no timer; approved 2026-12-05), up to 2 fixes a run. Its brief is
also kept in `data/bim-loop/fix-task-prompt.md`.

Why code fixes go through a branch: a lane rule or a reliability bug needs a strong model to change safely, and the
scorecard plus CI are the judge. Why there is no "apply remotely": devices keep their own vault copy and do not pull
edits made on the hub (`lib/persist-storage.ts`), and the iPhone app bundles its pages (`capacitor.config.ts`,
`webDir: "out"`), so a code fix reaches a phone only by reinstall.

**Planned:** data fixes (a user's word for a list as an ingest alias, a quick key) proposed by a local BIMBY and
sent to that user's devices through a small pull channel (hub file, API route, client applier), scored before they
go; a live-update path for the iPhone pages.

## The gate: LLM on, LLM off, silent drops

_2026-12-04:_ design change F of the Dec 4 BIM review. Labels like "correct" and "unclear" were ending as plain
logs, and nothing measured it. `gate.test.ts` runs `fixture.ts` and `fixture-s1.ts` twice, LLM off and LLM on. CI has
no model (fetch throws), so the LLM-on turn must fall back to the code lanes and lose nothing. It fails when:

- LLM on scores below LLM off on any printed score: lane, action, no invented write, chat lane, store diff, or a field.
- a line drops silently that `SILENT_DROP_BASELINE` does not list, or a listed line no longer drops with LLM off
  ("remove it"). The list only shrinks, like `lib/bim-line-checks/known-misses.ts`.

Baseline 2026-12-04, code only and LLM on alike:

| Set | lane | action | clean | chat lane | store diff | silent drops | fields |
|---|---|---|---|---|---|---|---|
| fixture (41) | 26 | 26 | 41 | – | – | 7 | mood 0/2 (a picker on an empty vault), company 1/1, place 0/1, intake 3/3 |
| fixture-s1 (23) | 16 | 19 | 23 | 16 | 19 | 5 | none labelled |

The live comparison is `npm run bim:scorecard -- --llm`: every card now prints `silent drops` and `fields`, and
lists the dropped lines and the field misses.

**Planned:** label `expectFields` on the real sets in `data/bim-test-sets/`; a floor per field once more lines
carry labels; the same gate on a saved live card pair.

## Baseline (2026-11-21)

See `docs/BIM_CHAT_USAGE.md` §9 for the numbers per lane and the stage breakdown.

_2026-12-01:_ `observedLane` reads the newer chips: `HELLO` is chat; `KITCHEN` is shopping (grocery, store,
online), list (cooking) or ask (recall, recipes). They write to their own stores, so they had scored as "answer".
Cards from before this change undercount those lanes.

### Full run, 2026-12-04

_Last mapped: 2026-12-04._ `npm run bim:scorecard` on the full set (509 lines, 6 photo lines left out; code only,
no model) took 660 s and saved `data/bim-scorecards/2026-12-05-06-27-12-code.json` (22:27 local).

| | |
|---|---|
| lane right | 240/509 (47%) |
| action right | 240/509 (47%) |
| no invented write | 500/509 (98%) |
| silent drops | 180 |
| fields | mood 0/26 · intake 9/29 |

- **The test set is the ceiling.** The labels are the Nov 21 export. They name none of the lanes added since
  (`stats`, `nutrients`, `notes`, `notes-ask`, `reframe`), so those lanes are not scored. Their only effect on
  this card is when they claim an old line: Nutrients took an intake line, Screen Time a Brain2 line, Day a note,
  Web a build line.
- **The misses are a plain log.** 188 lines labelled as something other than `log` were observed as `log` (some
  are accepted near-lanes); 180 are silent drops under the stricter check. Silent drops by lane (of that lane's
  lines): mood 23/26, track 24/57, meta 22/58, todo 17/32, list 15/33, shopping 13/24, intake 12/29. The explicit
  lanes are strong: link 66/72, log 40/43, dream 6/6.
- **Social is not a new win.** The social row is 5/6 (17/17 people) and has been since 2026-11-24; it was 6/6 on
  2026-11-22. The open gap is new people, 0/2.
- **Against the last card** (`2026-12-05-03-37...`): -0.2 pts, 0 gained, 1 lost. Against the 2026-11-24 peak
  (48.7%): 9 gained, 17 lost. Treat single-line moves as noisy: the replay restores the eight vault stores and the
  chat store, but not every `localStorage` key. `resetLaneMemory` now closes the open recap and clears Notes,
  Reframe and report plans (2026-12-04), and `replayLine` gives each line its own `chatId`; this 509-line card was
  taken before those fixes. The S1 set did not move when they landed, so the aggregate is probably stable, but
  re-run if a one-line delta matters.

### The new line sets, 2026-12-04

_Last mapped: 2026-12-04._ The default `npm run bim:scorecard` reads **only**
`data/bim-log-export/real-lines.labelled.jsonl` (plus `data/bim-test-sets/regressions.jsonl` if it exists, which it
does not). The newer sets in `data/bim-test-sets/` are separate: run one with `--file`. Four are scorecard-compatible:

| Set | n | lane | action | clean | chat lane | store diff | silent drops |
|---|---:|---:|---:|---:|---:|---:|---:|
| `2026-12-04-since-nov-21.jsonl` | 192 | 66/192 (34%) | 87/192 (45%) | 186/192 (97%) | 60/180 (33%) | 59/75 (79%) | 57 |
| `2026-12-01-s1-regression.jsonl` | 61 | 27/61 (44%) | 36/61 (59%) | 61/61 | 22/38 (58%) | 31/40 (78%) | 21 |
| `2026-12-01-full-range.jsonl` | 94 | 51/94 (54%) | 48/94 (51%) | 91/94 (97%) | – | – | 18 |
| `2026-12-01-long-inputs.jsonl` | 98 | 25/98 (26%) | 25/98 (26%) | 96/98 (98%) | – | – | 22 |

The Dec 4 set is the important one: 192 lines from Nov 22 to Dec 5, 180 with a `expectedChatLane` and 75 with
`expectWrites`. It is the only set that scores the lanes added since Nov 21. Its labels are all `labelConfidence`
0.8 and read as model-proposed, so treat 34% as a diagnostic, not a gate; the S1 set is the confirmed regression
set. The `2026-12-01-line-checks.jsonl` file (34 rows) is a different schema for `lib/bim-line-checks`, not a
scorecard file. The drafts (`data/bim-test-sets/drafts/2026-12-05-new-lines.jsonl`, 89 lines, 16 flagged, 16
proposed) are not confirmed labels; `loop.jsonl` does not exist yet.

**The first Dec 4 run was invalid.** It scored 33% because the set starts with a literal “setup” line and `replayLine`
passed no `chatId`: `trySetup` then owned 137 of the 192 lines. `replayLine` now gives every line its own
`chatId` (`eval-<case id>`), and `resetLaneMemory` closes the open recap and clears Notes, Reframe and the report
plans. With that, the Dec 4 chat lane went from 10% to 33%, and silent drops from 12 to 57. The store diff fell from
89% to 79% because Setup had been writing some of the expected stores by accident.

What the Dec 4 set says:

- **The new lanes are mixed.** Nutrients 5/5, commands 4/4, food 11/13, stats 1/2, wants 2/5; but `list-show` 1/8
  (six went to `kitchen`), `kitchen` 1/7, `today` 2/7 (four went to `list-show`), `keep` 4/15, `grammar` 2/15.
- **`brain2-idea` is 0/30.** Every Brain2 feedback/idea line went to the ladder and was logged. This is the largest
  single gap in the recent set.
- **Intake is 0/14.** The lines were answered by `today` (ask hours), `money` (“Ada gave me a coffee”), `food`
  (unread with LLM off) or logged; the `Intake:` statement does not file.
- **The S1 set's five priority losses** are all in the before/owed family: “how much longer until X gets here?”,
  “how many minutes until X gets back?”, “what do I have to do before X gets home”, “who do I need to text back?”,
  “how long do I have until X gets home?”. These were right on 2026-12-02, but they are not five code regressions:
  - **Two are time-dependent.** The lines are from Nov 24. `before` reads the clock said that day (`anchorClock`
    uses `bimLogs()` and tasks with `sameDay`), not the calendar. On the Dec 2 card it answered “Marilyn gets home
    around 2 PM: 5 hours 22 minutes from now (you said 2 PM at 9:25 AM)” and “To do before marilyn gets home: 3
    items”; by Dec 4 that Nov 24 clock/list had aged out of the vault. The latest “Marilyn gets home” calendar event
    is Sept 27, and `before` does not read events at all. The `owed` line also needs the texts hub, which the
    scorecard cuts off.
  - **Three were a real `today` cross-claim, now fixed.** `today` caught “what do I have to do before X gets
    home”, “who do I need to text back?” and “how long until X” as `TODAY · ask fixed / ask matters / ask dread`,
    before `before`/`owed` could answer. `asksBeforeOrOwed` (`lib/ingest/bim-question-owner.ts`) makes the lane
    pass them; the S1 set gained 2 lines and lost none on 2026-12-04 (`2026-12-05-07-13-20-code.json`). The one
    before-time line still declines because the Nov 24 clock is gone.
  Replay time-dependent lines against a vault as of their own day (or mark them) before counting them as
  regressions; a synthetic “Marilyn gets home at 2pm” line on Nov 24 makes `before` answer again.

## Line sets and the Test runs page

_2026-12-01:_ Line sets live in `data/bim-test-sets/*.jsonl` (gitignored), one labelled line per row, in the same
shape as the labelled file. Run one with `npm run bim:scorecard -- --llm --file data/bim-test-sets/NAME.jsonl`. The
card records the file it ran (`file`). `/lab/bim-tests` (`components/Lab/BimTests/`) shows every card: the lane
table, stage times, the neuron map, each line and its neuron timeline, and a comparison with any other run. Why:
the person wants every test kept and readable per neuron, not just a printout.

## S1 regression set and write verification

_2026-12-01:_ `docs/AGENT_LAB_TEST_PROPOSAL.md` §7 items 1 and 2. The real set is
`data/bim-test-sets/2026-12-01-s1-regression.jsonl` (gitignored): 61 distinct lines from the Dec 1 transcript whose
reply was a plain log (45), a timeout (7), a "secrets are off" refusal (6) or a lost turn (3) (`missedAs`), each with
its coarse lane, the chat lane that now owns it (38 lines; the rest have no single owner yet), the expected action
and, for 40, the expected store diff. Left out: `\secret` lines, a pasted reply, and two follow-on lines that only
make sense after the line before (S7). Run it with
`npm run bim:scorecard -- --file data/bim-test-sets/2026-12-01-s1-regression.jsonl`.

Code only on the fixture: chat lane 16 of 23, store diff 19 of 23. The misses are real: "shoppinglist" as one word,
"hi whats up", the before questions with no time told, Screen Time with no blocks, "to clean kitchen must …".

Every saved row now carries `expectedChatLane`, `chatLane`, `chatLaneRight`, `writeRight`, `writeChecks`, `diff`
(one line per changed store) and its store neurons, so `/lab/bim-tests` shows the write beside the lane.

## New lines and the regressions set

_2026-12-04:_ Lines used to come in only when someone exported and labelled them by hand. The labelled file stopped
at Nov 21. Now there are two ways in.

- **Catch up.** `npm run bim:new-lines` (`--since YYYY-MM-DD`, default 2026-11-21) reads the hub's synced chats
  (`data/private/bim-chats.json`, Mac and iPhone, kept since Dec 2) and the older exports, and writes every line no
  set holds yet, with BIM's reply, to `data/bim-test-sets/drafts/<date>-new-lines.jsonl`. Drafts have a blank lane;
  they sit in `drafts/` so the lab and the coverage board do not read them. Label them, then move the rows into a set.
  The first pull found 238 lines since Nov 21. 192 are labelled in `data/bim-test-sets/2026-12-04-since-nov-21.jsonl`
  (lane, action, a chat lane for 180 and a store change for 75). Left out: 46 lines that only make sense after the
  line before (setup answers, "remove E8" after a recap, "pull it up"), gibberish, photos and two private lines.
- **Standing.** Every line the person corrects in BIM chat (sent again, skipped, undone, a rejected card, a
  corrected route) shows on the Resends view of `/lab/bim-tests`. Its sheet has **Make it a test line**: the lane,
  maybe the chat lane, what BIM should have done, maybe the store change. Saved, it is a row of
  `data/bim-test-sets/regressions.jsonl` (`regressions.ts`, a priority line with its `caseId` and `missedAs`), and
  every scorecard run adds that file. A run that adds it says `+ regressions` in its source, so it is compared only
  with other runs that did.

**Planned:** stores not read yet: People / GRAPH, facts, Plan events, Finance, Day Logs, Tidy rooms (they live in
modules). A CI floor per chat lane.

**Planned:** replaying a day in order so context lines are scored with
the line before; a CI floor per lane; the iPhone transcript once it is exported.
