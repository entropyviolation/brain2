# Map, loop, meaning, grain

_Last mapped: 2026-12-05_ · Replaces the Sep 23 brief.

Four books, read as rules for BIM and the BIMBIES. This page is the short version. Each book has its own doc.
None of them is a build queue: Waves 13–15 in [`PLAN_OF_ACTION.md`](PLAN_OF_ACTION.md) stay **do not start**.
The product never names the books.

| Rule | Book | Doc |
|------|------|-----|
| **Map:** every reply says what it read and how sure it is | Korzybski, *Science and Sanity* | [`ScienceandSanityBrain2.md`](ScienceandSanityBrain2.md) |
| **Loop:** the agents are the effectors; steer them gently | Wiener, *Cybernetics* | [`cyberneticsbrain2.md`](cyberneticsbrain2.md) |
| **Meaning:** show what recurs in the person's words; they decide if it matters | Jung, *Synchronicity* and *The Stages of Life* | [`JungBrain2.md`](JungBrain2.md), notes in [`jungideas.md`](jungideas.md) |
| **Grain:** never make the person file anything | Wong, *Taoism: An Essential Guide* | [`brain2taoism.md`](brain2taoism.md) |

## What changed since Sep 23

The Sep 23 docs pictured a desktop planner with no runtime model. Since then Brain2 became chat-first. BIM runs a
model by default, about 50 BIMBIES shipped, the stream-of-thought capture flow landed, there is an iPhone app,
the friend became the geniuses, and Brain2 is for a trusted circle. Each doc now starts from that app.

The method also flipped. The old docs went from book to parallels to features. Brain2's method starts from the
person's own lines and corrections and looks for a signal it can prove (`lib/verdict-replay/`,
`lib/bim-scorecard/`, `lib/follow-through/learn.ts`). A book idea earns a lane only when the data backs it.

## The rules, one line each

1. **Said, counted, or guessed.** Each sentence a BIMBY says back is the person's quote, a count with n and
   dates, or a model's guess, and it says which. "Not enough yet" below the floor. Extends the Trace and evidence
   UI.
2. **Say what was left out.** A recap names the hours, sources and unconfirmed records it did not cover.
3. **Offer, never block.** No step refuses to open. No lint on the person's writing. Rules suggest.
4. **Rejected twice, not offered again.** A plan the person turned down twice comes back smaller, as a
   question, or not at all.
5. **Credit what lasts.** A lesson is credited after it survives without an undo, not on accept.
6. **One voice per topic per day** across BIM, the Coach BIMBY and the geniuses.
7. **Decide on raw lines, summarize last.**
8. **Recurrence, not chance math.** "Said on 5 days since Nov 3", with the quotes. No p-values, no causes.
9. **The exception is shown, not averaged away.** One optional question when a day is unusual by the person's
   own spread.
10. **Quiet is success.** A genius whose area is holding says nothing.
11. **Nothing from one life in code.** Thresholds are settings or learned from that person's data.

## Test before building

Questions the data can settle, each joining two books:

- Do lines read as `should` (`lib/thought-patterns/`) end `dropped` more often in follow-through? Korzybski and
  Jung, settled by the person's own record.
- Do counted replies get fewer corrections in verdict-replay than guessed ones? Korzybski and Wiener.
- Does a question card get skipped more than a proposal card? Wiener and wu-wei.
- Do recurring intentions get done or dropped? Jung and Wiener.

## Shared laws

- No lecture in the chrome. Screens follow [`DESIGN_STYLE.md`](DESIGN_STYLE.md) and
  [`MOBILE_STYLE.md`](MOBILE_STYLE.md).
- Agents propose; the person's Accept writes.
- Sample floors stay. A thin window is not a finding.
- Real chat lines never go in code, tests or docs. Examples use demo fiction.
