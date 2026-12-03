# `lib/swarm-vote/` — The swarm vote

_Last mapped: 2026-12-01_

A reusable shape for any **BIMBY** with a closed tool list: ask several small models the same line, each returns a
**ranked list** of tools, and code merges the rankings. The swarm picks what to show and never writes. Plan and
research: [`docs/BIMBY_IDEAS.md`](../../docs/BIMBY_IDEAS.md) §1. Lab: `/lab/swarm-vote`
(`components/Lab/SwarmVote/`), which votes at any **vote point** using installed Ollama models.

## What is built

- **Ballots.** `cleanBallot` drops anything off the closed list and repeats. A voter carries a `family` and an
  optional `weight` (default 1; weighting is an experiment, not a default).
- **Tally.** `tally` merges by Borda count. It also reports `agreement` (share of voters whose first pick won),
  `margin` (winner over runner-up) and `families`. `verdict` is `clear` (go to the plan), `split` (reword and keys)
  or `empty` (ask the person). `survivors` are the actions listed by at least half the voters.
- **Run.** `runSwarm` calls all voters in parallel with one ranking schema. A hard `timeoutMs` votes with whoever
  answered; a voter that throws is dropped and named in `missed`. `stopEarly` ends the wait when the first-place lead
  is larger than the ballots still out (`earlyStop`).

- **Reword.** `rewordSplit` runs only on a `split` verdict: one mid-model call turns the surviving actions into one
  imperative sentence each (`cleanKeys` keeps only listed actions, one per action; a missing one falls back to the
  action name, as does a thrown call or no model). The lab shows each as a key; a click puts the sentence back in the
  line box, so a pick is an ordinary new line through the code grammar. `clear` and `empty` return no keys.
- **Replay bench.** `collect` asks live voters once per labelled `Case` and keeps the ballots; `sweep` (pure) replays
  them at 1, 3, 5, 10, 20 voters, either `copies` (in answer order) or `mixed` (round-robin across families), and reports
  Borda accuracy, plurality accuracy, how often the vote was `clear`, and how often a `clear` vote was right. Labelled
  lines live with each vote point (`points.ts`; the Lists lines are `lib/agents/bench-cases.ts`).

- **Vote points.** `points.ts`: `VOTE_POINTS` lists each closed-list decision the lab can vote at, with its intro
  prompt, its choices and labelled lines. Built: the Lists BIMBY tool, and the BIM chat lane (`CHAT_LANES`, cases
  taken from the reasons beside each lane). Since 2026-12-01 also `split-or-whole`, `ask-or-file` and `same-person`, with lines from
  `lib/bim-line-checks/sets.ts` (S2, S3, S5). `pointSystem` builds the voters' prompt from the choices still switched
  on. `parseCustom` reads a point written by hand (`name: what it means`, `line => choice`). A new point is one row.
  No point votes in the real flow yet; the lab is where it is tried.
- **Live ballots.** `runSwarm` takes `onBallot`, called as each ballot lands. `sweep` takes the tally rule, so the
  lab re-scores a recorded bench when the rule moves.

## The lab

_2026-12-01:_ Redesigned as one opaque instrument. Left rail, numbered: 01 vote point, 02 closed list (switch any
choice off), 03 voters (count and weight per model; embedding models left out), 04 run (vary phrasing, stop early,
reword, timeout), 05 verdict rule (agreement and margin sliders). Tabs: **One line** (voters light up as ballots
land; verdict plate with match or miss against an expected choice; meters with the rule drawn on; standings bars;
ballot grid; "Show the math"), **Bench** (labelled lines, progress, stop, sweep table, per-line result) and
**History** (this visit's runs). Moving the rule re-tallies on screen with no new model calls. The result shows as soon as the
ballots close; on a split the keys join it when the reword model answers (04 picks that model). Settings are kept in
`localStorage` (`swarm-vote-lab-v2`). Buttons carry `data-no95` so the app's Win95 button skin stays off them. Esc goes back to `/lab/agents` (a focused field lets go first); ⌘↵ votes.

_2026-12-01:_ Every vote and every bench is also stored (`lib/test-runs/`, archive kind `test-run`), so runs outlive the
visit: a vote keeps the line, expected action, voter ids, every ballot (ranking and ms), the missed voters, the tally and
the reword keys; a bench keeps the ballots per labelled line, the full swarm's verdict per line and the sweep rows.
**History** still shows this visit; every stored run is at `/lab/tests` (sources Swarm vote and Swarm bench).

## Why

Sampling many answers and voting raises accuracy; agreement tracks correctness; errors within one model family are
correlated, so mixed voters beat copies; open-ended text gains little. See the table in `BIMBY_IDEAS.md` §1 for
sources and what each changed here.

## Planned

Feeding the bench from the person's recorded lines and their picks (the pairs in §1 step 5); the skip-reword rule
tuned on the bench; logprob confidence (§2); slot-by-slot voting; a Blueprint stage
for the Lists BIMBY and the Plan BIMBY once they pick tools with a model.

## Files

- `types.ts`: `Voter`, `Ballot`, `Standing`, `Tally`.
- `tally.ts`: `cleanBallot`, `tally`, `survivors`, `earlyStop`.
- `run.ts`: `runSwarm`, `rankingSchema`.
- `reword.ts`: `rewordSplit`, `cleanKeys`, `rewordSchema`.
- `bench.ts`: `collect`, `subset`, `sweep`.
- `points.ts`: `VOTE_POINTS`, `pointSystem`, `parseCustom`.
- `swarm-vote.test.ts`.
