<!-- Part of `components/Bim/README.md`. Its Sections list names every part. -->

## Freezes (fixed 2026-11-11)

_Last mapped: 2026-11-11_ BIM chat froze for 1–2.5 s after a send, after Accept, and on what felt like random moments. Routing a line takes 20–40 ms (the turn's Trace says so); the freeze was the vault sync around it, measured in the running app:

- **Day-notes loop.** The Tracking store saves without `dayNotes`; every hub pull put them back into the stored blob (`overlayLocalTrackingNotes` in `lib/vault-guard.js`). So the next save never matched, ran the full union guard (about 1 s), POSTed 6 MB, and pulled again. A pull runs on every window focus, which is the "random" part. The overlay no longer adds the field to a blob that has none.
- **Pull of identical copies.** `mergeHubIntoStores` (`lib/persist-storage.ts`) now skips a key whose hub copy is the same bytes as the local one.
- **The 60 s dump.** `hooks/useMessageIngest.ts` sent the whole 16 MB vault to the phone hub every minute (about 200 ms frozen). It now sends only after a save (`pushVaultToHubIfChanged`, `lib/ingest/vault-push.ts`).
- **Accept.** Report card saves are queued and paint first (`lib/report-bimby/decide.ts`), so the card shows SAVING… and the chat scrolls while it writes.

A send of `status` went from a 1.6 s block to about 70 ms. A focus pull still costs about 2 s while the hub holds an older Tracking copy that differs from this one; it clears on the next Tracking save. The phone hub process (`scripts/phone-hub.mjs`) merges with the new guard only after a restart. **Planned:** run the hub pick off the main thread (a worker) so a real difference cannot freeze the page either.

_2026-11-22:_ typing still lagged (median 361 ms a key, one 17 s freeze). The cause was the hub pull on window focus, not the chat. It now waits until 2 s after your last key (`untilInputQuiet`, `lib/README.md` → `persist-storage.ts`). Checked in the running app: no long freeze while typing; the pull's 0.5–1.5 s blocks ran after the pause. With the Mac at load ~350 and four brain2 dev servers running, the page is still slower than it should be.

## Typing while a card files (2026-12-05)

_Last mapped: 2026-12-05_ Accept all on a Stream card froze the message box. Measured in the dev app (test account, 6-line card): each filing blocked the page 0.7–1.3 s, and a vault save fired between filings for another 0.2–0.9 s. Two causes, both fixed:

- **The habit sync walked all history on every block.** A new block stamps its pen's `lastUsedAt`, which made a new `scopes` array, and `habit-tracking-sync.ts` read that as "the pens changed" and re-synced every habit over every day (about 1 s). It now asks `scopesChangedBeyondUse` (`lib/track-scope-change.ts`), which ignores the stamp. The People sync uses the same check.
- **Saves fired mid-typing.** The persist timer now waits for 1.2 s without a key or tap, at most 10 s, then writes one store per task (`lib/persist-storage.ts`).

After: typing straight through Accept all showed no long task while keys came in. Still true: a single filing runs on the main thread (about 0.1–0.5 s in dev), and the held saves run once you pause. **Planned:** run a filing's store work off the hot path, or row saves instead of whole-vault saves.

## Turn timing

_Last mapped: 2026-11-21_ A chat turn's Trace now says where its time went. Before, a slow turn was one long `ladder` step, and its `cost.calls` was 0 even when two models ran (`docs/BIM_CHAT_USAGE.md` §3: a chip read 8.3s on a 44.6s turn).

- **One Trace per turn**, opened in `sendToBim` (`lib/ingest/bim-chat.ts`), so the follow-through read and the cues are inside it (`follow-through`, `cues` events).
- **Every model call** made during the turn is a `model-reply` event, heard from `ollamaCall` (`watchModelCalls` in `lib/bim-flow/ollama.ts`). Its actor is the stage that asked (`ladder:router`, `ladder:ask`, `cues`, `keep`), and its note has Ollama's own load, prompt and answer times. A large load is a cold or swapped model. The disk archive's `model-call` records carry `ms` and those times too.
- **The ladder's stages** are events of their own: `ladder:switchboard`, inside it `switchboard:crew`, `switchboard:router`, `switchboard:ask` or `switchboard:chat`, then `ladder:executor` (the write).

The scorecard (`lib/bim-scorecard/README.md`) reads these per line. Replayed on 2026-11-21 with the person's vault: warm turns take about 2–4s and a cold 14B load adds about 10s. The 35–45s turns are model swaps: a Stream BIMBY or Ask call on `qwen3:30b-a3b` pushes the 3B and 14B out, and the next router call reloads them (one hit the 45s route timeout). Numbers: `docs/BIM_CHAT_USAGE.md` §9. **Planned:** show the stage split in the route chip's Runs sheet.

## Sending while BIM works

_Last mapped: 2026-11-21_ The input never waits on a running turn. Before, Send, the photo key and the quick keys were disabled while `busy`, so a slow model turn (§ Turn timing) locked the chat for up to 45 s.

- `useBimChatStore.send` (`lib/ingest/bim-chat.ts`) shows your line and a **reply slot** (`waiting: true`, `replyTo` = your line's id) at once. A slot behind another turn reads `queued · N ahead`; the running one shows the working dots. The finished reply takes the slot's place, so every reply sits under the line it answers.
- Turns run **one at a time in send order** (`createChatQueue`, `lib/ingest/chat-queue.ts`). A turn reads what the one before it wrote: the open question, the thread, the last write for "undo". One model call at a time also keeps the 3B and 14B loaded together. Nothing is dropped, merged or deduped; each line gets its own Trace.
- A turn's context (`earlierTurns`, `lastBim`) is only what came before its own line. Queued lines and waiting slots are left out.
- A failed turn marks only its own slot and offers a **try again** key.
- A slot still waiting when the app closes is saved as an error line ("Not answered… Send it again"), never as a slot that spins forever.
- `checkIn` stays quiet while anything is queued.
- A turn holds the queue at most `TURN_LIMIT_MS` (180 s). Past that its slot says it moved on, with **try again**, and the next line runs. Tested: 10 lines sent back to back get 10 replies in order with every write kept (`bim-chat.test.ts`).

## Wire card

_Last mapped: 2026-11-07_ `wire-card.tsx` draws the Wire BIMBY's plan under a chat line that has `wireId` (console and phone). "Connect the speed reader to my daily reading habit", or "make it so the detail view includes pages read and lets me say which book", becomes steps (connect, breakdown, entry). Each step shows why, editable fields (habit, module, what it counts, what it is about), and its checks against the real habits plus a sample report. Accept stays shut while a check fails. A box under the steps rebuilds the plan from your words (tweak); saved steps stay saved. Logic and limits: `lib/wire-bimby/README.md`.

## Report card

_Last mapped: 2026-11-09_ The same card also draws a Stream BIMBY plan (`lib/stream-bimby/README.md`): a pasted day of timed lines becomes one editable line per filing, each sent to the executor on Accept. _2026-12-01:_ A link sent later ("<shop link> this is the product") goes onto the newest Stream card's waiting filings that share its words, with the page title, instead of a separate row on Links (lane `link-back`, `lib/stream-bimby/README.md`, "A link sent after the card"). A stream card ends with LINK blocks (a planned step and what happened to it) and FEEL blocks (pull, resistance, how it sat), which confirm records in `lib/follow-through/README.md`; the reply's follow-through question shows as the usual numbered choices. `report-card.tsx` / `report-card.css` draw the Report BIMBY's plan under a chat line that has `reportId` (console and phone). A status report becomes a trace plus one block per change (cycle, sleep, inventory, intake, activity), each with why, evidence, editable fields, Accept / Reject. Nothing saves until Accept. The logic is in `lib/report-bimby/README.md`. _2026-11-11:_ It also draws a Social BIMBY plan (`lib/social-bimby/README.md`): a line about a friend becomes PERSON, NOTE, BIRTHDAY, REMIND and PLAN blocks. _2026-11-21:_ A text field that holds prose (key `text`, `note`, `notes`, `body`, `about`, or a value over 40 characters) draws as a full-width box that grows to show every line, so a long note reads whole before Accept. _2026-11-22:_ Tap a change's header or its **Reply** key to answer it in chat; the next line is read against that change and BIM replies with a new card (`lib/report-bimby/README.md`, "Replying to a change on a card"). The well shows the change being answered, with ✕ to drop it. _2026-11-22:_ The Instagram field on a PERSON block is a typeahead over known handles (`lib/known-instagrams.ts`: people's accounts plus Instagram import rows), showing the person's name beside each. ↑ ↓ Enter/Tab picks; with commas it suggests for the last handle. A handle not in the list stays as typed and Accept saves it on the person, so it is known next time.

## Neutral accept

_Last mapped: 2026-11-11_ Every proposal card in BIM chat has a **Neutral** key beside Accept: the Report, Stream and Social card, the Wire card, the Habits card, and the LLM tab's suggestions (and the Tracking BIMBY's blocks, where they wait). Neutral writes exactly what Accept writes, the same way, with the same undo. The difference is what it teaches. Accept says the output was right. Neutral says it was ok to apply, not that it was right. The decision is still kept, marked `grade: "ok"` (`lib/accept-grade.ts`), and the card shows `SAVED · NEUTRAL` (`accepted · neutral` on Habits rows, `added · neutral` on Tracking blocks).

- **Skills loop** (`lib/skills/`, the Tracking BIMBY): an untouched block is a `neutral` experience, not a success. It credits no skill (no use, no win), stays out of the success rate, and is never shown to distill. A field you changed before Neutral is still a failure with your value, because the proposal was wrong there.
- **LLM suggestions:** the verdict is `accepted` with `grade: "ok"`. `goodAccepts` (`lib/bim-flow/suggestion-verdicts.ts`) leaves it out, so it is never fed back as a good example. The tab counts neutral verdicts.
- **Report, Wire, Habits:** nothing learns from their accepts yet. The grade is kept on the effect, step or row, so a learner added later skips them.

Each card has **Neutral all** beside Accept all. **Planned:** Neutral on the day card, which files a whole plan and teaches nothing today.

## Day card

_Last mapped: 2026-11-11_ `day-card.tsx` draws the Plan BIMBY's day plan (`lib/plan-bimby/README.md`, "Today") under a chat line that has `dayId`. The lane is `tryDay`, called from `sendToBim` after the follow-through answers and before the flight and stream lanes.

- **Rows.** One per thing: weight (must / important / if time, the left rule shows it), the title, minutes, a chip saying where the minutes came from (your history and your own words are solid, a model guess or rule of thumb is dashed), and where it falls on the clock. A row that ends after the day does is dashed and says PAST THE END.
- **Reasons fold.** Why it matters today, what happens if it is not done, resistance, what is in the way, steps, and whether to use the task you already have. A model's guess shows as a placeholder with **Keep the guess**; it is never filed unless kept.
- **Head.** Time left, what the musts and everything need, and what to let go of first. The end of the day is editable.
- **Keys.** **Put on To Do today** files tasks and the follow-through intention (one undo step). **File and start** also starts the Plan BIMBY run list, which is then drawn inside the card on a light well. **Reject** sets the plan aside. **Say a change** takes the same sentences chat does.
- **In chat.** BIM asks for the reasons one at a time with tap answers. Lines like "pack will take 2 hours", "drop water plants", "done paint shelf" change the live plan; the reply carries the card again, and the older copy becomes a one-line stub.

Corrections ("no, yesterday") and the follow-through line reader skip a day line, as they do for the other cards.

Not checked in the running app: the card's look on the console and the phone, and the run list inside it. The render test covers rows, an edit, the change box, and filing.

_Last mapped: 2026-12-01_ **Fill yesterday's timeblocks.** Lane `fill-day` (after `recap-reply`, before `recap`). “Use all available info including location data, logs, chat logs to fill in tracking timeblocks for yesterday as much as possible” proposes Activity blocks for that day's untracked stretches from Screen Time, iPhone location, files, calls, and the person's own timed words. Each card's notes cite those sources. Nothing is saved until Accept. Chip: `FILL · <date> · N blocks · code`. Logic: `lib/tracking-helper/fill-day.ts`.

_Last mapped: 2026-12-01_ **Recap lanes.** “give me a rundown of ALL the tracking data that you have from yesterday” was logged as a line. Lane `recap` (after `fill-day`, before `screen-time`) says the day back with a ref on every row; lane `recap-reply` (just before `fill-day`) reads corrections while the recap is open and answers with a Report card whose changes are EDIT, REMOVE, ADD, HABIT, TO DO, DAY LOG and, for a told day, INTAKE (`report-card.tsx` labels), with tap answers for anything it asks. A told day is said back in order before the card: food and a dose as Intake (an uncounted Ibuprofen dose is proposed as 2 and asked), a prescription pickup as Inventory, and a stop with no clock looked up in that day's tracking and asked. Chips: `RECAP · <date> · N rows · code`, `RECAP · correct · code` (or `model …`). Logic: `lib/recap-bimby/README.md`. Tested through `sendToBim` in `lib/recap-bimby/recap-chat.test.ts`, not yet in the running app.

_Last mapped: 2026-11-24_ **Day Log lane.** `day log`, `yesterday's day log`, `make my masterlog for monday` build that day's Day Log in Docs → LOG DOCS → DAY LOGS; `day log yesterday: the call with mom was at 3` keeps the words as an amendment and rebuilds. Lane `day-log`, after `food` and before `self` (`lib/day-log-bimby/`). A bare question ("can you make my day log?") goes to `self`, which explains it. Chip: `DAY LOG · built · model` (or `amended`, `code`). Tested in `lib/day-log-bimby/day-log-bimby.test.ts`, not yet in the running app.
