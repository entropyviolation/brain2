# Yield BIMBY

_Last mapped: 2026-12-02_

One chat line often carries several facts. The day-stream grammar kept the first shape and dropped the rest: "need to take kelp, been taking it other days, and it works" became only a to-do. This BIMBY reads the rest and files each fact through the store that already owns it. Code only. Lane `yield`, just before `grammar`. A line that is only a to-do stays null, so the grammar still files it. A line that starts with a command stays with that command, except `now …`, which is how a countdown is often typed.

## What a line becomes

| You say | Filed |
|---|---|
| "Need to take kelp, have been taking it other days recently, at least 2 or 3, and it works …" | To do today. An imminent intention (follow-through, hedge `must`). An idea note on an item titled Kelp, or a new idea when none exists, quoting the claim with its spelling. The daily habit whose name matches kelp, checked for yesterday and the day before. "At least 2 or 3" is 2, the floor. The cell's change log says it was autochecked from BIM chat and quotes the message. Double-click the square (tap it on the phone) to read that note. Today is not checked: the line said it still needs doing. |
| "Need to enroll in apple developer program to get apps on the app store ($99/year damn. Need to make some other apps …)" | One item, both places: a Home → To Do (not pinned to today) and **Expenses** when you have that list. `$99 / year` on the item (`price`, `pricePeriod`). The joke in the parenthesis stays a note, not a second to-do. |
| "Need to book the train tickets", "need to book flights" | The same two places: a to-do, not today, and **Expenses**. No price until one is said. "Need to book flights but I'm stuck" stays with Overcome. "Need to call the bank" is still To Do today (grammar). |
| "About an hour out from that cursor reset I'm using as an excuse to indulge my overwhelming desire to keep working on Brain2 even though Ada has believed I've been working on her permit stuff" | A kept moment: Cursor reset, about an hour from now. Waiting on that reset before the permit work. A note on Ada that she expects it, when a person with that name exists. Motivation to work on Brain2, very high (follow-through excitement 4). An action that this work is happening now. If a Screen Time pen's name is that work, or a declared app rule names the same activity, a key offers the open sitting as a block. The block is not painted until the key is tapped. Cursor standing for Computer Work is not a Brain2 block. No matching pen means no guessed length. |
| "All I've eaten or drank today is 2 cups of holiday coffee (mostly black) provided by Ada (so cute I love her)" | One drink on Intake, clock `unknown` (sometime today, before the message). The note says Ada made it, that BIM chat logged it, the quote, `Feeling toward Ada: warm`, and `exclusive-intake: nothing else eaten or drunk on YYYY-MM-DD before HH:MM.` Warmth is also a note on Ada when she is a person. |

A Screen Time proposal cites the pen. The passing BIMBY does not also note the line: a countdown and what someone else believes are not today's activity.

## Exclusive intake

The note line is the contract:

```
exclusive-intake: nothing else eaten or drunk on 2026-12-02 before 18:30.
```

A later pass that fills food or drink gaps should treat that stretch as empty. The Food BIMBY does not read it yet. **Planned:** the gap pass honors the line.

## Things that made me happy

**Planned.** A warm aside ("so cute I love her", "Ada made me holiday coffee") should be offered as a row on a running list of things that made me happy, and the same warmth should be something you can graph per person over time. The yield already keeps the warmth as a note on the person and on the intake. It does not make the list, and it does not draw the graph. The list does not exist yet.

## Files

| File | Role |
|---|---|
| `read.ts` (+ `.test.ts`) | Pure. `readYield` |
| `span.ts` (+ `.test.ts`) | Pure. `proposeOpenSpan`, from Screen Time pings and declared app rules |
| `apply.ts` (+ `.test.ts`) | The writes, and the lane through `sendToBim` |

A follow-up on that to-do ("doesn't need to be today, attach $99/year, add to expenses") is the Line Reply BIMBY (`lib/ingest/todo-amend.ts`, `line-reply.ts`), including the next line after BIM said "To do today: …".

Test: `npx vitest run lib/yield-bimby lib/passing-bimby/parse.test.ts lib/ingest/bim-lanes.test.ts`
