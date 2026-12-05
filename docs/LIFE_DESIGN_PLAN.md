# Life Design plan

status: partial

_Last mapped: 2026-12-03_

Ideas from *Designing Your Life* (Burnett and Evans, 2016), fitted to the
rooms brain2 already has. Chapter numbers are the book's. This is design
inspiration from a popular book, not clinical guidance. Most of its evidence
is anecdotal.

Code: `lib/life-design/` (pure helpers and the store),
`lib/ingest/apply-good-time.ts` (the `gt:` verb),
`components/Reviews/end/GoodTimeStep.tsx` and
`components/Reviews/end/LifeDashboardStep.tsx` (rite steps).

## Rules that follow from the book

- **A compass, not a score.** Nothing here sums into one number. No streaks,
  no points. Good Time entries and gauges are private trends.
- **Start where you are.** Every Life Design step opens with a read of the
  present: what happened, how the gauges sit. Plans come after.
- **Judge the week, not the day.** Gauges live on week and longer end rites.
  The night only logs.
- **One tap to skip.** Every step is a normal rite step: leave it unlit.
- **Specific beats many.** A vague line gets one AEIOU question, not a form.
- **Build to think.** If an idea comes up twice with no experiment, the next
  move is a prototype (Planned, below).

## Answers to the open questions

- **Where it attaches.** Rituals (`components/Reviews/`) for reflection, BIM
  text verbs for capture, item types for prototypes, People for the team.
- **Commands.** Text verbs like the rest (`gt:`), listed in
  `lib/ingest/command-catalog.ts`. No new BIM quick-key row buttons yet.
- **Privacy.** Private only. Workview, Lifeview, and Odyssey stay in the
  vault. A share page is Planned and always sent by hand.

## 1. Good Time Journal (ch. 3) — built

_Last mapped: 2026-12-03_

**Built:**
- `lib/life-design/good-time.ts`: `GoodTimeEntry` (activity, engagement 1–5,
  energy −2..+2, flow, AEIOU answers, note). `parseGoodTimeLine`,
  `isVagueEntry`, `sharpenQuestion`, `reflectGoodTime` (top three engaging,
  top three draining, flow moments, activities that both gave and drained,
  vague rows), `energyLean` (mean energy of one activity, at least three rows).
- BIM verb `gt:` / `good time:`: `gt: rewrote the intro e5 +2 flow`. Energy
  needs a sign (`+1`, `-2`, `±0`) or a word (gave, neutral, drained). The reply
  asks for missing ratings and, for a vague line, one AEIOU question.
- Night rite step **Good time**: the day's entries, a one-line add with the
  same marks, and the AEIOU question under a vague row with a field that
  saves the answer onto it.
- Week and month end rites step **Good time**: the reflection read, plus two
  questions saved in `PeriodReview.reflections` (`goodTimeMore`,
  `goodTimeChange`): what to do more of, and what to change around the
  draining ones.

**Planned:**
- Ask after a task is finished: two small key rows (engaged, energy) on the
  Completion popup (`components/Completion/`), saved as a Good Time entry
  with the task id.
- To Do hint from `energyLean`: "This usually drains you. Do it rested."
- **Mine the mountaintop**: a one-off step to write up past peak moments when
  there is no current data.

## 2. Health / Work / Play / Love gauges (ch. 1) — built

_Last mapped: 2026-12-03_

**Built:**
- `lib/life-design/dashboard.ts`: four gauges 0–4 in quarter steps, one
  sentence each, and a cause per area (`design` or `gravity`). `redLights`
  flags a gauge at 1 or lower, or one that fell by 1 or more since the last
  dashboard of the same period type. No total.
- End rite step **How's it going?** on week, month, season, and year. Each
  area shows its last eight values as a small bar row. A red light asks
  "Design or gravity?" and shows the follow-up line for the answer.
- Play counts only what was done for the joy of it; the hint says so.

**Planned:**
- A Home widget with the four gauges over time.
- From a design red light, a key that makes a bare-minimum to-do or a
  prototype (section 4).

## 3. Reframing and anchor problems (ch. 1, 4) — built

_Last mapped: 2026-12-04_

**Built:**
- **Reframe BIMBY** (`lib/reframe-bimby/`, lane `reframe` in BIM chat).
  `reframe: <text>` asks three things, one at a time: the real goal, design
  or gravity (two chips), then two other routes (asked once more if only one
  came) or, for gravity, the part you can still change. Each route is a chip
  that files `to do today: …`. Code only. `reframes` lists them.
- **Anchor check** in every end rite's unfinished list. A task pushed three or
  more times uses the To Do notice dot's count (`totalPushes` in
  `lib/notice-dot.ts`), not `PeriodReview.pushedTaskIds`: the task already
  counts day, week and month pushes. "Pushed N times. **Anchor?**" opens the
  same questions as fields. The kept reframe also goes on the task's note log
  as a `notice` answer, so the dot is quiet until the next push.

**Planned:**
- A local model offers a third route. Telegram `reframe:`.
- **Three ideas first.** A new project from BIM asks for three alternatives,
  silly ones allowed.

## 4. Prototypes (ch. 6) — Planned

- An item type **Prototype** (`components/ItemTypes/`): question, what I will
  do, how long, what I will notice, result, what next.
- `prototype:` verb starts one from a task you keep avoiding or an Odyssey
  question.
- **Life Design interview** helper: pick a person from People, draft a
  request in your own words (you send it), then a short debrief: what
  energized them, what drained them, would I want their days?
- Closing question on every prototype: what did I learn about the world, and
  about me? A failed prototype is still a result.

## 5. Failure reframe (ch. 10) — Planned

- Month end rite step. Lists the month's missed (`missedTaskIds`,
  `markMissedOpportunity`) and abandoned tasks. Each gets one key:
  **Screwup**, **Weakness**, or **Growth**. Only Growth asks for an insight.
- Weakness rows become design notes ("avoid scheduling X late"), not to-dos.

## 6. Choosing (ch. 9) — Planned

- `choose:` BIMBY on top of `lib/decision-matrix.ts`: collect options, cut to
  five, a body check ("which one felt lighter?"), then decide.
- **Let go**: the unchosen options go to a Not now list, not the bin.

## 7. Workview, Lifeview, Odyssey (ch. 2, 5) — Planned

- Season start rite steps. Workview and Lifeview: two short texts, every
  version kept with its date, shown beside the season's Good Time highlights.
- Odyssey: three five-year plans (the one you are on, if that were gone, if
  money and image did not matter). Each has a six-word headline, a timeline
  by year, two or three questions, and four gauges (resources, likability,
  confidence, coherence). Never ranked by the app. Questions feed prototypes.

## 8. Team (ch. 11) — Planned, last

- A Team list of three to five people in People, with the next meeting.
- Before a meeting, a one-page summary: gauges, this month's prototype, one
  question to bring. After, a quick capture of what you heard.

## Build order

1. Good Time Journal — built.
2. Gauges — built.
3. Reframe BIMBY and the anchor check — built.
4. Prototype item type and `prototype:`.
5. Failure reframe step.
6. `choose:` and let go.
7. Workview, Lifeview, Odyssey.
8. Team.
