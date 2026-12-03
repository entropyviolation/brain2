# lib/geniuses — baby animal friends with a higher goal

_Last mapped: 2026-12-02_

A **genius** is a baby animal friend bound to one area of your life: habits, money, one project. It takes a side, argues for the next step, listens to your reasons, and remembers. It is the superego (the ego ideal only, never the conscience) in `docs/GENIUSES.md`. It is not a BIMBY: it records nothing for you and calls no BIMBY. Lab: `/lab/geniuses` (`components/Lab/Geniuses/`).

## Files

| File | What it does |
|---|---|
| `types.ts` | `Genius` (origin `starter`, `goal`, `project` or `operation`), `GeniusNote`, `GeniusTalk` (kind `mission` or `visit`), `TalkLine`, `GeniusReply`, `VisitReply`, `CouncilMeeting`, `CouncilAsk`, `CouncilReply`, `PromptId`. |
| `sanitize.ts` | Clamps anything from disk. Caps: 7 active (later ones rest), 200 notes, 60 talks of 12 lines, 60 meetings, 280-character lines and charter. `dropDangling` removes binding ids the vault lost. |
| `starters.ts` | Hearth (habits, hedgehog), Coin (money, raccoon), Muse (project, crow). Placeholders, unbound. |
| `keeper.ts` | The bridge from a friend card to the work. `keepChoices` (open Operations, project items with steps, lists, goals, objectives, habits), `keepsOf`, `keepsLine`, `keeperOf` (one keeper per thing, active first), `withKeep` / `withoutKeep`, `keeperDraft`, and `keepRole`: a **project** keeper argues for the finish line, an **operation** keeper for rhythm. A keep is only a binding id. |
| `visit.ts` | Talk with a keeper with no task on the table. `newsSince` (done and added in the area since your last talk; the first visit looks back a week), `openingLine` (the keeper speaks first, from code), `visitPrompt`, `checkVisit` (at most three sentences, no shame words; a suggested step is kept only if it is an open step in the area), `scriptedVisit`, `visit`. Five exchanges. |
| `read.ts` | `readArea`: what a genius sees of its area, pure. Items on a bound list, under a bound root, or serving a bound goal or objective; a bound root that is an Operation brings its parts (under its phases too) and its to-do list, and its mission and stage; bound habits open or done today; bound goals' progress; done this week; days since the last done step. Secret items never enter. `areaLines` turns it into prompt lines. |
| `memory.ts` | `recall` and `memoryLines`: what it remembers, newest first. Notes (12), its last talks (3, with your last words and the outcome), the councils it sat in (3, with its ask and which area got the time). Never another genius's notes or talks. |
| `prompts.ts` | The three prompt templates (talk back, council ask, council answer) with `{{slots}}`, their JSON schemas, `fillPrompt`, `promptFor` (saved overrides first). |
| `reply.ts` | `checkReply`, `checkAsk`, `checkCouncilReply`: closed JSON, at most two sentences, no shame or pressure words, a valid stance, a smaller step for `split`, concede or reschedule on the sixth exchange. `scriptedReply`: the ladder that answers when the model is off, down, or fails a check. |
| `run.ts` | `geniusContext` (area read + memory + tone), `voicePrompt` / `askPrompt` / `councilReplyPrompt` (the exact text), `speak` / `councilAsk` / `councilAnswer` (ask the model through `lib/bim-flow/` `escalate` and `ollamaCall`, check, fall back). Each result carries the system and user text sent and the raw JSON. A prompt edited by hand is sent as written. |
| `pool.ts` | `geniusForFace` (the active genius wearing the worn card), `inArea`, `geniusCandidates` (the friend's pool cut to the bindings; open area steps only when that is empty), `geniusPick` (one assignment, shaped like a friend suggestion; a task declined this week weighs a quarter; an empty or unbound area says so and offers nothing made up). |
| `live.ts` | Client glue for the app: `liveVault`, `faceNameFor` (the card's own name for the prompt), `liveContext`, `liveRun` (the main model from `chatCrew`, or script only). |
| `store.ts` | `useGeniusesStore`, `brain2-geniuses`, v1: geniuses (with notes), talks, meetings, prompt overrides. `makeKeeper` (a card that is a genius takes one more keep, any other card becomes a keeper; the thing's old keeper lets go) and `dropKeep`. In the full backup and shrink-guarded (`cogs-geniuses` in `lib/vault-guard.js`). Writes nothing outside itself. |
| `pool.test.ts` | The face match, in-area picks only, empty and unbound areas, the declined-this-week weight, `FriendMission.geniusId` on old and new rows. |
| `keeper.test.ts` | Keep choices, an Operation's area, keeps and roles, `makeKeeper` handing a keep over, news since the last talk, the opener, the visit prompt, the suggestion check, the script, and a visit with a fake model. |
| `geniuses.test.ts` | Sanitize, area read, memory, prompts, checks, the script, and model runs with a fake call. |

## Memory

Three kinds, all in the store, all read back into the next prompt by `memory.ts`:

- **Notes**: what you told it on purpose ("Remember what I typed"), or a line the model offered to keep and you accepted ("picked up", shown marked). Long-term.
- **Talks**: each argument about one task, up to 12 lines, and how it ended (took it, declined, it conceded, moved). Short-term; the last three are recalled.
- **Council minutes**: each meeting's topic, every ask, every answer, your pick and your reason. A genius recalls its own ask and which area got the time.

## In the app (_2026-11-24_)

- **Header.** When the worn card is a genius's face, the nest shows its name and asks it for missions from its area (`pool.ts`). The mission carries `geniusId`.
- **Mission sheet.** A genius's mission has a reply box (`components/genius-talk-back.tsx`). Each turn goes through `speak`. One key per answer: the smaller step (added as a subtask, then accepted), "Ask me <time>" (declined with the time), "Thanks, not today" (declined, it let it go), "Remember" (a picked-up note on the item). Nothing writes before the key.
- **Gallery Details.** A Genius tab (`components/friend-details/FriendDetailsGenius.tsx`): wear a genius, or edit it and its bindings.
- **A named time wins.** If you name a time ("this weekend"), a reply that presses is refused and the script moves it to that time. Checked live: the 14B pressed twice, so this rule is code, not prompt.

## Keepers and visits (_2026-12-02_)

- **Keepers.** Any friend card can keep an Operation, a project item, a list, a goal, an objective or a habit. From the work: the keeper chip (`components/keeper-chip.tsx`) on an Operation's home, a list's settings sheet, a goal row, an objective's detail, and a project item's detail (popup and page). `keepableList` leaves out the virtual Next Actions lists and folder All Items lists. From the friend: "Make it a keeper" on its Genius page. A new keeper is named after its card, its area after the thing, its charter left empty for you. A keeper is a genius, so its missions, talk-back, councils and memory all work as before.
- **Visits.** On a keeper's Genius page you can talk with it about what it keeps, with no task on the table (`components/genius-visit.tsx`). It opens with news from code, then answers through the model. It may suggest one open step ("Take it on today" offers and accepts it as its mission) and offer to remember a line. Checked live on 2026-12-02 with `qwen2.5:14b-instruct` on the test account: the reply was in voice and its suggestion matched an open step of the operation.
- This changes one rule in `docs/GENIUSES.md` "Talking back": there is now free chat with a genius outside an assignment, kept as a `visit` talk under the same caps.

## What is not built yet (**Planned**)

- Relationship levels (GN-4). Talking back is open at every level for now.
- Writing the new time anywhere but the decline reason; goal progress from a reply (GN-6).
- The "Give this a keeper?" offer when you add a goal or a project, a council view in the app (GN-8), the Agents Blueprint and Trace (asks first: shared with the BIMBIES).
