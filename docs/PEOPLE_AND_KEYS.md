# People and keys — auth and more than one kind of user

_Last mapped: 2026-12-05_

**Planned.** Nothing here is built except the seams named in
"What already exists".

Brain2 is open-source software: a philosophy multitool and a brain
experiment. It started as one person's instrument. **As of 2026-12-05 the
intent is more people**, starting with people the owner trusts, each with
a vault of their own. This file says how to get there without breaking
the house.

## Trusted circle first (2026-12-05)

The first other users are friends and family of the owner, not strangers.
They get their own vault (an `owner` of their own, in the table below), not
a window into the owner's. That changes how every room is built:

- **Nothing personal in code.** Names, phrasings, places, activities, and
  thresholds come from the person's data or settings. A build or env value
  is the same for everyone who runs that build, so it is the wrong home for
  one life. `lib/close-names.ts` shows the shape: close names come from each
  person's own Close People rows, and env is only the owner's fallback.
- **A rule names a class, not a sentence.** A router or parser rule must
  cover a kind of line. Add its golden turn with a name from the approved
  example list, and check a second phrasing.
- **Compose before you build.** A new room is a module over items, lists,
  and types (`docs/MODULE_PLATFORM.md`), so another person can bend it. A
  private store per room is the exception and says why.
- **Defaults are settings.** A number tuned on one life is a default the
  person can change, and learned from their data where it can be
  (`docs/BIM_SIGNALS_PLAYBOOK.md`).
- **An empty vault works.** Every screen and BIMBY must make sense on day
  one with no history. The `testpilot` account (`docs/TEST_ACCOUNT.md`) is
  the check.
- **Items stay free.** Type rules shape and suggest. They do not reject a
  save: `validate` rules are advisory (`lib/item-types.ts`).

## The stance

1. **The vault belongs to the person, not to a server.** Auth unlocks a
   vault. It does not grant the vault. A person who never signs in loses
   nothing. Solo, offline, no account stays the default forever.
2. **Identity is a key, not an email.** A vault is opened by a key the
   person holds (passphrase-derived, or a device keypair). A server, if one
   ever exists, stores ciphertext and cannot read the map.
3. **A share is a dated map, not the territory.** Another person never
   sees "the vault". They see a lens: named stores, a date range, a level
   of detail, an end date. Every share says what it leaves out.
4. **Every writer is named.** A row records who or what wrote it — the
   owner, a companion, a device, a model. The miss between what was
   proposed and what was kept is data for the loop.
5. **A model is a user type, and the weakest one.** It proposes. It never
   writes. This is the Links proposal inbox pattern
   ([`LINKS_REDESIGN.md`](LINKS_REDESIGN.md)), promoted to a law.

## User types (Planned)

| Kind | Who | Can |
|------|-----|-----|
| `owner` | The person whose vault it is | Everything. Grants and revokes. Only kind that holds the key. |
| `companion` | A friend, therapist, coach, partner | Read the lenses granted. Leave notes in a margin store. Never edits the owner's rows. |
| `device` | The owner's phone, a Shortcut, the Telegram hub | Append through the ingest door only (`lib/ingest/`). Revocable per device. |
| `agent` | A language model or script | Read an exported snapshot. Return a proposal file. Writes nothing without the owner's accept. |
| `guest` | Anyone trying the app | The Demo vault only (`brain2-demo-*`). |

Roles are kinds plus grants. No role ladder, no admin tier. A grant is
`{ lens, from, until, detail }` and is shown in the screen words, not as a
permission code.

## What already exists

- **A vault per user on one Mac.** `lib/user-scope.ts` (since 2026-11-30)
  maps every storage key, IndexedDB name, and hub call to the signed-in
  user. The hub keeps each user's files under `data/users/<id>/`.
- **Vault scoping by prefix.** Live (`brain2-*`) vs Demo (`brain2-demo-*`)
  in `lib/storage-keys.ts`. This is already one vault per profile. A vault
  per person generalizes it: `brain2-v:<vaultId>-*`, with Live as the
  unnamed default so no existing key moves.
- **Capture origin.** `lib/capture-origin.ts` stamps how an idea entered.
  The writer stamp ("who") sits beside it ("which door").
- **Proposal inbox.** Links import and accept: the `agent` kind, already
  working.
- **Seam types.** `lib/people-and-keys.ts` names the kinds and the grant
  shape. Types only. Nothing imports it yet.

## Must fix first

`lib/mobile-auth.ts` gates the mobile Home shell with hardcoded
`admin` / `admin`. That is a placeholder, not auth. It must be replaced
before any build is served beyond localhost, and before any second kind of
user exists. The open-source repo publishes those values.

## Build order (Planned)

1. Writer stamp on new rows (`writtenBy`, defaults to `owner`). Old rows
   read as `owner`. No migration.
2. Vault id in `storage-keys.ts`, Live stays the default unnamed vault.
3. Local key: encrypt the vault at rest behind a passphrase. Lose the
   passphrase, keep the backup — say so plainly at setup.
4. Replace `mobile-auth.ts` with the vault key. Pair devices as `device`.
5. Lens export: a signed, dated, read-only slice for a `companion`.
6. Optional sync relay that stores ciphertext only. Self-hostable.

**Planned (2026-11-02).** The writer stamp in step 1 is the same word as the block authorship marks (you, a model, a person, copied) in [`STREAM_LOG_PLAN.md`](STREAM_LOG_PLAN.md) section 4. Person aliases and merge are section 8.

## Refused

- Accounts required to use the app.
- Telemetry, ad identity, or a social graph built from the vault.
- Data across people's vaults.
- An `agent` that writes without an accept.
- A companion who can see what the owner did not grant, or a share with no
  end date by default.
