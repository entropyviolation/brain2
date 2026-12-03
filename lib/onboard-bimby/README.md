# `lib/onboard-bimby/` — the Setup BIMBY

_Last mapped: 2026-11-30_

BIM's first-run walk through Brain2, and tours of its pages any time. It asks who you are, what Brain2 is for, your values, beliefs and goals, your ideal day, week, month and season, what you have to do today, tomorrow, this week and this month, your lists, your people, and whether you want coach texts. Each answer becomes a card of rows you check before anything is written. Each reply carries page keys that take you to where the things went.

It is all code. No model reads an answer and no model writes the copy, so the same words always give the same rows and nothing is made up. The copy is tailored in code from the profile: your name, and what you said Brain2 is for (`focus`).

## How it starts

- **First run.** A brand-new chat (no lines and no past conversations) on a device where setup has never run opens with BIM's welcome and an offer (`firstRunIntro`, called from `useFirstRunIntro` in `components/Bim/use-bim-chat.ts`, console and phone). Status is `offered`. "let's go" (or yes) starts. Any other line steps setup aside (`paused`) and is answered as usual. _Why not start straight away:_ the screen tests showed a first line like "ping" being taken as a name.
- **Any time.** "setup", "set up brain2", "tutorial", "onboard me", "get started" start it. "resume setup" picks up a paused walk. "restart setup" starts over (what was added stays).
- **Test run (your own account).** The line `asfgahefgeriuvgeurfasgre` (alone, any case; nonsense so nobody says it by accident) shows the first-run offer as a new person sees it, on your own account, with no test account (`trial.ts`). See "Test run" below.
- **Tours.** "tour" lists every page in the order that matters to you. "tour habits", "how do I use the to do page?", "explain goals" give one page. "take me to goals", "go to lists", "open data" also go there. "what's the plan?", "show me my habits" and "go to the gym" are left alone; only "… page" or "… tab" makes those a tour.

## Where it runs in a turn

`trySetup` runs in `sendToBim` (`lib/ingest/bim-chat.ts`, Trace stage `setup`) after a card reply and a line reply, and before corrections, the thread rewrite and every lane. While setup is `active` it owns every line **in its own chat** only.

_Last mapped: 2026-12-01_

**One chat.** The walk lives in the chat it started in (`SetupState.chatId`, the BIM chat's `openId`, passed as `sendToBim({ chatId })`). The first-run offer, "setup", a test run and "resume setup" set it. In any other chat, and on Telegram (no chat id), an active walk or an open offer owns nothing: the line is answered as usual and the walk stays where it is. "resume setup", "continue setup", "back to setup" or "setup" in another chat move the walk there; a bare "keep going" does not. Tours still answer anywhere. _Why:_ a new chat's to-do line ("help Carl with lease … add to today") was taken as the "about you" answer of a walk left open in an older chat and filed as three notes. A walk from before this change has no chat id, so it waits until "resume setup". So "no" is never read as a correction, an answer is never logged, and passing notes, cues, follow-through and learning never see it. A photo skips setup.

**Task and gibberish gate (Patch 3).** _Last mapped: 2026-12-01_ The walk never starts on a line holding a task: "ok help Marilyn with paperwork ASAP" is not a yes to the first-run offer. In an active walk, a line holding a task (ASAP, a to-do, "add … to …", "… list:", "remind me", a deadline; `holdsTask`) is not an answer, except at a To Do or list step: `trySetup` returns null, the line runs as usual, and the walk waits on its step. A keyboard mash (`isGibberish`: no vowels, five consonants in a row, or one 14-letter token) is asked again ("I didn't catch that."), never taken as a name or an answer. The test-run phrase is checked first, so it still works. _Why:_ an ASAP to-do line got "What do you value most?" (`docs/AGENT_LAB_TEST_PROPOSAL.md` F3).

## The walk (`script.ts`)

_Last mapped: 2026-12-01_

| Step | Asks | Becomes |
|------|------|---------|
| name | what to call you | the `who` note "My name is …" (a new name replaces the old note) |
| focus | what Brain2 is for (card of 10 checkboxes, or typed) | the profile that tailors the copy and the tour order |
| about | a few sentences about you | one `who` note per sentence; "I live in …" sets home for the Web BIMBY |
| values | comma list | Objectives on Home → Goals |
| beliefs | lines, commas, or `1.` `2.` `3.` even on one line | `note` notes ("I believe …"), one per belief |
| goals | sections: "this year: …", "this month: …", "someday: …" | Goals, each under the Objective it shares the most words with, else your first value, else "My goals" |
| habits-day / week / month / season | comma lists | habits at that frequency; "read 10 pages" and "gym 3x" are goal habits |
| todo-today / tomorrow / week / month | comma lists | To Dos (`createScheduledTodoTask`, the To Do panel's own record) |
| lists | "Books to read: Piranesi, Dune" | items on that list (made when missing) |
| people | "Marilyn - best friend" | `person` notes |
| coach | "8am and 10pm", "morning only", "no texts" | the Coach BIMBY's morning brief and evening check-in prefs |
| tour | — | what setup made, and keys to the pages, your focus first |

A belief numbered on one line (`1.` … `2.` …) is one row each. Commas and periods inside a belief stay with it, so Add files each belief. Short comma phrases still split.

On a card you can uncheck a row, edit its words, change its when (goal horizon, habit frequency, To Do day) or its list. Typing more while a card is open adds rows to the same card. Rows already in Brain2 start unchecked, with why ("you already have this habit").

Words at any step: "skip", "back" (drops an open card, or goes one step back), "undo" (drops an open card, or takes back the last card that wrote something and asks that step again), "pause setup", "stop setup", "where am i", "finish" (jump to the tour).

## Test run (`trial.ts`)

_Last mapped: 2026-11-30_

Say `asfgahefgeriuvgeurfasgre` in BIM chat. Your walk (status, step, profile, cards) is copied aside (`SetupState.trial.backup`) and the first-run offer opens. Then it is the real walk, with three guards so nothing you have is changed or removed:

- the name step never removes your "My name is …" note (the test name only tailors the copy);
- the about step fills an empty home but never replaces one;
- the coach step leaves your coach text times alone.

Every other write is additive, as always. Each write the test makes is kept in `trial.created` (and new lists in `trial.lists`). "finish", the last step or "stop setup" ends the walk and asks: **keep test** or **discard test** ("keep" and "take it back" work then too). "keep test" / "discard test" also end it at any point. Discard runs `undoCreated` over only those writes and removes lists the test made while they are empty. Either way the walk you had comes back. Saying the phrase again restarts the test and keeps the first backup.

**Tested:** `trial.test.ts`, on a seeded account: old name, home, coach times, habit and objective survive; take-back leaves exactly what was there; keep keeps; mid-walk discard; restarting keeps the backup. Not yet checked in the running app.

## Files

| File | Role |
|------|------|
| `parse.ts` (+ `.test.ts`) | Pure readers: items, name, focus, intents, setup words, `holdsTask`, `isGibberish`, habits, goals with horizons, list answers, people, home, clock times |
| `script.ts` | The steps and their copy, the card heads and when-options, the tours (`TOURS`, `readTourAsk`, `toursFor`) |
| `store.ts` | `useSetupStore` (`localStorage` `brain2-onboard-bimby`, per device): status, step, profile, cards, what each Add created, and a test run's backup |
| `apply.ts` | `applyRows`: writes checked rows through the stores' own doors, skipping what is already there. `undoCreated` takes a card back |
| `run.ts` (+ `.test.ts`) | `trySetup` (the state machine), `firstRunIntro`, `startSetup` |
| `trial.ts` (+ `.test.ts`) | The test run: `TRIAL_PHRASE`, `startTrial`, keep or take back (`tryTrialEnd`) |

The card is `components/Bim/onboard-card.tsx`. Page keys are `BimLine.go` / `goNow`, drawn by `components/Bim/go-keys.tsx`, through `lib/bim-go.ts`.

**Tested:** `run.test.ts` walks every step against the real stores: rows, dupes, a horizon changed on the card, more rows typed onto a card, undo, back, pause and resume, the offer stepping aside, the pitch said once, a second chat never caught in the walk, and a numbered belief answer filed as one note each on Add. `parse.test.ts` covers the readers, one-line goals and lists included, and a one-line `1.` `2.` `3.` belief answer.

**Checked in the running app (2026-11-30)**, on the test account below: the first-run offer on an empty chat; "let's go"; name; the focus card and its tailored pitch; about; values Added as Objectives (29 = 26 built-in + 3); a page key going to Home → Goals with BIM in the dock and the dock title bringing it back; goals typed on one line; a habit set to weekly on the card and written weekly; undo taking 3 habits back; "take me to to do" going there by itself, and the app's Back returning; "finish" with page keys in the person's order; "tour habits"; a plain "hi" after setup answered as usual; the — key. No console errors from setup.

**Fixed from that check:** the pitch was said twice after "let's go"; one-line goals ("this year: a, b. this month: c") merged into one row; card fields were drawn light by the Win95 field skin (`!important` now); the log did not follow a reply that replaced its "…" slot, or a send from a card key (`use-bim-chat.ts`); example answers were tap keys that would have filed the example as your habits (only the coach step's keys are answers now); undo named the step by its id. Every setup write carries the item source `{ surface: "bim", name: "Setup BIMBY" }`, so an item's History says where it came from and the "source unknown" warning stays quiet.

## Test account (dev only)

To see setup as a new person, the dev app (`localhost:3000`) has a local test account made with **Create account → New person. Start empty.** on 2026-11-30: username `bimtest8ab3`, email `bimtest8ab3@example.test`. The login is in `.env.test-account.local` at the repo root (git ignores `.env*`), as `BRAIN2_TEST_EMAIL`, `BRAIN2_TEST_USERNAME` and `BRAIN2_TEST_PASSWORD`. It is a separate, empty user; it does not touch user 1's data. Setup and the chat transcript are per browser (`localStorage`), so to see the first-run offer again, clear `brain2-onboard-bimby` and `bimchat-transcript` in that browser, or say "restart setup".

**Planned:**
- a model-written pitch when LLM is on, checked against the tour sheet so it cannot claim a feature
- People items (not only notes) from the people step, through People I Know
- coach prefs in undo
- the setup profile in the vault, so the phone and the Mac share where setup stopped
