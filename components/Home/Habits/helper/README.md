# `components/Home/Habits/helper/` — Habits BIMBY chat

_Last mapped: 2026-12-01_

The **Chat** key in the desktop Habits header (right of Settings) opens a dialog titled **Habits BIMBY**.
Logic and reasoning: [`lib/habit-helper/README.md`](../../../../lib/habit-helper/README.md),
[`docs/HABIT_HELPER.md`](../../../../docs/HABIT_HELPER.md). Nothing is saved until **Accept**.

| File | Role |
|------|------|
| `habit-helper-key.tsx` | The Chat key (`.habit-chrome-btn.hh-key`). Loads the dialog on first press. Mounted in `tracker/habit-desk-header.tsx` |
| `habit-helper-dialog.tsx` | Transcript, compose well (Enter sends, Shift+Enter a new line), starter chips (a pick fills the well and focuses it), **Flow lab** door (`/lab/habit-helper`), Clear, Skip on an open why-question. Each line is a memoised `LineView`, so typing does not redraw the transcript |
| `proposal-table.tsx` | Per BIMBY line: ask keys (pick the habit), then one card per change: habit and day, change (old → new), why, Book, and the words, with the keys in a right-hand column when the card is 560px or wider and under it when narrower (a container query, so BIM chat stacks). A line with nothing open skips building the habit list. _2026-12-01:_ cards replaced the five-column table, which squeezed to one letter wide inside BIM chat. A value edit opens in place, sized to its text like the keycap it replaced. After Accept a card shows **Open day** (`habit-day-popup.tsx`) and, for a reading row, **Open book** (the Book's item detail; the id comes from `line.books`, set by Accept, else the matched Book, else a title match) and a **Reasons** link; every part is editable before Accept (habit, day, done/undone, amount, note, reason, start/end time); ask keys end in **Other…**, a search over all habits; **Accept**, **Neutral**, ×, **Accept all N**, **Neutral all**. _2026-11-11:_ Neutral writes the same row and marks it `ok`, never a good example (`lib/accept-grade.ts`) |
| `habit-day-popup.tsx` | The habit's day from a card: `HabitSourceDetail`, the same detail a cell double-click opens, read live, with the cell's change log and its "Accepted from BIM chat" note |
| `reasons-view.tsx` | One habit's recorded reasons with days, themes and common words (last year) |
| `habit-helper.css` | A small BIM console: silver mill frame with a nameplate and power lamp, the transcript and compose well on CRT glass in BIM's ink, house keycaps (silver, grey modifier, navy primary for Accept, Accept all and Send). The cards wear the same dark glass here and in BIM chat. Teal for go, violet for a miss or a why-question (never yellow) |
| `habit-helper.test.tsx` | Writes nothing before Accept; Accept writes one row; Accept all; a miss keeps its reason; shorthand names; a BIM keyword connection writes the trigger and its source row |

## How it behaves

_Last mapped: 2026-12-04_

- **On open, once a day:** today's open habits (the six with the most specific nudge first, the rest counted),
  then the first why-question if one is due.
- **A why-question** has a violet rule. The next statement is the answer, kept word for word, unless it reads
  as a log. A question, a stats request or a bulk mark is answered instead, and the why-question stays open
  with a line saying so. Answering asks the next one, up to three a day.
- **Questions about the record** are answered in code, with no rows: "which habits do I complete the most/least?"
  ranks the ended days of the window; "check my BIM chat logs for habits I looked over this week" reads the
  person's own lines and offers a row per completion the cells do not have (`lib/habit-helper/insight.ts`).
- **Marking many habits** ("mark all daily habits done today", "mark water and stretch missed yesterday because I
  was sick") makes one row per habit, from the same code a log line uses (`lib/habit-helper/bulk.ts`).
- **BIM keyword connections** ("propose new BIM chat keyword connections for my habits") find repeated whole BIM
  lines a habit does not listen for yet and offer habit ← phrase. Accept adds the keyword and its BIM Keywords
  row, the same fields the habit form writes; the phrase is editable on the card (`lib/habit-helper/connections.ts`).
- **Ambiguous words** show one key per habit plus **Other…** (search all habits); the pick becomes a row. A habit that needs an amount shows "How much?" on the row.
- **"Delete all existing habits"** (or "all built-in habits", "all habits I have never completed") gets a list of the habits and "Are you sure?". Typing "yes, delete them" deletes them; anything else keeps them. No row, no Accept key: the typed yes is the confirm (`lib/habit-helper/purge.ts`).
- **Decided rows** stay, marked Accepted or Dismissed. A dismissed row greys. The transcript is per device (`localStorage` `habithelper-chat-v1`).

## Redesign, 2026-12-01

The dialog was cool paper with its own `.hh-cap` key, a second word-key shape the style guide rules out, and
the cards were white here and dark in BIM chat. It now matches the house: the keycap from
`docs/DESIGN_STYLE.md` → Keycaps, the BIM console's glass and DotGothic ink, and one card look in both places.
Nothing it does changed: every key, field, edit, popup and test hook (`.hh-row`, the key words) is the same.

## Not yet

Phone shell; reminders (**Planned**).
