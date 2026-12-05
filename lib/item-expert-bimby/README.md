# `lib/item-expert-bimby/` — Item Expert BIMBY

_Last mapped: 2026-12-03_

A **BIMBY** that knows one item. The **Expert** key in item detail (`components/ItemDetail/chrome/ItemExpertKey.tsx`) opens a chat beside the item. You ask about it; it answers from that item's own data and says what it used. Tell it news instead ("I sent the designs, now I need to redo the inserts…") and it offers to file it: a card of changes you tick and apply. The chat is the same on the Mac app and the iPhone app.

## How it answers

1. **Facts** (`facts.ts`, pure). The whole record becomes numbered lines with a short id: `I` the item (title, type, stage, status, dates, standing note, why, done means), `P` plan (priority, To Do marks, star log, pushes, placements, reminder, repeat, constraints, points, ratings, resistance), `S` steps (a summary line, then every step in the tree with its parent path, done or open, estimate, level, after-steps, needs, and its step item's notes), `D` needs (depends on, waits on, part of, child tasks, what waits on it), `W` time (estimate and its changes, what it took, total worked, each sitting with its step and review), `L` lists, `T` tags, `A` attributes (the schema from type, lists and the item, empty ones as "(empty)"), `B` body, `N` dated notes (newest first), `X` holdup (`stall.ts`: days open, last sitting, worked against the estimate, steps left and when one was last done, steps and needs still waiting on open items, pushes, misses, deadline, sitting-review blockers, pause reasons, period-review blocked reasons, resistance, the last save in a watched folder, the last note), `R` resources (and watched folders), `K` connections both ways, `H` history (newest 80), `O` every other field on the record that none of the above read. Only ids, mirrors and panel switches are skipped (`NOISE`). The panel reads the draft, so unsaved edits count.
2. **Prompt** (`ask.ts`, pure). The model reads 4,096 tokens in all, so the sheet gets 9,000 characters less the thread and question. `factSheet` keeps the item lines always, then the facts that fit the question best: a question about steps keeps `S` ("unfinished", "open" and "incomplete" count), one about time keeps `W`, "what's stopping me" or "taking so long" keeps `X`, `S` and `D`, and words shared with a fact count too. With no hint, steps and plan stay before time, resources, other and history. A last line says how many facts were left out, and the model is told not to call those missing. The last 6 turns go with it. The model answers in one JSON shape: `thought`, `answer`, `cites`, `proposals`. General knowledge must start "Not in your notes:". Unknown cite ids are dropped. A holdup question is answered from the measured `X` lines and the open steps, never a guess at feelings. News (`isUpdate`: 40+ characters, no question mark, not opening with a question word) is marked "Person (news)", gets a shorter sheet so the reply has room, and the model is told not to repeat it back but say what is now done and what is left.
3. **Model** (`run.ts`). The main model BIM chat uses (`chatCrew`, `ollamaCall`), temperature 0.3, 900 tokens. No model, a model error, or a bad reply gives the **code answer**: the `X` lines for a holdup question, the step summary for "what is unfinished", else the facts that share the most words with the question, or the item at a glance. The reason is kept in the Trace.

## Filing (proposals)

`propose.ts` (pure) and `apply.ts`. Each expert line may carry `proposals`, shown as a card under the answer: every line ticked, note and step words editable, **Apply** writes the ticked ones in one undo step through `commitItemEdit` (surface `item-expert`, so History says "Item Expert BIMBY"), **Dismiss** writes nothing. A decided card shows what was written and what was not.

- `note`: the person's own words, dated now. Offered by code for any news, never by the model, so the words are kept as said.
- `add_step`: from the model, a short step for each thing still to do that no step covers, under a parent step when it names one (`S` id). A step that already exists is dropped.
- `step_done`: from the model, an `[open]` step the news says is finished (`S` id). Ticked with `finishStep`, so a parent whose steps are all done is done too.
- `attribute`: from the model, an existing attribute (`A` id) the news plainly sets. Text, number or yes/no by the attribute's type; files, images, item links, goals and formulas are never set from words.
- `watch_folder`: from code, any path in the message (`folderPaths`: quoted, spaces and apostrophes allowed, or bare `/Users/…`, `/Volumes/…`, `~/…`). The card picks the Activity pen for Tracking blocks (a pen named Work, Design, Project, Making or Studio is chosen first; none means time logs only) and whether to count saves from the last 30 days.

**The reply may only say what the card does.** The expert never writes; only an applied card does. The prompt says so, and `honestAnswer` (`propose.ts`) checks it in code: when the message tells it to change the item ("make it a to-do due Dec 6 and add the tag advance") and a sentence of the answer says the change was made ("is now a to-do", "I've added", "has the tag"), that sentence is cut. In its place: nothing changed yet and what the card can write, or that the change is not one it can offer. The Trace says a sentence was replaced. Answers to questions and to news pass unchanged. Why: the 2026-12-03 touring test got "The item is now a to-do … and has the tag 'advance'" with only a note on the card.

Facts carry `ref` (the step or attribute id) so the model's `S4` or `A2` lands on the real thing; anything it cannot place is dropped.

On 2026-12-03 the screenshot case (a long "I already submitted the designs… now I need to redesign the inserts, export, upload final checks, figure out payment" message) got a restatement and nothing filed. With this pass, qwen2.5 14B (1,104 prompt tokens, 14 s) answered what is left in order and offered the note, "Submit cd designs" done, and three new steps. "What's stopping me" on a demo item cited the open item it waits on (`X5`).

## Folder watch

`folder-watch.ts`, `electron/folder-watch.js`. An item's `watchedFolders` (`{ path, since, penId? }` on `Task`) are scanned by the Mac app (`useFolderWatch`, mounted in `app/page.tsx`): 8 s after start, every 2 minutes, and on focus. Each scan asks for save times after a cursor (`brain2-item-expert-folder-seen`, this Mac only). Saves under 20 minutes apart are one sitting; it starts 10 minutes before the first save and ends at the last. Each sitting is a `timeLogs` entry (`fw-…`, activity "Files: <folder>", notes say the times come from saves). A sitting that runs on across scans extends its entry. With a pen, each sitting is also a layered Tracking block on that Activity pen with the item's `taskId`, stamped `generatedBy: llm / folder:<log id>`, replaced when the sitting grows. Completed items are not scanned. The iPhone gets the logs through the item; it cannot scan.

On 2026-12-02 the first live test (qwen2.5 14B) said "what it's connected to" was not in the notes, though the item had 3 links. The section was named "Links", which the model read as web links. The prompt now names each id letter, and a connection reads `this item site-of "Rebuild studio kiln controller"`. The same question then cited K1 to K3.

Later that day "what are the steps" got "not specified in your notes": the sheet had no subtasks at all, and none of dependencies, time logs, priority, pushes or reminders. Those sections were added, with `O` as a catch-all. A live run (qwen2.5 14B, 112 facts, 80 history lines) used 3,281 prompt tokens, gave the full step tree with done and open, and answered "what is left on the inside" with the two open steps.

## Secrets

Secret neighbors are left out unless chat secrets are on (`secretsShown("chat")`). A secret item itself gets only the code answer while chat secrets are off. `ollamaCall` cuts `\secret` spans as for every caller.

## Threads

Kept per item in localStorage `brain2-item-expert-threads` (`{ lines, clearedAt }`, the last 40 lines; an older bare array reads the same) and on the hub, `scripts/item-expert-api.mjs` (`GET /api/item-expert?item=`, `POST { item, lines, clearedAt }`, file `<userDataDir>/private/item-expert-threads.json`, 200 lines an item, same guards as `/api/bim-chats`). The panel syncs on open, after each turn or card decision, and every 20 s while open. Both sides merge with `thread-merge.mjs`: lines join by `id` (an old line gets `y-`/`e-` plus its time), the later `editedAt` wins (an applied card stays applied), and **Clear** sets `clearedAt`, which clears the thread on every device. The Mac uses this origin; the iPhone app uses the Mac it last reached (`phoneHubRoute()`), and offline keeps its copy until the next sync. The expert writes to the item only through an applied card.

## Files

- `facts.ts`: `itemFacts`, `factSheet`, `factLine`, `factWords`, `plain`, `SECTION_WORD`.
- `stall.ts`: `stallFacts`, the `X` holdup lines.
- `ask.ts`: `expertPrompt`, `EXPERT_SCHEMA`, `checkReply`, `scriptAnswer`, `starterQuestions`, `ExpertLine`.
- `propose.ts`: `isUpdate`, `folderPaths`, `codeProposals`, `checkProposals`, `proposalLine`, `honestAnswer`, `ExpertProposal`.
- `apply.ts`: `proposalPatch`, `applyProposals`.
- `run.ts`: `liveFacts` (with period-review blocked reasons and the last folder save), `askItemExpert`, `loadThread`, `saveThread`, `clearThread`, `syncThread`.
- `thread-merge.mjs`: `mergeThread`, `normalizeThread`, `sameThread`, `lineId`; shared with the hub.
- `folder-watch.ts`: `sittingsFrom`, `withSittings`, `scanWatchedFolders`, `useFolderWatch`, `lastFolderChange`.
- `item-expert.test.ts`, `item-expert-filing.test.ts`: fiction items; the second covers holdup, proposals, folder sittings, the merge and the hub.

Test: `npx vitest run --exclude '.claude/**' lib/item-expert-bimby`

## Limits

- One model, no ladder. A turn waits for the whole answer (no streaming).
- Linked items are known by title and relation only, not their own attributes. Goal, objective and pen ids show as ids.
- A big item does not fit whole; the question decides which part the model sees.

- A dirty item-detail draft that also changed steps or notes writes its own copy of that field on save, over what a card just applied (`commitItemDraft` sends changed fields only, so other fields are safe).
- Folder times come from file saves: a sitting with no save is not seen, and backfill sees only each file's last save.
- The always-on phone hub (`scripts/phone-hub.ts`) does not serve `/api/item-expert` yet, like `/api/bim-chats`; the phone syncs through the Mac dev or prod server. A running server needs a restart to pick the route up.

**Planned:** the expert in BIM chat for "ask the Kiln room expert …"; the folder watch from the always-on home server so it counts while the Mac app is closed; checked on the iPhone.
