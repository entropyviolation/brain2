# The learned gate: BIM chat learns which lane a line belongs to

status: partial

_Last mapped: 2026-12-05_

**G0 and G1 are built, offline only** (`lib/bim-gate/`, 2026-12-05). Nothing in BIM chat uses the gate yet. This plan turns the "lanes bid; the merge picks" direction in
`components/Bim/readme/fan-out.md` into slices with files, tests and a ship rule. Read with
`components/Bim/README.md` ("A turn, end to end"), `lib/ingest/bim-lanes.ts`, `lib/bim-scorecard/README.md` and
`lib/verdict-replay/README.md`.

**One named idea: the gate.** Routing is a learning problem. In a mixture-of-experts model a small gating network
reads each input and picks the experts, and it is trained with them. BIM has the experts (69 lanes and their
BIMBIES) but its gate is a hand-written order: the first lane that claims a line takes it. The gate replaces that
order with a small learned judge. Lanes say how sure they are. The gate reads their bids, the line and its context,
and picks. Every correction the person makes is a training example. The scorecard decides whether a new gate ships.

The gate is not a language model. It is a small classifier in TypeScript that trains in under a second, runs on the
device, and can say why it chose. So it is not a BIMBY.

## 1. Why

- **The order is the main limit.** `components/Bim/README.md` calls the fixed first-come order "the routing design's
  main limit". The newer 192-line set (Nov 22 – Dec 5) scores 34% right lane and 33% right chat lane. Some lanes
  almost never win their own lines: `brain2-idea` 0/30, `list-show` 1/8, `kitchen` 1/7, `today` 2/7, `grammar` 2/15.
- **The model is not the main limit.** On the Nov 21 baseline, LLM off scored 44% right lane and LLM on scored 32%.
  A smarter router model only sees the lines that reach the ladder, the last lane.
- **The feedback is already collected and barely used.** Corrections, resends, undos, skips and rejected cards are
  found (`lib/verdict-replay/`), drafted every night (`npm run bim:loop`) and confirmed into sets with an
  `expectedChatLane`. They grade BIM. Nothing trains on them. A route verdict only fires on the exact same words
  (`taughtRoute` in `lib/bim-flow/route-verdicts.ts`), and only the newest six reach the router model as examples.

## 2. What it builds on

| Exists today | Where | What the gate takes from it |
|---|---|---|
| The lane table, in order, with guards | `CHAT_LANES`, `runLanes` in `lib/ingest/bim-lanes.ts` | The label space (lane ids) and the fallback order |
| One `decision` event per lane tried | the turn's Trace | Which lanes would have claimed a line, for features and shadow scoring |
| Code routing with a sure flag | `routeByCode` in `lib/bim-flow/chat-router.ts` | A bid for the ladder's intents |
| Route verdicts | `lib/bim-flow/route-verdicts.ts`, `bimroute-verdicts-v1`, archive kind `route-verdict` | Strong labels |
| Corrections found in the transcript | `findCorrections` in `lib/verdict-replay/find.ts` | "Not this lane" labels from resends, undos, skips, rejects |
| Confirmed line sets | `data/bim-test-sets/*.jsonl`, `loop.jsonl`, `regressions.jsonl` (gitignored) | The main training and test data |
| Committed paraphrased fixtures | `lib/bim-scorecard/fixture.ts`, `fixture-s1.ts` | CI data with no real lines |
| The scorecard and its gate test | `lib/bim-scorecard/replay.ts`, `gate.test.ts`, `gate-baseline.ts` | The ship rule |
| The nightly loop | `scripts/bim-loop.mjs`, 5 AM | Where the gate retrains |
| Asking which reading | `askWhichReading` in `lib/ingest/bim-chat-ladder.ts` | The ask when two lanes are close, and its answer as a label |
| Accept grades | `lib/accept-grade.ts` | Neutral teaches nothing, here too |

## 3. The hard seam: lanes act when they claim

A lane body today does its work and returns its reply in one call (`LaneBody` in `bim-lanes.ts`). Taking the line
and writing are the same step. A gate cannot ask every lane "is this yours?" if asking makes it write.

So each lane gets an optional second function:

```ts
interface Bid {
  lane: ChatLaneId
  sure: number      // 0..1, the lane's own guess
  covers?: number[] // clause indexes, for fan-out later
  why: string       // one short reason, shown on the Trace
}
type LaneClaim<Ctx> = (ctx: Ctx) => Bid | null // pure, no stores written, no model
```

`claim` reads only. `act` is today's body. A lane with no `claim` yet keeps its place in the old order and bids
nothing. The split is done lane by lane, starting with the lanes that miss most on the scorecard. Many lanes
already have a pure test inside their body (`looksLikeFoodLog`, `looksLikeReport`, `routeByCode`), so for them
`claim` is that test, lifted out.

## 4. The gate

### What it reads

| Group | Examples |
|---|---|
| Lane bids | each lane's `sure`, 0 when it did not bid; how many lanes bid |
| The line | length, word count, clause count (`splitClauses`), ends with `?`, starts with a question word, starts with a command verb, has a header (`word:`), has a link, a number, money, a clock time, a day word |
| Words | hashed word and two-word features of the cut line (secrets removed), so no word list is kept in code |
| Context | a question open, a tell open, the last lane, minutes since the last turn, the hour, the chat's name kind (grocery, Brain2, none) |

Hashed words keep the gate general: a weight is learned for a hash bucket, not for a sentence in the code. Planned
later: a local embedding of the line from Ollama. No embedding is used anywhere in Brain2 yet.

### What it is

Multinomial logistic regression over the lane ids, with strong L2. Why this and not something bigger:

- It works with little data. The confirmed sets hold a few hundred chat-lane labels over 69 lanes. Many lanes have
  under ten. Lane bids carry each lane's own knowledge, so the gate mostly learns when to trust which bid.
- It trains in milliseconds, in TypeScript, on the device. No Python, no GPU, no new service.
- It can explain itself. The top weighted features of the chosen lane are the reason on the Trace.
- Its scores can be calibrated, so "sure" means something.

Considered and left for later: nearest neighbours over embeddings (needs an embedding model first); a small tree
ensemble (harder to explain); fine-tuning the 3B router (slow, needs Python, and the router only sees ladder lines).

### How it decides

1. **Fixed rules first, never learned.** The guards in `CHAT_LANES` (`tell-open`, `question-open`, `verb`), a line
   that answers an open card or question, a correction (`tryCorrect` in `lib/ingest/bim-chat-correct-run.ts`), a bare link (always filed), and secrets cut
   before any reader. The gate never sees a line these take.
2. **Sure enough:** the top lane's score is at least `TAKE` and leads the second by at least `GAP`. The gate's lane
   acts.
3. **Close call:** the top two are within `GAP` and both above `ASK`. BIM asks with two keys ("log it" / "add to
   grocery list"). The answer is a strong label. At most one such ask per turn, and none while another question is
   open.
4. **Unsure:** the old first-come order runs, as today.

`TAKE`, `GAP` and `ASK` are tuned on the held-out lines, not guessed. A lane with fewer than `MIN_SEEN` labelled
lines (start at 5) cannot be chosen by the gate; its bid still counts as a feature, and the old order still reaches
it.

## 5. What it learns from

| Signal | Label | Weight |
|---|---|---|
| A confirmed set row with `expectedChatLane` | that lane | 1 |
| "Make it a test line" on the Resends view (`regressions.jsonl`) | that lane | 1 |
| A route verdict ("that was a question", "just log it") | that lane | 1 |
| The answer to the gate's close-call ask | that lane | 1 |
| A proposed loop label not yet confirmed | that lane | 0.3 |
| A resend, undo, skip or rejected card | "not the lane that took it" | 0.5, as a push down on that lane only |
| Accept on a card | that lane | 0.2 |
| Neutral accept | nothing | 0, as in `lib/accept-grade.ts` |
| A turn with no reaction | nothing | 0, so the gate does not teach itself its own mistakes |

Old lines count less: a label's weight halves every 60 days. The person's way of talking changes, and old texts
are rarely relevant to now.

## 6. One shared gate, one small layer per person

Brain2 is for a trusted circle, so the gate cannot be tuned to one life.

- **The base gate** is trained on the committed paraphrased fixtures and on confirmed labels, with hashed features
  only. Its weights are data, saved under `data/`, never in code.
- **Each person's layer** is a small offset on the base: a bias per lane and a few context weights, trained only on
  that person's own labels. It lives in that person's data, like a setting. A new person starts with the base
  alone.
- **Real lines never leave their home.** A person's layer is trained where their data lives. The base retrains
  from labels, and a real line goes into a committed fixture only as a paraphrase with names from the approved
  list (Ada Lovelace, Carl Jung, Marilyn Monroe).

## 7. Learning while it runs

- **Right away:** a strong label (a verdict, an answer to a close-call ask, "Make it a test line") takes one small
  update step on that person's layer, on the device. The next line already uses it. This replaces the exact-words
  shortcut with something that also covers lines worded like it.
- **Each night:** `npm run bim:loop` retrains the base gate on everything confirmed, then scores it (below).
- **The experts learn too.** `lib/skills/` already gives some BIMBIES lessons from the person's reactions. Later,
  the gate can calibrate each lane's `sure` from its record, so a lane that over-claims gets quieter on its own.

## 8. Ship rule

A gate never acts until it has earned it, and a new one never replaces an old one that scores better.

1. **Hold-out by day.** The last 20% of days in every set are never trained on. A random split would put a resend
   and its first send on opposite sides.
2. **Shadow first.** In the app the gate runs on every turn and writes one Trace event, `gate`, with its top three
   lanes, their scores and the reason, but does not act. The scorecard reads it, so each card shows "first-come"
   and "gate" side by side on the same lines.
3. **To start acting:** on held-out lines the gate must beat first-come on chat-lane accuracy by 5 points, with no
   rise in invented writes and no new silent drops (`gate-baseline.ts`). Priority lines that first-come gets right
   must stay right.
4. **To replace a gate:** the new weights must score at least the old on the held-out lines. Otherwise the old ones
   stay and the report says why.
5. **Rollback:** the last five accepted weight files are kept. A switch in the console's MODE row turns the gate
   off, back to the plain order.

## 9. Showing it

The person's favourite part of BIM is seeing how it thought, so the gate shows its work.

- The THOUGHT strip gets a `GATE` lamp. Open, it lists the bids, the gate's top three with scores, and the
  strongest reasons ("has money", "the last lane was kitchen", "kitchen bid 0.7").
- When the gate took a lane the old order would not have, the chip says so: `KITCHEN · gate (order: grammar)`.
- **Show the math** (optional, behind the setting): the score as the typeset softmax formula and a small bar plot
  of the lanes.

## 10. Slices

Each slice is its own branch and PR. The owner merges.

| Slice | What | Done when |
|---|---|---|
| G0 | **Built.** `npm run bim:gate-data`: one row per labelled line (features, label, weight, source, day) from the sets, verdicts and fixtures | The row count per lane is printed, and a committed fixture builds the same rows in CI |
| G1 | **Built.** Offline gate on line and context features only (no bids yet), trained and scored on the held-out days | A printed table: first-come vs gate, per lane. **This answers whether learning helps at all before any lane is changed.** If it does not, stop here and write down why |
| G2 | `claim` split for the six lanes that miss most (`brain2-idea`, `list-show`, `kitchen`, `today`, `keep`, `grammar`); bids join the features | G1's table again, with bids. The six lanes' tests pass unchanged |
| G3 | Shadow mode in the app: the `gate` Trace event and the side-by-side scorecard column | The scorecard prints both columns. The gate writes nothing |
| G4 | The gate acts when sure, asks when close, falls back otherwise; per-person updates on strong labels | The ship rule in §8 passes. The console switch turns it off |
| G5 | Nightly retrain in `bim:loop`, the replace rule, rollback files | A night that would lower the score keeps the old weights and says so in `data/bim-loop/latest.md` |

### What G1 found (2026-12-05)

846 labelled lines over 42 days; 218 with a chat lane. Mixed is the §4 rule at take 0.6, gap 0.15, untuned.

| | Lines | Order | Gate alone | Mixed |
|---|---:|---:|---:|---:|
| Coarse lane, last 20% of days held out | 319 | 40% | 40% | **48%** |
| Coarse lane, five day folds | 840 | 44% | 49% | **54%** |
| Chat lane, last 20% of days held out | 105 | 31% | 11% | 26% |
| Chat lane, five day folds | 218 | 38% | 13% | 32% |

- **Coarse lanes pass the bar.** Mixed beats today's order by 8 points on held-out days and by 10 over folds. The
  order column is flattered: today's code was fixed with some of these lines in view.
- **Chat lanes do not, yet.** 218 labels over 44 lanes is too few. The chat-lane gate waits for the nightly loop to
  add labels, and G1 is re-run as they come.
- **The order's pick as a feature** (a preview of G2) adds little to the mixed rule.

**Why this changes the plan.** The gate is trained on 69 chat lanes in §4, but only the coarse kind (`todo`, `ask`,
`shopping`, …) has enough labels to learn. So a new slice comes before G2:

| Slice | What | Done when |
|---|---|---|
| G1.5 | **Planned.** A two-level gate: the learned gate picks the coarse kind; the lanes of that kind keep their first-come order. Needs a map from each chat lane to its kind beside `CHAT_LANES` | Scored offline like G1, against the scorecard's coarse lane and chat lane |

Details, per-lane tables and caveats: `lib/bim-gate/README.md`.

Later, **Planned**: local embeddings as a feature; the gate picks per clause, so fan-out becomes the normal path
(`fan-out.md`, "Lanes bid; the merge picks"); with LLM on, the gate decides whether the router model is needed at
all, which saves the 3B call on lines it is sure of.

## 11. Files

| File | Role | Status |
|---|---|---|
| `lib/bim-gate/features.ts` | `featuresOf(line, ctx)`: hashed names, pure | Built; lane bids join in G2 |
| `lib/bim-gate/model.ts` | `train`, `predict`, `explain`. Pure, no stores | Built; `update` (one step) **Planned** |
| `lib/bim-gate/data.ts` | Rows from the sets, dedupe, decay, day splits, today's order from cards. Pure | Built; verdicts and corrections as rows **Planned** |
| `lib/bim-gate/score.ts` | Gate vs order vs mixed, per lane, and the sweep | Built |
| `lib/bim-gate/decide.ts` | Fixed rules, `TAKE`/`GAP`/`ASK`, `MIN_SEEN`, fallback | **Planned** |
| `lib/bim-gate/store.ts` | Base weights and the person's layer, the last five kept | **Planned** |
| `lib/bim-gate/gate.test.ts` | Famous-name fixtures: features, training, splits, the mixed rule | Built |
| `scripts/bim-gate.mjs` | `bim:gate-data`, `bim:gate-score`; `bim:gate-train` | Built; train **Planned** |

Edits: `LaneDef` gains `claim?` in `lib/ingest/bim-lanes.ts`; `runLanes` gains a gate step; the scorecard card gains
a gate column (`lib/bim-scorecard/card.ts`).

## 12. Risks

- **It only sees what it chose.** A wrong lane that the person does not correct looks right. No reaction teaches
  nothing (§5), and close calls ask, so the gate gets labels where it is least sure.
- **Labels are noisy.** Loop labels are proposed by a model. They weigh 0.3 until confirmed.
- **Little data, many lanes.** Strong regularization, hashed features, `MIN_SEEN`, and the old order as the
  fallback. G1 measures this before anything is changed.
- **New and renamed lanes.** A new lane has no labels, so it routes by the old order until it has `MIN_SEEN`. A
  renamed id is mapped in `data.ts`, never dropped.
- **A claim that writes.** `claim` is checked in tests to touch no store (the scorecard's `readStores` before and
  after).
- **Two answers for one line.** The gate picks one lane to act. Observe still reads every line after the reply, so
  nothing another lane would have kept is lost.

## 13. Open questions

- Should the close-call ask count against the follow-through ledger's one-question budget?
- Should the base gate train on other people's confirmed labels, or only on paraphrased fixtures? Today the nightly
  loop drafts every user's lines on the owner's Mac.
- Should the person see and reset their own layer in Settings?
