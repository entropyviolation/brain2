# Loop: Wiener and Brain2

_Last mapped: 2026-12-05_ · Replaces the Sep 23 essay of the same name (72 KB, past the split limit).

Source: Norbert Wiener, *Cybernetics* (MIT Press, 2nd ed., 1961). Page numbers are the book's printed ones. How
this joins the other books: [`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md).

**Status.** Source notes, not a build queue. Wave 15 in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) stays **do not
start**. Everything below is **Suggested** unless it says **Built**. The product never names the book.

## Why this was rewritten

The Sep 23 essay read the book well. Its telltale, hunting, compensator and checker-machine readings hold. But
Parts 1 to 3 steered a desktop planner with a person at the wheel. Its own Part 4 said the agents are now the
effectors, and still left Parts 1 to 3 locked. This version starts from Part 4. Brain2 is chat-first now, BIM
runs a model by default, and the BIMBIES propose and write. They are what needs steering.

Two old slices were shaky and are dropped (see the id table):

- **CY-11** fed a 3-day mood "tone" into task priority. That is high gain on a fast, noisy signal. It is the
  hunting the book warns about.
- **CY-7** counted "bits" of order made. A clarification is 1 bit only when both answers were equally likely.
  In practice it was a points ledger with a physics name.

## What the book says

1. **Purpose is circular** (pp. 6–8). An effector acts, a receptor senses how far it missed, and the miss is the
   next input. Wiener named the field after the Greek word for steersman.
2. **Too much gain hunts** (ch. IV). A loop that corrects too hard overshoots, then overshoots back. Purpose
   tremor in a damaged cerebellum is his example. Damping and delay matter as much as direction.
3. **The telltale** reports to the operator what the machine actually did, not what it was told.
4. **Information is a choice** (pp. 10, 61–62). Its unit is one decision between two equally likely
   alternatives. Information is the negative of entropy.
5. **Processing cannot add information** (p. 65). A reword or a summary can only lose some, on average.
   **Independent sources add** (pp. 63–64); copies of one source are one vote.
6. **Binary choices are cheap** (pp. 116–118). Telling many things apart on one scale costs far more than a
   chain of yes/no choices. **Keep the human at the ends** of a chain (p. 118). The human is its slowest link.
7. **Homeostasis.** Slow feedbacks keep a body within a band, not at a point. Inside the band nothing needs to
   happen.
8. **The checker-playing machine** (pp. 171–173) learns at a second order. It reviews its record of games and
   changes its own policy. A rigid machine repeats the same wrong move, so whatever fools it once fools it every
   time (p. 172).
9. **Literal-minded machines** (pp. 175–176). A machine does what it was told, not what was meant. A person can
   switch it off only if they learn of the danger in time.

## The agents are the effectors

Brain2's loop today:

- **Receptors:** the stream (BIM chat, phone notes, Telegram), Tracking, Screen Time, Health.
- **Memory:** the vault and the ledgers.
- **Effectors:** BIM and the BIMBIES. They file, propose, remind and coach. The Coach BIMBY texts on Telegram,
  and the geniuses argue for their areas.
- **Governor:** the person. Accept writes; Reject teaches.

The question is not "does the person's day steer?" It is "do the agents steer, and who steers them?"

## Where Brain2 already does it (**Built**)

| Idea | Where |
|------|-------|
| The person governs | Agents propose; Accept writes. Stream BIMBY files nothing until Accept. `lib/bim-flow/accept.ts`. Every write carries `generatedBy` |
| Telltale | `lib/lists-helper/guard.ts`: `refusal()` before a write, `verification()` after, and a journal to put values back |
| Miss as next input, at the plan level | Follow-through verdicts per step: `done`, `late`, `displaced`, `dropped`, `open`, and `unplanned` actions (`lib/follow-through/`) |
| Memory of rejection, in one place | A rejected follow-through link is never proposed again for that step (`Step.refused`) |
| Error-driven ladder | `escalate()` in `lib/bim-flow/crew.ts` climbs to a bigger model when an answer is unsure, off its options, or fails its schema |
| Binary gates | BIM's yes/no gate graph (`lib/bim-flow/`). Code-first lanes before any model (`lib/ingest/bim-lanes.ts`) |
| A record of every run | The Trace (`lib/agents/trace.ts`, built 2026-11-11). The Sep 23 essay said it did not exist |
| Second-order learning | `lib/skills/`: `learn.ts` records reactions, `evolve.ts` finds weak categories, `distill.ts` proposes lessons, and a person makes one active |
| The known record, not a perfect opponent | `lib/verdict-replay/` turns corrections into test cases. `lib/bim-scorecard/` replays labeled lines through the real chat turn |
| Rhythm, not a finish line | Genius keepers: an operation keeper argues for rhythm, and "a quiet week is news to it, not a failure" (`docs/GENIUSES.md`) |

## What to try next (**Suggested**)

Each item names its seam and how it is measured. Thresholds are settings or are learned from the person's data.
None is a fixed number from one life.

### L1. Do not re-propose what was rejected twice

Hunting in an agent is a re-proposal. After two rejections of the same plan (same tool, same targets), the
agent does not offer it a third time as is. It shrinks it, asks one question, or stays quiet. `Step.refused`
already does this for one kind of proposal. Generalize it to the suggestion verdicts
(`lib/bim-flow/suggestion-verdicts.ts`) and each BIMBY's propose path.

Measure first: how often does verdict-replay find the same card rejected twice?

Done when a test shows a plan rejected twice is not offered again unchanged, and an accept resets the memory.

### L2. Credit a lesson only after it survives

An accept can reward a persuasive proposal. `lib/skills/learn.ts` should credit a skill's `wins` only after the
change has lasted N days with no undo. A quick undo records a late failure. Also learn from the person's own move:
when they do by hand what a BIMBY could have done, that is an experience with the better move attached (p. 172).

Done when a change undone inside the window is not credited.

### L3. Agreement per gate

For each gate, record whether the code-first answer and the model answer agreed, with n. High agreement says the
model call may not be needed there. Low agreement says the code rule misses a case. Seam:
`lib/bim-flow/run-history.ts` and the Trace, shown in the Agent Lab. A measurement, never a switch.

### L4. One voice per topic per day

Several effectors can push on one miss: the Coach BIMBY's brief, a genius visit, a BIM nudge, a Telegram
reminder. Together they are high gain. Keep one shared "spoke today" record keyed by topic (an item, a goal, an
area). The first voice speaks; the rest stay quiet that day.

Measure first: count days where two or more agents raised the same item.

### L5. Bands for the agent layer

Each BIMBY gets a band on its own health: rejection rate, undo rate, model calls per day. Inside the band,
nothing shows. Outside it, one line in the Agent Lab, not in the app. A good main number is **autonomy**
(p. 158): lines resolved with no question, no escalation, and no undo, over all lines.

### L6. Decide on the raw evidence, summarize last

By p. 65 a summary can only lose information. A BIMBY should decide on the source lines and summarize after.
Audit chat-memory compression and any step that hands prose to the next step. Typed plans pass between stages;
free text goes only to the person, at the ends of the chain.

### L7. Disagreeing receptors

Where two sources report the same fact (a typed bedtime and a tracked one, Screen Time and a typed block), keep
the current winner and show both when they differ beyond a tolerance. This is the old CY-9. It extends the
evidence UI: the person sees that the map has two readings.

### L8. No runaway between modules

Two workflows that trigger each other are positive feedback. The old CY-10 rule still holds and is still
unbuilt: a workflow needs an intent, a dry run, a rate limit, and an undoable log. Two workflows that both write
habits, points or Tracking cannot trigger each other. See [`MODULE_PLATFORM.md`](MODULE_PLATFORM.md), sixth law.

## What not to build

- Mood or "tone" as a priority weight (old CY-11). If mood ever enters a loop, it is slow, low gain, shown and
  undoable.
- A bit counter for tidying (old CY-7).
- An automatic weight fit on a planner the person does not steer by (old CY-6). Revisit only if the data shows
  the order matters.
- A control diagram on a screen.

## Old slice ids

| Id | Sep 23 name | Now |
|----|-------------|-----|
| CY-1 | The gap | Follow-through verdicts are the plan-level gap for the stream. No `lib/error-signal.ts`. Build one shared type only when a second consumer needs it |
| CY-2 | Bands | Idea kept: a band, not a point, and quiet inside it. Lives on in genius keepers and L5. The Home widget and Data view are not planned |
| CY-3 | Reports | Shipped as follow-through verdicts. The timed check-in when a block ends is **Planned** in `lib/follow-through/README.md` |
| CY-4 | Ease | L1, plus the Overcome BIMBY's smaller-step tactics |
| CY-5 | Likely | Optional. Usual durations stay estimates (`lib/estimated-values.ts`). Never overwrite a typed estimate |
| CY-6 | Weights | Dropped for now |
| CY-7 | Order | Dropped |
| CY-8 | Gates | Spectrum view stays as is. BIM's binary gates are the real application (pp. 116–118) |
| CY-9 | Split | L7 |
| CY-10 | Pause | L8. Still specified, not built |
| CY-11 | Tone | Dropped |
| CY-12 | Proposal gap | Measured through verdict-replay and the scorecard. No new type |
| CY-13 | Verdicts teach | L2. `lib/verdict-replay/` now exists; wiring rejected BIM suggestions into `lib/skills/` is still open |
| CY-14 | Ease for agents | L1 |
| CY-15 | Variety count | L3 |
| CY-16 | Agent bands | L5 |

## Source notes

The book is paraphrased and cited by page. Chapters II, VII and X were not read for either version.
