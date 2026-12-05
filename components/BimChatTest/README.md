# `components/BimChatTest/` — BIM chat test page

_Last mapped: 2026-12-04_

The page at `/bim-chat-test` (`app/bim-chat-test/`). Its own route: nothing in the app links to it, and it has no app header or tabs. It is for testing BIM chat against your real history. Nothing on it changes Brain2.

## How it reads

This is a reading screen, so it is set for reading, not for the look of an old desktop: Karla for the lines, DM Mono for keys, labels and stamps. It loads no pixel face (2026-12-04; it used DotGothic16 and Silkscreen before). The sizes are desk-sized: 16px lines, 36px keys, 20px select boxes, and a solid phosphor **send**. The Thought sheet, opened from a reply, is the console's own component; it is re-faced and a size notch bigger on this page only (`--bim-mono` / `--bim-pixel` are repointed under `.bct-thought-wrap`).

## What it shows

- **One continuous chat.** Every line you ever sent BIM chat, from every chat on the Mac and the iPhone (chats you deleted too, since the hub keeps them) and the older export, oldest first, with day dividers. It opens at the newest line. **Every time carries its date** (`Dec 3, 2026 · 9:15 PM`): these lines come from many days, and a rerun is never the day the line was sent. Each line has the reply it got at the time under it: route chip, evidence fold, and "drew a … card" when the reply drew one (the hub kept only the card's id, so the card itself is not shown).
- **Rerun** (hover a line; its keys sit at half strength until then). Sends the line through BIM chat as it is now, in the sealed worker. The reply stacks right under the old one as a **NEW** bubble (NEW 1/2, 2/2 for more), not at the bottom, so the two read side by side. It shows the route, any fan-out parts, choices, the card it drew (as data), what it would have written (thrown away), and the same thought strip and sheet as a reply then. **drop** removes a rerun.
- **Thought, as in BIM chat** (`thought.tsx`). The route chip is a key (▸): it opens a strip with each stage as a lamp, the model calls, the steps and what was written, then **open full thought ⇱** and **graph ⇱**. Open full thought is the console's own `ThoughtPopup`: what you said, read as, route, how it ended and how long, models, wrote, the pipeline, every Trace event nested with its timing bar, each model call's system prompt, input and output, then the reply and its evidence. A reply then reads its Trace from this device (if it is still in the newest 150); a rerun has no Trace here, so `rerunTrace` (`lib/bim-chat-test/view.ts`) rebuilds one from the steps the sealed worker saved.
- **Evidence, as in BIM chat.** Rows as ringed node bullets. A row that names an item gets a ◎ key that opens GRAPH on it, and **view evidence and thought ⇱** opens the Thought sheet with the evidence in it. The test page has no BIM key to hear the console's graph event, so the graph keys leave a one-shot request (`requestBimGraph`) and open the app; the key takes it on mount and opens GRAPH (`lib/memory-graph/open.ts`).
- **Describe optimal** (hover a line). A violet **OPTIMAL** note under the replies: what BIM should have done. Cmd+Enter saves, Esc cancels, saving it empty removes it. **edit** sits at the note's top right.
- **Select and export.** A box on each line; shift-click selects a range. **select shown** takes every line the filter shows. **copy markdown**, **.md** and **.json** export the selected cases (line, reply then, every rerun, the optimal note) with a short preamble, ready to paste to an LLM (`lib/bim-chat-test/export.ts`). **rerun selected** reruns them one after another (stoppable).
- **Delete selected.** **delete selected** asks first ("delete 3 lines?"), then removes them from this page. A line from a chat is only hidden (the chats are never touched); a line you typed here is removed for good with its reruns and note. The header keeps **N deleted · restore** while anything is hidden.
- **Find and filters.** Words match your line, the chat name, replies, routes, reruns and notes. **/** puts the cursor in find from anywhere; Esc clears it, then leaves the box. Filters: All, Typed, Rerun, Changed (the newest rerun's words differ from the reply then), Optimal, No reply. Tags filter by any or all of them.
- **Newest.** The day label sticks over its own day only, and scrolls away with it. Scrolled up, a **newest ↓** key floats at the well's foot to go back to the last line.
- **LLM on / code only** picks how reruns run, kept in `localStorage` `bim-chat-test-llm`. The lamp, now beside the title, shows the sandbox: off, starting (about 15 s the first time), ready, failed. **stop** stops it.

## Why it cannot change Brain2

- The page reads and writes only `/api/bim-chat-test` (`scripts/bim-chat-test-api.mjs`). That route reads the chats and writes one file of its own, `data/private/bim-chat-test.json` (reruns, notes, tags, hidden lines).
- Reruns run in a separate worker process (`lib/bim-chat-test/rerun-worker.live.test.ts`) holding a copy of the vault in memory, put back before every line. Its network reaches only the local Ollama, so no write can leave it. A web question answers as it does offline.
- Each rerun uses the time the line was first sent as its clock ("yesterday" means the same day it did then) and BIM's line before it as context.

## Sign in

The route is owner only, like the Test runs lab. A browser must be signed in to Brain2 as the device owner. Signed out, the page says so and offers **try again**.

## Files

| File | Role |
|---|---|
| `BimChatTest.tsx` | The page: stream in day runs, bubbles, hover keys, note editor, selection, delete ask, the newest key, and the top, compose and bottom bars. |
| `thought.tsx` | The route chip and thought strip, the evidence fold, and the Thought sheet (ported to the page root, since a line sits in a `content-visibility` pair). |
| `bim-chat-test.css` | BIM ink on one tall glass well, silver plate, Karla lines, DM Mono keys. NEW bubbles use the counter-drift ink, OPTIMAL violet. |

The pure parts live in `lib/bim-chat-test/` and are unit tested there.
