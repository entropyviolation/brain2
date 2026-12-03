# `lib/inbox-bimby/` — The Inbox Helper BIMBY

_Last mapped: 2026-12-02_

A **BIMBY** (small, single-job sub-agent) for the Inbox and Monkey brain tabs. For each captured idea it suggests where it goes, what it repeats, and what to clarify. UI: the **Inbox helper** foot key, painted by `components/inbox/helper/inbox-helper-dialog.tsx`. It is optional: nothing runs until the person presses Ask.

## Flow

POOL → PICK → CLEAN → REVIEW → USE.

_Last mapped: 2026-12-02_

- **Pool.** `context.ts`. The query is the idea's title, notes and tags. Candidates are every list (with a few of its item names), every open filed item, and every other idea still in the Inbox. Lists named with a whole sentence (`sentenceName`: over 64 characters or 9 words, such as a recipe step) are left out. Shared words are weighted by how rare they are across every list and item name (`rarityOf`, IDF). So a word in hundreds of names ("need", "new") counts for little and a rare one leads. `shortlist` keeps 12 lists (`L…`), 12 filed items (`I…`) and 8 Inbox ideas (`S…`). List vectors (`nomic-embed-text`) add a meaning score once they are warm. Items are not embedded.
- **Two passes.** `store.ts` `runInboxHelper`. First, word matches for every idea in scope at once, with no model (`rulesOnly`): about 0.4 s for 25 ideas. Then the smallest installed model (`readerModel`: the `route` rung, a 3b) reads each idea in turn, one rung, no climbing to bigger models. A card is replaced only when the model found something. Measured 2026-12-02: the old 14b path took about 30 s an idea, plus a 26 s load, and it climbed to the 30b whenever an idea had no match. The 3b takes 4–9 s an idea with another app's 14b on the same GPU. List vectors warm once per pass in the background. An idea read before they are ready uses word scores alone and never waits.
- **Clean.** `cleanHelp` keeps only shortlist refs, once each. A list the idea is already on is dropped. Refs written in prose become names. `exactMatches` finds same-title repeats with no model, as one line with every copy in `copies`. `tidyMatches` folds same-name lines. When a list and an item share a name, only the File line stays. `helpByRules` gives reasons from rare shared words only ("Shares lovelace."). It says "Close in meaning" only above `MEANING_LIST` (0.62) for a list or `MEANING_ITEM` (0.75) for an item.
- **Next steps.** `nextSteps` adds **Split** when a capture holds three or more short clauses split by commas, "and" or "then" (`splitParts`). It adds **Done** when a dated idea's day has passed, or when a "reminder … tonight" capture is from an earlier day. Clarify is always offered, so no card ends with nothing to do.
- **Review and use.** Cards are grouped by need: Duplicates, Past reminders, Split, Ready to file, Close matches, Needs clarifying. Each card has one best pick on the primary key, up to two others as chips, a five-block sure meter, and Clarify and Skip. **File** (`applyFile`) adds the list and takes the idea out of the Inbox. **Merge** (`mergePlan` + `applyMerge`) folds the idea and every same-title copy into the match through `lib/item-merge.ts`. **Split** (`applySplit`) keeps the capture as the first part and adds the others as Inbox ideas with the same time, door and pile. **Done** (`applyDone`) marks it finished and clarifies it. It does not run the completion popup or points. Each one calls `rememberWorld` first, so Cmd/Ctrl-Z undoes it. A card that is acted on folds away.
- **Scope.** The checked ideas, else every idea in view (search and slice apply). One pass reads 25 at most, with Stop. The queue lives in `store.ts`, so closing the dialog does not stop it.
- **Minimize.** The command line's state (`command`) and `minimized` live in `store.ts`. Minimize, or closing while it still works, leaves a dock key in the lower right. The dock shows what the helper is doing and opens it again where it was, even with the Inbox closed.

## Command over a whole list

_Last mapped: 2026-12-02_

`command.ts`. One typed line acts on every item on a list: `set that all the people on the list of "Heroes" are "People" items and clarify them`.

- **Read.** `readInboxCommand` is code only. It finds real list and type names written in the line, then decides which is which from the words around each. "on", "list of", "X list" mark a list. "are", "be", "into", "type", "X items" mark a type. "all the people on …" is a reference to the items, not a type. The longest name wins ("Book club picks" over the Book type). A type matches its name, plural ("People") or item label ("person"). `clarify`, "out of the inbox" and "remove from inbox" set clarify. "only the Inbox ones" and "inbox items" limit it to the Inbox.
- **Never guess.** A name that fits two lists or types, or nothing, comes back as keys. A key sends the exact `canonical` line or the line with the name swapped in, so it reads back without doubt.
- **Model only as a fallback.** `readInboxCommandLine` (`store.ts`) sends a line to the `pick` ladder only when the code found no list in it. `commandFromModel` puts the model's slots through the same resolvers, so a model cannot name a list or type that does not exist. The preview says when the model read it.
- **Plan.** `planInboxCommand` lists every item it touches. By default every item on the list gets the type, and the Inbox ones leave the Inbox. Items already right are counted and left alone. Lists that pin another type are named as a warning.
- **Apply.** `applyInboxCommand` sets `type` and then uses `clarifyInboxItems`, the same path as Mark clarified. Lists stay. Monkey brain is dropped. Before it writes, `inbox-view.tsx` re-plans on the live store. If the signature changed, it shows the new preview and writes nothing. One `rememberWorld`, so Cmd/Ctrl-Z undoes. The clarified items count toward Inbox credit and the sitting.
- List and type names come from `lib/lists-helper/resolve.ts`. List membership, All Items lists included, comes from `lib/lists-helper/membership.ts`.

## Rules this BIMBY keeps

- **Advice is not data.** Suggestions live in `store.ts` for the session only and are never written onto the task. Only File, Merge, Split, Done, Clarify and Apply change anything, and only on a key press.
- **Never invent a place.** A suggestion must name a shortlist ref. A command must name a real list and type. Neither can create a list, a type or an item.
- **Planned.** Remembering picks and skips like the Link BIMBY's feedback lessons; a Merge preview before folding; "Ask" on a single row; suggestions for tracking-log transfer; the phone Inbox; reading the cards most likely to be wrong first instead of in order.

## Files

- `types.ts`: `Candidate`, `FileGuess`, `MatchGuess`, `NextStep`, `HelperSuggestion`.
- `context.ts`: `nameOf`, `normalTitle`, `ideaText`, `rarityOf`, `sharedRare`, `sentenceName`, `buildPool`, `shortlist`, `exactMatches`.
- `suggest.ts`: `HELP_SCHEMA`, `HELP_SYSTEM`, `helpPrompt`, `cleanHelp`, `withExact`, `helpByRules`, `tidyMatches`, `splitParts`, `nextSteps`, `listEmbedTexts`, `helpTask`.
- `apply.ts`: `applyFile`, `mergePlan`, `applyMerge`, `applySplit`, `applyDone`.
- `command.ts`: `readInboxCommand`, `resolveTypeLoose`, `canonical`, `commandFromModel`, `planInboxCommand`, `applyInboxCommand`.
- `store.ts`: `useInboxHelperStore` (suggestions, run, command, minimized), `runInboxHelper`, `stopInboxHelper`, `readerModel`, `HELPER_BATCH`, `readInboxCommandLine`.
- `inbox-bimby.test.ts`, `command.test.ts`.

_2026-11-07:_ Lab page `/lab/inbox-bimby` (`components/Lab/InboxBimby/`): pick or type an idea, see where it would go. A dry run; nothing is filed or merged.
