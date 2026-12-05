# `lib/bim-gate/` — The learned gate, offline

_Last mapped: 2026-12-05_

The learned gate is a small classifier that reads a BIM chat line and says which lane should take it. It learns
from lines the person has labelled. Plan: `docs/BIM_LEARNED_GATE_PLAN.md`. This folder is slices **G0** (the data)
and **G1** (the offline test). Nothing in BIM chat uses it yet; the lane order in `lib/ingest/bim-lanes.ts` still
decides every line.

## Run it

```bash
npm run bim:gate-data
```

```bash
npm run bim:gate-score
```

```bash
npm run bim:gate-replay
```

- `bim:gate-data` reads every labelled line (`data/bim-log-export/real-lines.labelled.jsonl` and
  `data/bim-test-sets/*.jsonl`, not `drafts/`), keeps one row per line, joins what today's lane order did from the
  newest code-only scorecard card that holds it (`data/bim-scorecards/`), prints the counts, and writes
  `data/bim-gate/rows.jsonl`.
- `bim:gate-score` trains on older days and tests on newer ones, twice: the last 20% of days held out, and five
  folds of whole days. It writes `data/bim-gate/<stamp>-score.md`: per lane, today's order, the gate alone, and the
  mixed rule (the gate acts when sure, the order answers otherwise), then the mixed rule at each sureness floor.
  It does this for coarse lanes (`expectedLane`) and chat lanes (`expectedChatLane`), each with and without the
  order's pick as a feature (a preview of G2's bids).

Everything read and written is under gitignored `data/`. Real lines never go into code, tests or docs.

## What G1 found (2026-12-05)

846 lines over 42 days (Sept 22 – Dec 4); 218 have a chat lane, all from Nov 22 on.

| | Lines | Order | Gate alone | Mixed |
|---|---:|---:|---:|---:|
| Coarse lane, last 20% of days held out | 319 | 40% | 40% | **48%** |
| Coarse lane, five day folds | 840 | 44% | 49% | **54%** |
| Chat lane, last 20% of days held out | 105 | 31% | 11% | 26% |
| Chat lane, five day folds | 218 | 38% | 13% | 32% |

Mixed is at take 0.6, gap 0.15, not tuned.

- **Coarse lanes: learning helps.** Mixed beats today's order by 8 points on the held-out days and by 10 over the
  folds, past the plan's 5-point bar. The gate wins most on Brain2 ideas (`meta` 27 → 67 of 98 alone), `ask`,
  `track`, `intake` and `thought`. It loses on plain logs (`log` 51 → 11 alone), which the order handles well, so
  the mixed rule keeps most of them (43).
- **Chat lanes: not yet.** 218 labels over 44 lanes is too few; most lanes have one to five lines, and Brain2
  ideas sit on a few days, so a day fold trains without them. The mixed rule is below the order. Per the plan, the
  chat-lane gate stops here until there are more labels. The nightly loop adds them.
- **The order's pick as a feature** adds 1 to 6 points to the gate alone and little to the mixed rule.

So the next step is a two-level gate: the learned gate picks the coarse kind, and the lanes of that kind keep
their first-come order. That needs a map from each chat lane to its kind. **Planned** in
`docs/BIM_LEARNED_GATE_PLAN.md`.

**Caveats.** Today's order is the current code, which was fixed with some of these lines in view, so the order
column is flattered. The 74 `retest` lines share one made-up time (Dec 1, 4 PM), so they count as one day. Order is
graded by the card's own `laneRight`, the gate by the scorecard's `ACCEPTS`; both use the same near lanes. The
only context is the hour. No setting was tuned.

## Files

| File | Role |
|------|------|
| `features.ts` | `featuresOf(text, ctx)`: words, word pairs, first words, four-letter prefixes, shape (question, money, clock, day word, header, link, length), the hour, and optionally the order's lane. `wordsOf`. Pure |
| `model.ts` | `train`, `predict`, `explain`, `hashName`. Multinomial logistic regression over hashed features (2^15 buckets), seeded, L2. Lanes under `minSeen` (3) examples are left out. Pure |
| `data.ts` | `rowsOf`, `dedupe` (a chat lane wins, then the newer day), `weightOf` (60-day half-life), `splitLastDays`, `dayFolds`, `orderFromCards`, `withOrder`, `countRows`. Pure |
| `score.ts` | `scoreSplit`, `scoreFolds`, `scoreLastDays`, `tally`, `byLane`, `sweep`, `formatTable`, `formatSweep`. Pure |
| `lane-kinds.ts` | G1.5. `LANE_KINDS`: the kinds each chat lane files, or `any` for lanes never skipped (thread owners, readers of every kind, the ladder). `laneAllowed` (a kind and its `ACCEPTS` near kinds), `KIND_PREFIX` and `withKindPrefix` (`brain2:`, `todo:`, `groc:`, `log:`, `plan:`). Pure |
| `two-level.ts` | G1.5. `pickKind`, `twoLevelPlan`: when the gate is sure of the kind, which lanes to offer and what words to send, in `order`, `filter` or `prefix` mode. Pure |
| `gate.test.ts` | CI: features, training and picking, determinism, the committed fixtures as rows, dedupe, decay, day splits, card joins, the mixed rule, the lane map and the two-level plan. Famous-name lines only |
| `gate.live.test.ts` | Opt-in (`BIM_GATE=data`, `score` or `replay`): reads the real sets and cards, writes `data/bim-gate/`. `replay` runs each held-out line through `sendToBim` (code only, the vault copy) three ways |

Script: `scripts/bim-gate.mjs`.

Seams outside this folder (G1.5): `runLanes` in `lib/ingest/bim-lanes.ts` takes an optional `allow`, and a lane it
keeps out is a `skip` with note `gate` on the Trace. `setEvalLaneFilter` in `lib/ingest/bim-chat.ts` sets it for the
next turns; only the replay calls it, so a real turn offers every lane. The vault loader moved to
`lib/bim-scorecard/vault.ts` so the scorecard and the replay share it.
