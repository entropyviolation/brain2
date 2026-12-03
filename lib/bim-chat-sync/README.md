# `lib/bim-chat-sync/` — BIM chats shared by the Mac and the iPhone

_Last mapped: 2026-12-02_

BIM chats used to live on one device only (`localStorage` `bimchat-transcript`). Now the hub keeps every chat
and every line, and the Mac app and the iPhone app each merge it into their own copy. A chat started on one
shows on the other. Lines from both interleave by time. Nothing is lost across a reload, an offline send, or the
device caps (400 lines a chat, 200 chats).

## Files

| File | What it does |
| --- | --- |
| `merge.mjs` | The merge rules, in plain JS so the hub and the app run the same code. Chats join by id, lines by id inside their chat. The higher `rev` of a line wins. A `waiting` slot is never taken. A name: later `namedAt` (your rename or clear), then later `metaAt` (the Title BIMBY). Tombstones for deleted chats and cleared lines. A deleted chat's copy goes to `kept` and is never pulled. `sortLines` keeps a reply right after the line it answers. Every change gets the hub's `seq`. |
| `store.ts` | What this device still owes the hub, in `localStorage` `bimchat-sync` (outside the vault): `dirty` line ids with their `rev`, `orphans` (whole lines a cap dropped before the hub answered), `gone` tombstones, per-chat stamps (`origin`, `namedAt`, `metaAt`, `archivedAt`), and the pull `cursor`. `noteChatGone` and `noteLinesGone` are called by `useBimChatStore.dropConvo` and `clear`. |
| `sync.ts` | The engine. Watches `useBimChatStore`: a new or changed line is dirty, a name change is stamped. Pushes (debounced, retried with backoff when offline). Pulls on open, on focus, and every 20 s while BIM is open (`useBimChatSync`, mounted by `ConvoKeys` in `components/Bim/convo-list.tsx`). Merges a pull in without touching a waiting slot or a line changed here and not sent yet. A chat it holds only part of is fetched whole. |
| `merge.test.ts`, `sync.test.ts` | The rules, and two devices on one hub: Mac to phone and back, waiting slots, offline across a reload, the cap, delete and clear, rename against a BIMBY name, Make secret. |

The hub is `scripts/bim-chats-api.mjs` (`GET`/`POST /api/bim-chats`), in both `cogs-dev-server.mjs` and
`cogs-prod-server.mjs`. File: `<userDataDir>/private/bim-chats.json`, per user, gitignored, written tmp + rename.
The Mac uses this origin. The iPhone app uses the Mac it last reached (`phoneHubRoute()`); none yet counts as offline.

## Rules worth knowing

- **Unsent is visible.** A line in the store with no `rev` has never reached the hub. The hub's `ok` writes the `rev` in. So chats from before sync go up once, whole, on the first push.
- **Never drop an unacked line.** A cap that drops a dirty or unsent line moves its whole copy to `orphans` until the hub answers.
- **Where a chat began.** `origin` is `mac` or `iphone`, set by the first device that sends the chat. Lines carry `from`. The chats list shows the origin as a small tag and ends with the sync state.
- **Deletes stay deleted.** A chat deleted on one device leaves the other on its next pull, unless a turn is still running in it; then it goes after.

**Planned:** the always-on phone hub (`scripts/phone-hub.ts`, port 8787) does not serve `/api/bim-chats` yet. The iPhone app syncs chats only through the Mac dev or prod server.
