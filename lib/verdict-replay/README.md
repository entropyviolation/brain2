# `lib/verdict-replay/` — Lines the person corrected, as test cases

_Last mapped: 2026-12-04_

The person's own next act is the label. A line sent again, a "skip all", an undo, a rejected card and a corrected
route each say the reply before it was wrong. This folder finds those in the BIM chat transcript and the stored
verdicts and turns each into a `TestCase` of a `verdict-replay` `TestRun` (`lib/test-runs/types.ts`). It is the code
half of the Verdict BIMBY in `docs/AGENT_LAB_TEST_PROPOSAL.md` §6 (item 6 of §7). Nothing here runs BIM.

## What counts

| Act | Rule | `expected` |
|---|---|---|
| sent again | The same line (lowercase, one space, no closing `?.!`), or the same line with more after it, sent again within 30 minutes of the last send. Each send that was sent again had a wrong reply. One correction per chain | "a different reply: sent N times in M min", and what the last send got when it differed |
| skipped | "skip all", "skip" or "skip: …" right after a reply in the same chat | "no card or question here" |
| undone | "undo" right after a reply in the same chat | "no write here (undone)", with BIM's "Undid …" as the note |
| card rejected | The latest verdict on a suggestion is `rejected` (`bimsuggest-verdicts-v1`, archive kind `suggestion-verdict`) | "not this card", with the person's reason |
| route corrected | A route verdict (`bimroute-verdicts-v1`, archive kind `route-verdict`) | the lane the person named |

Answers to BIM (`yes`, `ok`, `next`, a number, `skip`, `undo`) are never resends. A skip or undo is never itself
"the line before" a later skip. Every case's status is `fail`: the person said so. A resend keeps one neuron per
send, the wrong ones `error` and the last `ok`.

## Files

| File | Role |
|---|---|
| `transcript.ts` | `parseTranscriptText` reads the text export (`=== chat ISO`, `MM-DDTHH:MM YOU:` / `bim[kind]:` / `bim{status}:`); `fromChatRows` reads `bim-chat.jsonl`; `fromSyncedChats` reads the hub's synced chats (`lib/bim-chat-sync/`); `mergeSources` joins sources, the first winning a line two hold within 3 minutes. Pure |
| `find.ts` | `findCorrections`: resends, skips, undos, rejects, routes, newest first. `normLine`, `RESEND_WINDOW_MS`. Pure |
| `run.ts` | `toCase`, `toReplayRun` (the `verdict-replay` run), `keptRow` (one line of the kept set), `mergeTranscripts` (the text export wins; the JSONL adds only older lines). Pure |
| `verdict-replay.test.ts` | Paraphrased transcripts: "how many minutes until marilyn gets back?" sent 8 times, an undo after a mood, skip all and skip:, a lost turn resent, rejects and routes |

The page is the **Resends** view of `/lab/bim-tests` (`components/Lab/BimTests/ResendFinder.tsx`). The hub route is
`/api/bim-test-replay` (`scripts/bim-tests-replay-api.mjs`, owner only): GET hands over the transcripts and verdicts
raw, POST keeps or unkeeps one case in `data/verdict-replay/kept.jsonl` (gitignored). "Store as a test run" sends the
whole run to the archive, where `/lab/tests` reads it as **Verdict replay**.

On the 2026-12-01 export it finds 25: 16 resends, 8 skips, 1 undo.

_2026-12-04:_ The hub route also hands over the synced chats (`<userDataDir>/private/bim-chats.json`, Mac and iPhone,
cut to who, when, words, kind and status). The page reads them first and the old exports after
(`mergeSources(fromSyncedChats(…), mergeTranscripts(…))`), so the finder sees every chat since Dec 2 without a new
export. With them it finds 56 from the chats alone: 40 resends, 13 skips, 3 undos. A case's sheet makes it a test line
in `data/bim-test-sets/regressions.jsonl` (`POST { confirm }` / `{ unconfirm }`), which every scorecard run adds
(`lib/bim-scorecard/regressions.ts`).

**Planned:** the Verdict BIMBY running this each night; a reply's own question (the follow-through line) told apart from its filing,
so a skip marks only the question wrong.
