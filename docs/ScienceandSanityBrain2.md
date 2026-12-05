# Map: Korzybski and Brain2

_Last mapped: 2026-12-05_ · Replaces the Sep 23 essay of the same name.

Source: Alfred Korzybski, *Science and Sanity* (1933). How this joins the other books:
[`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md).

**Status.** Source notes, not a build queue. Wave 13 in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) stays **do not
start**. Everything below is **Suggested** unless it says **Built**. The product never names the book.

## Why this was rewritten

- The Sep 23 essay was written for a desktop planner with a Data studio and no runtime model. Brain2 is now
  chat-first. BIM runs with the LLM on by default, about 50 BIMBIES have shipped, and Brain2 is for a trusted
  circle, not one person.
- It misread the Structural Differential, the center of the book. It filed "raw source" records under the event
  level. That is the confusion of orders the book warns against.
- Several slices blocked the person (a review that "refuses to open" a step) or banned words. House rule: rules
  suggest and never block.
- Much of what it proposed now ships in a better form, from the person's own lines (table below).

## What the book says

Short, paraphrased, in the book's own terms.

1. **A map is not the territory.** It does not cover all of the territory. It can be a map of itself, and maps
   of maps go on without end. Every record is a map.
2. **Abstraction happens in orders.** The Structural Differential draws them:
   - the **event**: the process level. What science infers is going on. Endless characteristics.
   - the **object**: what a nervous system abstracts from the event. It is lived, and it cannot be spoken.
     Korzybski calls this "silence on the objective level".
   - the **label**: a description in words.
   - **higher labels**: inferences, then inferences about inferences, without end.
   - Loose strings hang at each level for the characteristics left out.
3. **Identification** is the confusion of orders: treating a word as the thing, or an inference as a
   description. The "is" of identity ("I am lazy") is its common form.
4. **Extensional devices** keep orders apart: indexes (thing₁, thing₂), dates (thing₁₉₂₀), "etc." against
   allness, quotes, and hyphens. An **extensional** orientation goes to facts first and words second. An
   **intensional** one goes from words and definitions.
5. **Consciousness of abstracting** includes a delay. Pause before a reaction, so the evaluation is not a reflex.
6. **Multiordinal terms** (yes, true, fact, love) change meaning with the order they are used at.
7. **Time-binding** is Korzybski's definition of being human: each generation can start from what earlier
   people learned. It is about passing knowledge between people, not a note to yourself.
8. **Infinite-valued** thinking replaces either/or with degrees and probabilities. It is an orientation to
   evaluation, not a finer input control.

### What the Sep 23 essay got wrong

- **No record is at the event or object level.** An ActivityWatch window event is a program's label of a
  process. A typed line is a person's label of a lived moment. Everything in the vault is at the label level or
  above. The four provenance names (observed, recorded, derived, inferred) are fine as provenance. They are not
  levels of the Differential, and no screen may call a record "the event".
- **A word ban is intensional.** The essay's lint failed on "always" and "never". That reacts to vocabulary.
  Korzybski's remedy for allness was to add "etc." and to check the claim against the facts. "I have never been
  to Lima" is a fine sentence. "I never finish anything" is worth answering with a count.
- **A 0–100 slider is a finer label,** not infinite-valued thinking. Graded completion may be worth building
  for its own reasons. It is not this book.
- **Time-binding is between people.** In Brain2 it fits the trusted circle (below), not a weekly self-handoff.

## Where Brain2 already does it (**Built**)

| Idea | Where |
|------|-------|
| A blank is not a zero | Follow-through scales: "a blank is unknown, never zero" (`lib/follow-through/README.md`) |
| Mark what was not observed | `FieldEstimate` (`kind`, `basis`, `generatedAt`) in `lib/estimated-values.ts`. Every agent write carries `generatedBy` |
| Index and date every claim | Follow-through findings name their count and days, and say "not enough yet" under `MIN_CASES` (`lib/follow-through/learn.ts`) |
| Description before inference | Follow-through's four records: intention, feeling before, action, feeling after. The model only pairs; code computes `done` or `late` |
| Delay before evaluation | Stream BIMBY: nothing is filed until Accept (`lib/stream-bimby/README.md`). Records start `proposed` |
| Check words against facts | Thought patterns are read from your words, proposed, and confirmed by you. "An observation, never a diagnosis" (`lib/thought-patterns/README.md`) |
| Show what the map was made from | The Trace (`lib/agents/trace.ts`) and the BIM evidence UI: what the model read and which sources it used |
| A map can be wrong, and that is data | `lib/verdict-replay/` turns the person's corrections into test cases. `lib/bim-scorecard/` replays labeled lines |

## What to try next (**Suggested**)

Each starts from the person's own data. Measure first, then build.

### K1. Said, counted, or guessed

Every sentence a BIMBY says back carries one of three marks:

- **said**: the person's own words, quoted, with the date they were written;
- **counted**: code computed it from records. It names n and the date range;
- **guessed**: a model wrote it.

This is the useful part of the old GS-1 and GS-2. It extends the Trace and evidence UI. The finding shape already
exists in `lib/follow-through/learn.ts`. Lift it into a shared helper when a second caller needs it: Stats, Report
and Recap BIMBIES are the first candidates.

Done when the Recap, Stats and Report BIMBIES mark each sentence, and a test fails if a counted sentence has no
n or no range.

Never: present a thin window as a finding. Never mark a typed value as guessed.

### K2. Answer allness with a count

When a line makes an all-or-nothing claim about the person's own behavior ("I never finish", "I always skip the
gym") and the vault holds a countable record of it, BIM may add the dated count: "Gym done 6 of the last 21 days,
last on Nov 30." Offer, never correct. The person's sentence stays as written.

Measure first: how many such lines have a countable record at all? Read `brain2-thought-patterns` and the
follow-through ledger. If few do, this is not worth a lane.

Seam: `lib/thought-patterns/patterns.ts` gets an `allness` pattern; the count comes from the K1 helper.

Never: lint the person's writing, block a save, or rewrite a sentence.

### K3. Say what the record left out

The Differential's loose strings, as one line. A recap or day log ends with what it did not cover: hours with no
record, sources it did not read, and proposed records not yet confirmed. Follow-through already reports the
last. Done when the Recap BIMBY says what it did not read.

### K4. Dated beliefs

A belief the person states keeps its earlier wordings, dated, with what supported each. This is the old GS-10,
smaller. It is the `formulation` type that `docs/KNOWLEDGE_GRAPH_PLAN.md` still waits on, built on
`lib/belief-strength.ts` and the append-only `lib/item-activity.ts`. No required review step.

### K5. Time-binding across the trusted circle

What one person teaches Brain2 should help the next person, as structure, never as their life. A correction in
`lib/verdict-replay/` becomes a rule only when the rule names a class of line. Its golden test is rewritten in
demo fiction with names from the approved list. Item types, list shapes and BIMBY rules travel. Lines, places
and numbers from one life stay in that person's data.

Done when a rule learned from one person's corrections passes a fiction fixture, and no shipped test holds a
real line.

## Test it on the data first

- Do lines read as `should` end `dropped` more often in follow-through than lines without it? If yes, that is a
  provable signal worth a gentle reply. If no, drop the idea.
- Do counted sentences get fewer corrections in `lib/verdict-replay/` than guessed ones? That would make K1
  worth its cost.

## What not to build

- A Structural Differential screen. The diagram is a teaching aid, and the product does not teach the book.
  Its useful parts are K1 and K3.
- A lint over the person's own writing.
- Any step that refuses to open until another is done.
- Win95 furniture or an amber chip. Screens follow [`DESIGN_STYLE.md`](DESIGN_STYLE.md) and
  [`MOBILE_STYLE.md`](MOBILE_STYLE.md).

## Old slice ids

Other docs cite these. This is what each one means now.

| Id | Sep 23 name | Now |
|----|-------------|-----|
| GS-1 | One order on every derived value | Folded into K1. `FieldEstimate` keeps its kinds. Provenance names stay; they are not Differential levels |
| GS-2 | Extensional sentences | Shape shipped in `lib/follow-through/learn.ts`. K1 reuses it |
| GS-3 | Extensional judgment copy | Word lint dropped. Copy rule kept: describe the event and its date, never what the person is |
| GS-4 | Extensional check | Narrowed to K2: an offered count in BIM, no editor gutter |
| GS-5 | Description, then inference | Shipped for the stream as follow-through's four records. The blocking review step is dropped. The `formulation` type lives on as K4 |
| GS-6 | Time-binding handoff | Re-read as K5, between people. A week's "start from here" line may still go in the Week Log BIMBY, as an offer |
| GS-7 | Structural Differential | Screen dropped. See K1 and K3 |
| GS-8 | Ladders for every label | Not from this book. Owned by [`COUNTS_AS.md`](COUNTS_AS.md) |
| GS-9 | Graded completion by default | Not from this book. Owned by Completion (`lib/completion-tiers.ts`) |
| GS-10 | Dated formulations | K4 |

## Source notes

Paraphrased. No long quotes. The book's terms are used only in this doc and in code comments, never on a screen.
