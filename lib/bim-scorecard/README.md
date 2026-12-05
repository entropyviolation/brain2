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
- **Chat lane right.** When the line names `expectedChatLane` (one of the 45 lanes in `lib/ingest/bim-lanes.ts`),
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
| `store-diff.ts` | `readStores`: every store a lane writes to as flat records (`lists`, `todo`, `list-defs`, `log`, `tracking`, `habits`, `kitchen`, `timers`, `events`, `chats`). `fieldTagsOf`: the field tags of a Tracking block (`mood`, `company`, `place`, `intake`, `link`, `text-log`) |
| `fields.ts` | `FIELDS`, `expectedFields`, `fieldsCaught`, `isPlainLogOnly`, `isSilentDrop`, `scoreFields`, `fieldTable`. Pure |
| `gate.test.ts` | CI gate: both committed sets, LLM off and LLM on. LLM on must not score below LLM off on any printed score; silent drops must stay within `gate-baseline.ts` |
| `gate-baseline.ts` | `SILENT_DROP_BASELINE`: the silent drops per committed set today, by line text. Only shrinks |
| `snapshot.ts` | `diffSnapshots`, `parseWriteExpect`, `gradeDiff`, `summarizeDiff`, `diffNeurons` (one `kind: "check"` neuron per changed or expected store, `actor: "store · lists"`, `ok` or `fail`). Pure |
| `card.ts` | `summarize` (the saved record, with `totals.fields` and `totals.silentDrops`), `chatLaneTable` (per chat lane: n, right, store diff, where the misses went), `diffRuns` (gained / lost per check, by `compareCards`), `formatCard` (the printout, with the chat lane table and the store diff misses). Each row keeps the whole reply, the writes, the cards, a card's proposed changes and its **neurons** (`neuronsOf`: every Trace step, data cut to 4000 chars). Pure |
| `neurons.ts` | `neuronMap` (per actor over a run: fired, took, pass, skip, errors, model calls, time, firings on misses), `lineChanges` (gained / lost by case id), `neuronTree` (a line's steps nested in time order). Pure. Read by the Test runs page |
| `fixture.ts` | 40 paraphrased lines in the shape of the real ones, for CI. No names, places or private details |
| `fixture-s1.ts` | S1, 23 paraphrased copies of the Nov 22 – Dec 1 misses, each with `expectedChatLane` and most with `expectWrites` |
| `s1-regression.test.ts` | CI: S1, code only, on a small seeded vault (a Books list, a cooking list), against `S1_FLOOR` |
| `snapshot.test.ts` | The diff, the short form, the grade and the store neurons |
| `real-lines.test.ts` | CI: the fixture, code only, against `FLOOR`. A drop fails the build. Raise the floor when a fix lands |
| `real-lines.live.test.ts` | Opt-in (`BIM_SCORECARD=1`): the real labelled lines, the person's vault copy, code only and optionally LLM on; adds the regressions set; saves and compares |
| `regressions.ts` | The regressions set: `REGRESSIONS_FILE`, `LABEL_LANES`, `labelProblems`, `draftLabel` (a corrected route names its lane), `regressionLine` (a correction plus the person's label, a priority line), `withRegressions` (adds them to a run, no line twice). Pure |
| `new-lines.ts` | `newLines`: the person's lines since a day that no set holds yet (not answers, not `\secret`), each with BIM's reply, as drafts to label. Pure |
| `new-lines.live.test.ts` | Opt-in (`BIM_NEW_LINES=1`): reads the synced chats and the older exports, writes `data/bim-test-sets/drafts/<date>-new-lines.jsonl` |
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
