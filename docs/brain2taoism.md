# Grain: Taoism and Brain2

_Last mapped: 2026-12-05_ · Replaces the Sep 23 "Brain2 and the Source Text: Parallels, Features, and Changes".

Source: Eva Wong, *Taoism: An Essential Guide* (Shambhala, 2011). It is not in `litrefs/`, so chapter numbers
below are carried from the Sep 23 essay and were not rechecked. The *Tao-te ching* lines are cited by chapter.
How this joins the other books: [`MAP_LOOP_MEANING.md`](MAP_LOOP_MEANING.md).

**Status.** Source notes, not a build queue. Everything below is **Suggested** unless it says **Built**. The
product never names the book.

## Why this was rewritten

- It opened with "the Tao is the Item". That inverts the first chapter of the *Tao-te ching*, which Wong quotes:
  the Tao that can be told is not the constant Tao, and the name that can be named is not the constant name. An
  Item is a named, typed, captured thing. Brain2 lives entirely on the named side.
- Most of its 60 parallels matched surface details, not ideas: the Kitchen Lord as the Day Log, talismans as BIM
  verbs, "masters of the formulae" as spreadsheet formulas, and the Five Animal exercises, which are a qigong
  practice, as friend personalities. A match of words is not a design reason.
- Its best idea, wu-wei, argues against most of the features it proposed: tubes that dim, an almanac, a 49-day
  recovery queue, a twice-yearly ledger.
- It hard-coded one person's ritual dates and numbers (the 1st and 15th, 49 days, lead days). Brain2 is for a
  trusted circle now. Those go in a person's settings or data.

## What the book says

Wong's book has three parts:

- **History** (ch. 1–6): shamanic roots, the philosophers Lao-tzu and Chuang-tzu, and the later schools up to the
  Complete Reality synthesis.
- **Systems** (ch. 7–11), five ways: Power (magical), Seeing (divination), Devotion (ceremonial), Transformation
  (internal alchemy), Right Action (action and karma).
- **Practices** (ch. 12–14): meditation, body cultivation, purification and talismans.

The ideas that bear on software:

1. **The nameless and the named** (*Tao-te ching* 1). What can be named is not the whole. A record is a name for a
   part of a life. This is the same point Korzybski makes with "the map is not the territory".
2. **Wu-wei.** Not doing nothing: acting without forcing, along the grain of things. Chuang-tzu's cook Ting cuts
   an ox along its joints, so his knife never dulls.
3. **Emptiness is useful** (*Tao-te ching* 11). The hub's empty center makes the wheel work; the hollow makes the
   pot.
4. **Knowing enough** (*Tao-te ching* 44, 46). Knowing when to stop keeps one from harm.
5. **Soft over hard** (*Tao-te ching* 76, 78). What yields lasts; what is rigid breaks.
6. **Return** (*Tao-te ching* 16, 40). Things move in cycles and come back to their root.
7. **Ledgers of merit** (Right Action, ch. 11). Action-and-Karma Taoism keeps moral accounts: every deed meets a
   response, and repentance counts when its promise is kept. Chuang-tzu, from inside the same tradition, mocks
   that kind of bookkeeping. Both views matter for a points system.

## Where Brain2 already does it (**Built**)

| Idea | Where |
|------|-------|
| File along the grain | The Stream BIMBY reads a whole day of plain lines into filings; the person writes the way they write (`lib/stream-bimby/`). Filing, Yield and Context BIMBIES file quietly |
| The empty is honest | "A blank is unknown, never zero" in follow-through |
| Soft over hard | House rule: type rules suggest and never block a save |
| Return, not finish | Genius operation keepers argue for rhythm; a quiet week is news, not failure (`docs/GENIUSES.md`) |
| Not a score | Life design: "a compass, never a score" |
| A rite the person asked for | `lib/star-lord.ts`: three reflection rites on the new moon, the full moon and the birthday, in the wording the person chose |

## What to try next (**Suggested**)

### T1. No sorting step

A new BIMBY never asks the person to file, tag or pick a type before saving. A raw line stays a line until
something needs it. A question is asked only when the answer changes what is written.

Measure first: in `lib/verdict-replay/`, how often does "skip" or "skip all" follow a question card, against a
card that only proposes? If questions get skipped far more, cut them.

### T2. Enough

A genius goes quiet when its area is holding. The Coach BIMBY sends no brief on a day with nothing new. This is
the same rule as "one voice per topic per day" in [`cyberneticsbrain2.md`](cyberneticsbrain2.md) (L4).

### T3. A ledger without shame

If points stay, they stay the person's own game: opt in, earn only, no deductions, and no ranking of people in
the circle. A missed item may carry a repair the person promises, which counts when it is kept. That is the one
part of the old "hearth ledger" worth keeping, and it needs no twice-yearly report.

### T4. Rites are settings, not defaults

`lib/star-lord.ts` exists because one person asked for that wording. Under the trusted-circle rule, a rite like
it is an option a person turns on, with their own words and dates. It is not on for a new person by default.
No celestial costume on screen ([`DESIGN_STYLE.md`](DESIGN_STYLE.md)).

## What not to build

The Sep 23 essay's five features and five changes, and why:

| Sep 23 proposal | Why not |
|-----------------|---------|
| Reserves: three tubes that dim when energy leaks | Ching, ch'i and shen are internal-alchemy terms, not screen-time minutes. A dimming gauge is a score |
| Almanac with prep lead days | One person's calendar. Belongs in their data |
| Gates: where the flow stops | Covered by follow-through verdicts and the Overcome BIMBY |
| Hearth ledger, reported twice a year | Kept only as T3's repair |
| Foundations: staged habits | A habits question, not this book. Owned by Habits |
| Habit lights dim gradually | Owned by Habits and `DESIGN_STYLE.md` |
| Missed Opportunities as a 49-day recovery queue | A fixed ritual number in code |
| Points earned back through repair | T3 |
| The friend keeps the Star Lords' calendar and the Five Animals | The friend became the geniuses. The Five Animals are exercises |
| Nudges with two heats that step back | T2, and L4 in the Wiener doc |

## Source notes

Paraphrased. No long quotes. Taoist terms stay in docs and code comments, never on a screen, except in a rite a
person chose for themselves.
