# Meaning: what Brain2 takes from Jung

_Last mapped: 2026-12-05_ · Replaces the Sep 23 implementation plan (JG-1 to JG-10).

Reading notes: [`jungideas.md`](jungideas.md). How this joins the other books:
[`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md).

**Status.** Source notes, not a build queue. Wave 14 in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) stays **do not
start**. Everything below is **Suggested** unless it says **Built**. The product never names the books.

## Why this was rewritten

- The Sep 23 plan built a coincidence scanner with a chance baseline. Jung set that approach aside (see the
  reading notes).
- It locked two slices (JG-9, JG-10) on *The Stages of Life*, which nobody had read. The PDF is still corrupt.
- It carried one person's dream symbols, ritual numbers and ADHD framing into code. Brain2 is for a trusted
  circle now. Those belong in each person's data or settings.
- It added a capture syntax for feelings (`!!`, `!?`, `--`). Brain2 now reads feelings from plain language.
- The friend it planned around has become the geniuses (`docs/GENIUSES.md`).

## The one rule

Brain2 shows what recurs in a person's own words, with the quotes and dates. It never computes whether a
recurrence is "beyond chance", and it never says one thing caused another. The person decides whether it means
anything. An unmarked recurrence stores nothing.

## Where Brain2 already does it (**Built**)

| Idea | Where |
|------|-------|
| Recurrence in your own words | Thought patterns `recurring-intention` (a plan said on two or more earlier days, via `lib/dump-bimby/match.ts`) and `yearning` (`lib/thought-patterns/`) |
| You confirm, the system does not decide | Every thought-pattern read starts `proposed`; Accept confirms, Reject rejects |
| A graph of your words | `lib/text-network/` (words as nodes, nearness as edges) and `lib/memory-graph/` |
| Affect, read from plain language | Follow-through feelings: excitement, resistance and importance before; satisfaction after (`lib/follow-through/`). The Overcome BIMBY logs resistance |
| Ask sideways when stuck | The Reframe BIMBY (`lib/reframe-bimby/`) and the Overcome BIMBY's tactics (`lib/overcome-bimby/`) |
| Dreams are kept as the person's own | A dream line files as a log (`lib/bim-scorecard/README.md` counts it a near lane) |
| Problems are worked at, not solved | Genius keepers: an operation keeper argues for rhythm, not a finish line (`docs/GENIUSES.md`) |
| Not a score | Life design: "a compass, never a score" (`lib/life-design/README.md`) |

## What to try next (**Suggested**)

### M1. "Said on 5 days since Nov 3"

When a phrase, plan or wish recurs across days, BIM can show it with each quote and its date. The person marks it
**matters** or **not**. Nothing is stored for an unmarked one. No expected-by-chance number.

Seam: `recurring-intention` already finds the repeats. `lib/text-network/` can find recurring words across
rooms: a dream log, a stream line and an Inbox line on one date. Show it as a list of quotes, in the evidence
style of the BIM trace.

Done when a fixture vault with one phrase on five days shows the five quotes and dates, and an unmarked
recurrence leaves no record.

### M2. "Yesterday was unusual: what was different?"

One optional question in the Recap BIMBY (`lib/recap-bimby/`) when a day sits far outside the person's own
spread: much more or less tracked time, many more `dropped` steps, a feeling scale at its extreme. "Unusual" is
computed from that person's past days, never from a fixed number. Skip moves on and keeps nothing.

This is the useful part of Jung's point that statistics hide the exception. The exception is shown, not
averaged away.

Done when a fixture with one outlier day asks once, an ordinary day asks nothing, and skip writes nothing.

### M3. "Is this goal still yours?"

From *Stages* (unchecked): a goal set in one period can stop fitting the next. When a goal has had no step,
mention or confirmation for a long window, its keeper may ask once whether to keep it, change it, or let it go.
The window is a setting. Letting go keeps the goal in history and costs nothing.

Seam: genius keepers (`lib/geniuses/keeper.ts`) and goals. No seasons, no ages, no year-end ritual.

### M4. Dreams stay the dreamer's

A dream line is a log in the person's words. M1 can show a dream word that recurs. Brain2 ships no symbol list
and no interpretation. If a person wants their own symbol notes, that is a list they make.

## Test it on the data first

- Do `recurring-intention` lines end `done` or `dropped` more often than one-off intentions? Read the
  follow-through ledger. This tells whether a recurrence is worth showing, or only worth hearing.
- Do `yearning` lines get acted on more or less than plain plans?
- How often does a day count as unusual by the person's own spread? If it is most days, M2 is noise.

## What not to build

- A coincidence scanner with a chance baseline (old JG-1).
- A Meaning group in Data and a Coincidence Log (old JG-2). Use M1 inside chat.
- A capture syntax for affect (old JG-5).
- A built-in dream symbol dictionary or a symbol "mission" for the friend (old JG-6, JG-8).
- Named life seasons or required year-review prompts (old JG-9, JG-10). Calendar quarters in `lib/seasons.ts`
  stay a plain period and are not this.

## Old slice ids

| Id | Sep 23 name | Now |
|----|-------------|-----|
| JG-1 | Coincidence scanner | Dropped. Replaced by M1 |
| JG-2 | Meaning group and Coincidence Log | Dropped. M1 in chat |
| JG-3 | Named outliers | M2 |
| JG-4 | Exception interview | M2, one optional question |
| JG-5 | Affect on capture | Shipped differently: feelings read from plain language |
| JG-6 | Dream items and symbols | M4. No symbol list in code |
| JG-7 | Ask sideways | Shipped as the Reframe and Overcome BIMBIES |
| JG-8 | Friend interest and a symbol mission | Dropped. The friend became the geniuses |
| JG-9 | Life seasons | Dropped. See M3 |
| JG-10 | Afternoon questions | Dropped as a required ritual. See M3 |
