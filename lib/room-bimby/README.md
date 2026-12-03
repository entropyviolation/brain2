# Room BIMBY

_Last mapped: 2026-11-30_

A room checklist said in BIM chat goes into that room in Tidy (the house-cleaning module). Before this BIMBY, "to do to clean living room: clear wooden table, …, clean off rug!!!!" became one To Do with the whole list as its title. "to do to clean kitchen: …" was read as a brain dump with no plans and only logged. Code only, no model: it answers at once with LLM on or off.

Tidy's areas are rooms. Its chores are Items on Lists → Whole house → <Room>, and its stuck list holds ways to get going. Filing there means one checklist is what Tidy times, Lists shows, search finds, and BIM reads back.

## What it reads

| You say | BIM does |
|---------|----------|
| "to do to clean kitchen: put clean dishes away, clean dishes, …", "to clean living room: …", "bathroom chores: …", "clean the office:" plus lines | Each chore joins that Tidy room, in the order said. A room Tidy does not have is made ("office"). A chore already open in the room is kept, not twinned. The room gets one To Do today, "Clean the kitchen": an open one is reused, and a To Do with the whole list in its title is renamed to that. One undo step |
| The talk around a chore | "have to", "obv", "idk" and "!!!!" are dropped. "asap" or "!!" marks it Crucial. "at some point", "eventually", "not today" mark it **later** (Optional, tag `later`). "(maybe after shower)", "but hopefully carl helps", "(got the kit)", "many times" and "to whatever extent possible" go in the chore's notes. "the trash area will have to be cleaned" becomes "Clean the trash area". A bare "partially collapse" after "clean wooden table surface" becomes "Partially collapse the wooden table" |
| "idea for kitchen: try to put 30 things away, or put as many things as pos in 5 minutes" | Tidy stuck tasks: "Put {n} things away" (30), and a timed one at 5 minutes. The first piece that is not an idea ends the idea |
| "what's left in the kitchen", "kitchen list", "what do I still need to do in the living room" | That room's open chores, numbered, with asap / later marks and notes, and how many were done today |
| "cleaning lists", "what rooms need cleaning" | Every room with open chores, most first, three named each |
| "which rooms need sweeping", "where do I need to sweep", "find chores with trash", "find trash in all rooms" | Every open chore that has all those words, by room, and open To Dos that do too. Words are folded, so "sweeping", "swept" and "sweep" meet. No hit leaves the line to other lanes |
| "kitchen done 1, 3", "done 2" (after a room list), "cleared the wooden table", "check off take out trash", "swept" | Checks those chores off in Tidy. A tick that fits two rooms asks which. When a room has only later chores left, its To Do is checked off too. One undo step |

Left alone: "done with shower", "finished putting dishes away …" (the grammar lane's activity stops, unless a room is said first), "find real tweezers", "took another advil", and any tick whose words name no open chore.

## Flow

Lane `room` in `CHAT_LANES` (`lib/ingest/bim-lanes.ts`), after `flight-file` and before `before`, `dump` and `keep`, which read these lines as one To Do or a brain dump. Skipped while a question is open. The lane body in `lib/ingest/bim-chat.ts` names each write for BIM chat's `undo` (`notePhoneWrite`).

Writes go the way Tidy saves: `persistHouseCleaningItems` (the Items), then the `module.config.houseCleaning` shim. Undo restores the Items with the rest of the world and puts the config back through `attachLatestUndoHooks`. A chore's note and `later` tag live on its Item, and Tidy's re-sync keeps them (`mergeImportedItem`). The room's To Do carries `attributes.tidyArea`, the same key Tidy's Items use, so any screen can join a To Do to its room.

## Files

| File | Role |
|------|------|
| `parse.ts` (+ `.test.ts`) | Pure. `readRoomList`, `readChore`, `readIdea`, `splitPieces`, `readRoomAsk`, `readRoomTick`, `matchArea`, `roomKey`, `stem`, `stemWords`, `coverage`. Tests use the two real lines from 2026-11-24 |
| `run.ts` (+ `.test.ts`) | `tryRoom` (the lane), `fileRoomList`, `answerRoomAsk`, `applyRoomTick`, `findTidy`, `findRoomTodo`, `openChores`. Tests file both real lines into a seeded Tidy |

## Limits

With no Tidy module, a checklist gets a reply saying to add Tidy, and nothing is filed. If Tidy is open while BIM writes, Tidy's next save can write over BIM's change; reopen Tidy after filing from chat. The numbers in "done 1, 3" are the last room list BIM showed, kept in memory only. Checked on 2026-11-30 against 797 real chat lines: none was read as a checklist or a room ask by mistake. The live chat was not checked in the browser.

**Planned:** the room's chores shown as a card in BIM chat with tick boxes; a room's To Do that counts its chores (3 of 13); "later" chores proposed on a quiet day; the Tracking block for cleaning a room named from the room.

Test: `npx vitest run --exclude ".claude/**" lib/room-bimby`
