# BIM chat improvement plan

status: open
Cluster survivor. Frozen: [`archive/BIM_CHAT_PLAN.md`](archive/BIM_CHAT_PLAN.md), [`archive/BIM_CHAT_SWITCHBOARD_PLAN.md`](archive/BIM_CHAT_SWITCHBOARD_PLAN.md). Now: [`BIM_CHAT_USAGE.md`](BIM_CHAT_USAGE.md).

_Last mapped: 2026-12-02_

The working plan to make BIM chat and the BIMBIES better, faster, more reliable and
self-improving. Any agent can pick up the next open step from here. Each step is its
own branch and its own PR into `main`. The owner merges. Never push to `main`.

Read first: `docs/BIM_CHAT_USAGE.md` (what the real logs show), then
`docs/archive/BIM_CHAT_PLAN.md`, `docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md`, `docs/BIMBY_IDEAS.md`,
`lib/ingest/README.md`, `components/Bim/README.md`.

## Status

| Step | What | Status |
|------|------|--------|
| 0 | Save, commit and push all uncommitted work | Done, on `main` (17cf876) |
| 1 | Read every BIM chat log, map how BIM is used | Done. Redone 2026-12-02 from the synced Mac and iPhone chats (`data/private/bim-chats.json`). The public pointer is `docs/BIM_CHAT_USAGE.md` |
| 2 | Scorecard on real lines, stage timing per turn | Done, PR #57 (waiting for merge) |
| 3 | Fix the biggest failures, Telegram on the LLM path, many messages at once, learning loop | In progress |
| 3.7 | Many messages at once: fast commands skip the model queue | Done on `bim/chat-hub` |
| 3.8 | Learning loop: resend at send time (3 h) → route verdict | Done on `bim/chat-hub` |
| 3.9 | The seven golden turns: one evening's real lines, and the handling each one must get | **Partial**: turns 2, 3, 4, 5, 6, 7 built; turn 1's deadline card and turn 6's amend are open. [`BIM_CHAT_GOLDEN_TURNS.md`](BIM_CHAT_GOLDEN_TURNS.md) |
| 4 | Widen the scenarios and the replies | **Planned** |
| 5 | Add the tools and BIMBIES the logs call for | **Planned** |
| Gate | Lanes bid, a small learned gate picks, corrections train it | **Partial**: G0–G1 offline, coarse lanes pass. [`BIM_LEARNED_GATE_PLAN.md`](BIM_LEARNED_GATE_PLAN.md) |

## Where the data lives

All of this is on the owner's Mac, under `~/brain2/data/` (gitignored). Never commit it.

- `data/private/bim-chats.json`: the synced BIM chats, Mac and iPhone, no cap. This is
  the usage map as of 2026-12-02 (36 chats, 216 typed lines, Nov 1 – Dec 2).
- `data/bim-log-export/`: the Nov 21 export. `bim-chat.jsonl` (126 messages, Oct 30 to
  Nov 21; most of those desktop lines are not in the hub), `telegram-feed.jsonl` (571
  rows), `bimby-chats.jsonl` (1,015 rows), `flow-runs-summary.jsonl` (2,393 rows), the
  bench JSONs, and `export.mjs`.
- `data/bim-log-export/real-lines.labelled.jsonl`: 514 labelled lines from that export.
  Not rebuilt from the hub chats.
- `data/bim-scorecards/`: dated scorecards from `npm run bim:scorecard`. The Nov 21
  scorecard was not re-run for the Dec 2 map.

The committed CI fixture is 41 paraphrased lines with made-up names. The repo is
public: paraphrase every example, no real names, places or private details.

## How to measure

- `npm run bim:scorecard`: replays the labelled lines through the real BIM chat path,
  saves a dated scorecard, and lists lines gained and lost since the last run.
- A vitest case runs the 41-line fixture with a floor, so CI fails on a drop.
- Each BIM chat turn records stage timings (router, lane, each model call, write, reply)
  and its real model call count in its Trace.
- Re-run the scorecard after every fix, and put before and after in the PR.

## Baselines (step 2, 508 real lines)

| | Right lane | No unwanted write |
|---|---|---|
| LLM off | 44% | 99% |
| LLM on | 32% | 98% |

- LLM on: p50 3.8 s, p95 27 s, worst 174 s. 21 turns over 30 s. About 2 model calls a turn.
- The NYC social line passes 0 of 6 social checks and finds 1 of 17 people.
- Slow turns come from model swapping. On a 32 GB Mac, the Stream BIMBY and Ask load
  `qwen3:30b-a3b`, which pushes the 3B and 14B out, and the next turn reloads them.

_2026-12-04 re-run,_ code only on the same 509 lines: **47% right lane, 98% no invented write**, 180 silent
drops, mood 0/26, intake 9/29, 660 s and no model calls (card `data/bim-scorecards/2026-12-05-06-27-12-code.json`).
The default set is still the Nov 21 export, so it scores none of the lanes added since (Stats, Nutrients, Notes,
Reframe); their only effect on that card is a cross-claim on an old line.

The newer `data/bim-test-sets/2026-12-04-since-nov-21.jsonl` (192 lines, Nov 22 – Dec 5, 180 fine chat-lane labels
and 75 write expectations) is the set that scores them. It is **not** part of the default run; run it with
`--file`. Clean result: **34% lane, 33% chat lane, 79% store diff, 57 silent drops**. The new lanes are mixed:
nutrients 5/5, commands 4/4, food 11/13, but `brain2-idea` 0/30 (all logged by the ladder), `list-show` 1/8,
`kitchen` 1/7, `today` 2/7, `keep` 4/15, `grammar` 2/15. Its labels are model-proposed (0.8), so treat it as a
diagnostic. The confirmed S1 set is 44% lane / 58% chat lane / 78% store diff, and lost five priority lines since
2026-12-02. Only three were code: `today` caught "what do I have to do before X gets home", "who do I need to
text back?" and "how long until X" as `TODAY · ask fixed/matters/dread` before `before`/`owed`. Fixed 2026-12-04:
`asksBeforeOrOwed` (`lib/ingest/bim-question-owner.ts`) makes the lane pass those shapes; S1 gained 2 lines and lost
none (`2026-12-05-07-13-20-code.json`). The other two are
time-dependent: the lines are from Nov 24 and `before` reads the clock said that day (`anchorClock`), not the
calendar; the Dec 2 card still had "you said 2 PM at 9:25 AM" and "To do before marilyn gets home: 3 items", and
the Dec 4 vault does not. The latest "Marilyn gets home" event is Sept 27. Replay those against a vault as of their
day, or mark them. The replay now gives each line its own chat id
and resets recap/notes/reframe; the 509 card above predates that. The LLM-on row has not been re-run since
2026-11-22 (32.5% in 70 min); the default scorecard is code only. Details and caveats:
`lib/bim-scorecard/README.md`, "Full run" and "The new line sets".

## Step 3: fix the biggest failures

In this order. One PR, re-scored after each item.

1. **Links are saved.** With LLM on, 42 of 72 bare reels went to the chat lane and were
   not saved. A bare link always files, whatever the router says.
2. **Keep the small models loaded.** Keep chat-path lanes off `qwen3:30b-a3b`. Keep the
   3B router loaded (`keep_alive`). _2026-12-04:_ the 14B stays loaded too (`keepAliveFor`).
3. **Habits BIMBY with LLM off** calls no model. It took up to 33 s a turn.
4. **Statements are not questions.** "Spent $80 on …" went to Ask: 5 calls, about 45 s,
   then "I don't know". Money and activity statements file.
5. **Social lines that name many people.** Owner feedback, top priority. A long trip note
   naming about 17 friends and 2 new people became one note on one friend. It should:
   add every person, new ones too (how you know them, when you met, how you feel about
   them); store birthdays, the hangout, the event and its place, and moods; take the trip
   dates from flights or the knowledge graph; and ask follow-up questions (which show,
   who was there when, what you did). Scored on 6 checks in the fixture.
6. **Telegram on the LLM path.** Owner's ask. Telegram uses the same switchboard and the
   same LLM on/off setting and timeouts as BIM chat. Code routes first. Send a fast first
   reply, then edit it when the model finishes. Update the "never Telegram" line in
   `docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md` and say why it changed.
7. **Many messages at once.** Owner's ask, BIM chat (desktop and iOS) and Telegram. The
   input never blocks. Each line is its own pending turn with its own reply, in send
   order. Code routes run at once; model turns run through a queue with bounded
   concurrency. No line is dropped, deduped or merged. Writes apply in send order. A
   failure marks only its own turn and can be retried. Test: 10 lines back to back give
   10 replies in order with no lost writes, plus a Telegram burst.
8. **The learning loop.** The owner resends instead of saying "no, …", so count a resend
   of a near-same line as "the first reply was wrong". Every correction, reject reason
   and resend becomes a taught example or skill the next run uses (`BIMBY_IDEAS.md` 8.1,
   `docs/source/SKILLRL_RESEARCH.md`). Check Ask answers in code (7.1).
9. **Wrong prefixes and pastes.** "grocery list:" asked for a mood, "Today I really
   need …" opened Today, "Stop feeling …" ran stop, "hi" dumped habits. A pasted recipe
   became 114 list items. See the usage map, section 5.

## Step 4: widen the scenarios and the replies

**Planned.** Owner's ask. Cover the lanes the usage map shows missing: activity and
day-stream lines ("starting dishes"), to-dos, intake, shopping and wants, habits in
words, feelings and venting, dreams, thoughts, photos, pastes. A code-only day-stream
grammar alone would have filed about 110 of the 201 plain logs. Each lane gets a real
reply: a short reaction, what was saved, and one or two follow-up questions where useful,
under a question budget. Each gets scorecard cases.

## Step 5: new tools and BIMBIES

**Planned.** Build what the logs show the owner reaching for. The list is in
`docs/BIM_CHAT_USAGE.md` sections 6 ("Asks to BIM itself") and 7 (fixes ranked).
Name each new one a BIMBY, give it a Blueprint in `lib/agents/`, and add it to `/info`.

## Rules for whoever picks this up

- Follow `CLAUDE.md`: update each touched folder's README, date changed sections, label
  unbuilt intent **Planned**.
- Own branch and PR per step. Never push to `main`. The owner merges.
- Never commit `data/`. Paraphrase every example from real logs.
- Re-run only failing tests while fixing. Run the scorecard before and after.
- Update the Status table above when a step changes.
