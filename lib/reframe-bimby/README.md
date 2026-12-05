# `lib/reframe-bimby/` — The Reframe BIMBY

_Last mapped: 2026-12-04_

A **BIMBY** for something you are stuck on. It asks the three reframing questions from *Designing Your Life* (ch. 1 and 4), one at a time: the real goal behind it, design or gravity, then two other routes to the goal (design) or the part you can still change (gravity). Plan: [`docs/LIFE_DESIGN_PLAN.md`](../../docs/LIFE_DESIGN_PLAN.md) section 3. Blueprint: `lib/agents/adapters/reframe-bimby.ts`.

Code only, no model. The answers are your own words; BIMBY rules ([`docs/BIMBY_RULES.md`](../../docs/BIMBY_RULES.md)): **skip** moves on, **cancel** keeps nothing, and the second-route question is asked once.

## In BIM chat

Lane `reframe` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), right after `habit-purge`. Body in `lib/ingest/bim-chat-lane-bodies.ts`.

- `reframe: build the perfect garage` (also `reframe …`, `help me reframe …`) starts one. Route chip `REFRAME · goal · code`, chips **Skip** and **Cancel**.
- While a chat reframe is open (20 minutes since its last answer, `OPEN_MS`), the next plain line is its answer. A line that starts with one of BIM's verbs (`log:`, `to do today:`) goes on to the other lanes, so it is never swallowed.
- Design or gravity are two chips. Gravity shows the accept-and-aim-around line.
- The last reply lists the routes. Each one, or the gravity change, is a chip that sends `to do today: …`, so a tap files it through the executor.
- `reframes` lists the last ten kept.

## In the Night rite

`components/Reviews/end/AnchorReframe.tsx`: under an unfinished row pushed 3 or more times (`totalPushes`, `lib/notice-dot.ts`), "Pushed N times. **Anchor?**" opens the same three questions as fields. **Keep reframe** saves it here (`source: "ritual"`, `taskId`) and adds the summary to the task's note log tagged `notice`, which also quiets the To Do notice dot until the next push. Done, Push and Missed stay the choice.

## Files

| File | Role |
|------|------|
| `flow.ts` | Pure. `Reframe` and its steps (`goal` → `kind` → `routes` / `more` or `change` → `done`). `readReframeStart`, `asksForReframes`, `readKind`, `readRoutes` (lines, `;`, ` or `, numbered), `startReframe`, `answerReframe`, `summarizeReframe` |
| `store.ts` | `useReframeStore`, persist key `brain2-reframe-bimby`. `openChatReframe` (the fresh unfinished chat one), `reframesForTask`. Registered with backup and the vault guard (curated: cancel removes a row) |
| `run.ts` | `tryReframe(text, now, isVerb)`: the chat door |
| `reframe.test.ts` | Reading, both walks, cancel, the open window, verbs passing through |
| `chat.test.ts` | The whole walk through `sendToBim`, and a tapped route filing a to-do |

## Planned

- A local model offers a third route from the goal, marked as a suggestion (Blueprint pipeline `suggest-routes`).
- Telegram `reframe:` (the executor is sync and has no chips yet).
- From a design reframe, a key that turns a route into a Prototype (`docs/LIFE_DESIGN_PLAN.md` section 4).
