# `lib/phone-sync/` — iPhone data into the vault

_Last mapped: 2026-10-25_

The shared core for automatic phone sync. Plan: [`docs/PHONE_SYNC_PLAN.md`](../../docs/PHONE_SYNC_PLAN.md). Agent briefs: [`docs/phone-sync/`](../../docs/phone-sync/README.md).

Status (_Last mapped: 2026-10-28_): the core, the Mac Messages and call-history readers, and the iOS location upload are built. The hub loads both readers and, when `BRAIN2_CAPTURE_BOX_URL` is set, starts the location drain. Settings → **Phone sync** (`components/Settings/imports/PhoneSyncPanel.tsx`) lists every source, its permission, and the last run. Texts, calls, and location can be turned off (`enabled.json`); the hub reads that on the next tick. The panel reads the run log through loopback `/api/phone-sync` and does not show message bodies. Health is imported on the iPhone (the whole history, one month at a time). The Mac hub does not read Health. Phone Screen Time, email, and DMs are listed and not built.

## Flow

```
reader.read(cursor) ─► records ─► archive.appendMessages (bodies, on disk)
                                 └► applyPhoneRecords (Tracking rows) ─► hub flushes the vault ─► cursor moves
```

`runner.ts` does that order on purpose: archive, then apply and flush to the vault, then cursor. A crash re-reads; it never skips.

## Files

| File | Job |
| --- | --- |
| `types.ts` | `MessageRecord`, `CallRecord`, `PhoneSyncRun`. Readers produce these. |
| `handles.ts` | One spelling per phone number (`+15551234567`) or email. Bare 10 digits get `+1`. |
| `contact-names.mjs` (+ `.test.ts`) | _Last mapped: 2026-11-12._ The hub's names for texting numbers, read only from the Mac's Contacts databases (`node:sqlite`, cached ten minutes). `/api/phone-texts` sends `names` for the handles in its rows, so a person item with no number saved still gets its texts. No access: no names. `normalizeHandleMjs` matches `handles.ts` (tested). |
| `people.ts` | Match a party to People I Know: saved phone/email first (`personProfile.phones` / `emails`), then the Contacts name through `resolveName`, else the number. |
| `ids.ts` | Entry id from the source id, and the stamp `generatedBy: { kind: "phone-sync", id: "<source>:<sourceId>" }`. |
| `to-entries.ts` | Texts → instants on iPhone Texts. Calls → intervals on iPhone Calls, sliced at midnight; missed calls are instants. Exact clocks. `mergePhoneEntries` skips ids already there or deleted. |
| `person-links.ts` | Phone number ↔ Person. Pure. `relinkPhonePens` names each iPhone Texts / Calls pen after the person whose saved number it is, and stamps `personId` + `handle` on it. App side: `lib/phone-person-links.ts`. Built 2026-10-23. |
| `text-people.mjs` | _Last mapped: 2026-11-22._ `tallyTextPeople`: per one-to-one handle, texts in and out since a floor and the last one. Two-way handles only; groups are left out. Counts only, no bodies. Served by `/api/phone-text-people?days=183` (with Contacts names) for `lib/texts-people-bimby.ts`. |
| `write.ts` | `applyPhoneRecords`: the one door into the tracking store. Pen ids match the BIM `text:` / `call:` verbs (`iphone-text-<slug>`), so both share a person's pen. |
| `archive.ts` | Node only. `data/phone-sync/messages.jsonl` (full bodies, append-only, deduped), `cursors.json`, `runs.json` (last 200), `enabled.json` (a missing key stays on). |
| `runner.ts` | Reader registry and `runPhoneSync`. A reader error is logged and the cursor stays put. `enabled` returning false skips that reader and writes no run. |
| `status.ts` | The Settings row list (title, permission, which ones switch) and `latestRun`. No disk. |
| `readers.ts` | Node only. The list the hub runs. Each Wave 1 agent adds one line. |
| `calls.ts` | `ZCALLRECORD` row → `CallRecord`. Core Data time (seconds since 2001-01-01), service name, and the cursor `"pk:<Z_PK>"`. Any duration counts as answered. Pure. Built 2026-10-22. |
| `calls-reader.ts` | Node only. `callsReader`: opens `CallHistory.storedata` read-only (`node:sqlite` via `process.getBuiltinModule`), 1000 rows past the cursor in stored order (`Z_PK`). A cursor past the last key (a rebuilt file) starts over. `BRAIN2_CALLS_DB` overrides the path. Loaded by `readers.ts`. |
| `messages.ts` | `chat.db` row → `MessageRecord`. Apple time (nanoseconds since 2001, or seconds on old rows), `attributedBody` typedstream → text, group members. Tapbacks and group events map to null. Pure. Built 2026-10-22. |
| `messages-reader.ts` | Node only. `messagesReader`: opens `~/Library/Messages/chat.db` read-only (`node:sqlite` via `process.getBuiltinModule`), 1000 rows past the ROWID cursor. Reads integers as bigints, since nanosecond dates pass 2^53. `BRAIN2_MESSAGES_DB` overrides the path. Needs Node 22.13+. Loaded by `readers.ts`. |
| `location.ts` | iPhone location batches → Location rows. This is the primary location share. A closed visit is a block, sliced at midnight, with no title: the pen name is the label, as `gps:` rows always were. _Last mapped: 2026-11-30._ It used to write the title "visit"; `relabelOldLocationRows` strips that exact word from old rows and moves auto legs off the old Car / Plane pens onto Transit, on every apply. A half-known visit is an "arrived" / "left" instant; a significant move is a "moved ±N m" instant. Pens follow `gps:`: a pen's own place (pin, attached coordinates, zip), then a named repeated place, then the pen earlier visits at that spot sit on (within 150 m), then a coordinate-named pen, else a new coordinate pen. The past-visit step finds a coordinate pen renamed before renames kept coordinates. An unknown move goes on one fixed "On the move" pen (`phone-location-moving`). `applyLocationBatch` is its own door, since `types.ts` has no location record. Built 2026-10-22. The visit's coordinates stay on the row's stamp (`location:visit:…:lat,lon`). |
| `place-ask.ts` (+ `.test.ts`) | _Last mapped: 2026-12-01._ “When did I last go to Sprouts?” and “when was the last time I went to the beach?” The chat lane `place-visit` calls `answerPlaceVisit`. The place is looked up near the Home pen (Photon) and matched to those visit coordinates; a pen whose own name is the place matches too. The reply includes the coordinates. A stay on the Home pen is home, so living in Ocean Beach is not a trip to the beach. _2026-12-01:_ “when was I last at Target?” is asked this way too. It had gone to the Ask, which answered from a friend’s text (“I’m just going to target”) instead of the visit the day before. That loose form (“last at / in”) is let go when neither the map nor a pen knows the place, so “when was I last in a good mood” still reaches the Ask. The answer names the store’s street and neighborhood from the map (“Target (3245 Sports Arena Boulevard, Midway District, San Diego)”), since a chain has many. Right after it, “which Target was it? what neighborhood?” (`answerPlaceFollowUp`) looks up that stop’s coordinates (Photon reverse). Checked on the real vault: Target, Mon Nov 30, 12:26 to 12:38 PM, Midway District. |
| `location-share-order.ts` | _Last mapped: 2026-10-28._ Order is iOS app, then BIM. A Live Location update paints only when the phone share did not happen, Settings has location off, or the last iOS time is more than 12 hours from the sample. A typed `gps:` still paints. |
| `health.ts` | _Last mapped: 2026-10-28._ Apple Health pages. `healthPages` walks from the oldest sample to now, 30 days at a time, with no recent-day cap. A page becomes daily totals (steps, walking and running distance, flights, active energy, heart rate), sleep mornings, and Exercise workouts. A logged morning is left alone. Re-reading a page writes nothing new. |
| `health-apply.ts` | Lands one page in the sleep log, the Activity grid, and `health-store.ts`. Takes `HealthMergeOptions` (walks on or off, shortest walk, place names). |
| `walks.ts` | _Last mapped: 2026-11-10._ Walks that were never a workout. Reads the page's `stepMinutes` (steps and meters per minute, merged across iPhone and watch). A minute counts at 60 steps; a stop of up to 2 minutes stays inside the walk; a walk is kept at the shortest length set (5 minutes by default) and only after it has been over for 5 minutes. 140 steps a minute or more is a run. `walkEntries` paints free Activity minutes only. `tagHealthPlaces` adds the place to a bare automatic title. Notes start with `WALK_SOURCE_NOTE`; `withWalkSourceNote` adds it to old bare-stats notes. Pure. |
| `health-store.ts` | Daily totals and the ledger of mornings this import wrote. Persist key `health-import`. |
| `location-transit.ts` | _Last mapped: 2026-11-30._ Transit legs from visits. A leave followed directly by an arrive becomes a Location block from leave to arrive on the one **Transit** pen (`loc-transit`, made on first use; a pen already named Transit is reused), note `from A to B` (place names, else coordinates). The mode is not guessed. It used to pick Car or Plane by speed; the person asked for Transit only, since a car, bus, train and plane look alike from two visits. Speed still decides whether it is a leg: plane-like legs and 12 to 180 km/h are kept, slower is skipped. `applyLocationTransit` in `location.ts` runs after every batch, skips ids already written or deleted, and skips a leg that overlaps a Location block the person painted. **Planned:** use flights and trips already in Brain2 (Plan items, BIM `transit:` lines) to name a leg's mode. |
| `location-drain.ts` | Node only. `startLocationDrain` pulls sealed batches from the Oracle box (`GET /uploads?kind=location`), opens them, applies, flushes, moves the `location` cursor, then acks that kind only. Started by the hub when `BRAIN2_CAPTURE_BOX_URL` is set. |

**Planned** (_Last mapped: 2026-10-31_): a `patch-drain.ts` beside `location-drain.ts`. It would pull sealed phone patches (`GET /uploads?kind=patch`) from the temporary Oracle relay, apply them through the same patch path as `/api/persist`, then ack. Not started. Design and open questions: [`docs/ORACLE_INTERIM_SYNC.md`](../../docs/ORACLE_INTERIM_SYNC.md) → Tier 2.

## Rules that keep it safe

- **Bodies stay out of localStorage.** The origin holds ~5 MB for every key together. Tracking rows keep a 120-character preview; the full body is in the archive. `data/` is in the nightly backup, which is encrypted ([`docs/BIM_BACKUP.md`](../../docs/BIM_BACKUP.md)).
- **The stamp id is per record.** `lib/vault-guard.js` drops rows of a generated batch that a fresher snapshot left out. A per-day or per-source batch would let a desktop that saw fewer texts delete the rest.
- **Deleted stays deleted.** A row in `removedEntryIds` is never written again.
- **Synced rows are exact.** No `precision: "estimated"`. The BIM verbs stay estimated.

## Location

_Last mapped: 2026-12-01_

The iPhone app shares location first. BIM Live Location is the backup, not a second writer beside the phone. The hub tells ingest when Settings has location off (`setIosLocationShareUnavailable` in `scripts/phone-hub.ts`), and then a Live Location update paints. While the phone has shared within 12 hours, or the sample sits inside an iOS visit, that update is ignored. A typed `gps:` still paints.

**Planned:** the app does not yet tell the Mac that recording is on except by the batches it uploads. Until the first batch lands, BIM still paints. There is no separate “recording” heartbeat from `LocationPlugin.swift`.

Brief: [`docs/phone-sync/03-location.md`](../../docs/phone-sync/03-location.md).

```
LocationPlugin.swift ─► queue file on the phone ─► seal ─► POST /upload (Oracle, scripts/capture-upload.mjs)
                                                         └► location-drain.ts ─► applyLocationBatch ─► flushTracking ─► ack
```

- Location does not go through `runner.ts`: `PhoneRecord` has no location type and `applyPhoneRecords` writes only texts and calls. The drain keeps its cursor and run log in the same `archive.ts` files, under the `location` source.
- Ids come from the event (`pt:<ms>:<lat>,<lon>`, `visit:<arrive>:<leave>:<lat>,<lon>`), so a batch the phone re-sends writes nothing new.
- The arrival and the closed visit are two events with two ids. iOS reports both, so a visit you left shows an "arrived" instant plus the block.
- Visit blocks are added beside existing Location blocks, not painted over them. A hand-made block in the same minutes stays, and the two overlap.
- A new visit feeds the repeated-place clusters (`lib/ingest/gps-places.ts`). Moves do not; they are too coarse.
- A last-place question (“when did I last go to Sprouts?”, “when was the last time I went to the beach?”) is answered from these coordinates (`place-ask.ts`), not from the pen's name. The spot is in the stamp even when the pen is still called "arrived".

## Health

_Last mapped: 2026-10-28_

The iPhone app imports Apple Health. It does not write HealthKit, and the Mac hub does not read it. Recent days sync on their own (see **Walks and automatic sync**). On `/mobile/`, **Import all history** asks for the types below, finds the oldest sample, and reads forward to now in 30-day pages so a long history is not one query.

Included: steps, walking and running distance, flights climbed, active energy, heart rate (daily average, min, and max), sleep, and workouts.

- Sleep fills an empty morning on the sleep log. A morning you already logged stays.
- Workouts paint Exercise on Activity, sliced at midnight. The id is the Health sample, so a second import adds nothing.
- The other types are one row per day in `health-store.ts`.

A page shows its month and how far along the run is. The result says how many days, nights, and workouts were imported, that nothing new was found, that Health returned nothing, or that access is off. Real HealthKit data needs the iPhone app. The browser control only says the import runs there.

Brief: [`docs/phone-sync/04-health.md`](../../docs/phone-sync/04-health.md).

## Walks and automatic sync

_Last mapped: 2026-11-10_

Before this, Health reached Tracking only when **Import all history** was tapped, and a walk showed only if it had been started as a workout. Now the iPhone app syncs on its own and finds walks in the steps.

- **When.** `lib/mobile/auto-track.ts` runs when the app opens, when it comes to the front, and every five minutes while open, once the Mac's data has loaded. Each run reads from two days before the last run through now (a week back the first time). Nothing runs in the background. Health keeps the record, so the next open catches up.
- **Walks.** A walk goes on Activity → **Walking** (`act-walk`, no tags; whether walking counts as exercise is set in pen settings). A run goes on Exercise, titled Run. Notes say where the block came from, then the steps and the distance: `Autocreated from Apple Health step data.` / `2,571 steps · 1.9 km` (_Last mapped: 2026-12-02_). The person asked for the source line so an automatic Walk reads as automatic. Blocks written before it get the line once, through the Tracking store migration to v16 (`withWalkSourceNote`); a note the person edited is left alone.
- **Tracked time wins.** A walk never covers minutes already on Activity: hand paint, a clock, a workout, or sleep. It keeps the free pieces that are still long enough. A workout is landed first, so it keeps its minutes.
- **Ids.** `walk:<date>:<start minute>`. A second read writes nothing, and a deleted walk stays deleted.
- **Place names.** A walk or workout whose title is still the automatic one gets the Location block within 10 minutes of its start and end: `Walk · Home → Park`, `Yoga · Studio`. A coordinate pen and **On the move** are not names. Location can land later; the next sync adds the name then. A renamed block is left alone.
- **Location without a relay.** `LocationPlugin.swift` keeps a journal of the last 2,000 events. The automatic sync reads the journal and calls `applyLocationBatch` on the phone, upload set or not (_Last mapped: 2026-11-30_). It used to skip when an upload was set, and with the hub not draining, nothing landed. If the hub lands the same events, `applyLocationBatch` skips ids already present, so a place never gets two pens. Each run also re-reads the 20 journal rows before its cursor, so a trip that left before the last run still pairs with this run's arrive. It also reads the unsent upload queue (`readQueue`, up to 5,000 events). With a relay set and the box out of reach, that queue is older than the journal, so it backfills Location. Reading it removes nothing.
- **Switches** are on the phone (`brain2-auto-track` in localStorage): Tracking settings → General → iPhone auto tracking, and the Health card.

Not checked on a phone yet: that Health splits a long step sample across the minutes it covers. If it puts the whole sample in one minute, walks recorded only by the iPhone would be missed and the reader needs raw samples.

**Planned:** HealthKit background delivery, so a walk lands without opening the app. It needs the background-delivery entitlement. A visit still in progress is an "arrived" instant until iOS reports the departure.

## Hub

`scripts/phone-hub.ts` → `startPhoneSync()` loads `readers.ts`, and with at least one reader runs every `BRAIN2_PHONE_SYNC_SECONDS` (default 60, minimum 15). Each tick keeps reading while a source still returns rows, so the first run catches up in one go. It logs each run and calls `flushTracking` after a run that wrote rows. A source whose `enabled.json` entry is `false` is skipped for that tick. The location drain uses the same file: off means it waits and does not pull.

_Last mapped: 2026-11-01_ The hub also starts **browser sync** (`startBrowserSync`): Chrome history from every profile, every `BRAIN2_BROWSER_SYNC_MINUTES` (default 15), into `data/chrome-history-inbox/`. See `lib/chrome-history-reader.ts`. It is not a `PhoneReader`: visits go to the app's IndexedDB, not Tracking rows.

_Last mapped: 2026-11-01_ **Full Disk Access.** Texts and calls fail with "unable to open database file" when the process running the hub lacks it. Under launchd (`com.brain2.hub`) that process is the `node` binary the plist names, so grant Full Disk Access to that binary (its real path, e.g. `/opt/homebrew/Cellar/node/<v>/bin/node`). Started from a terminal, the terminal app needs it. On 2026-11-01 the hub here had been failing every tick since about 2026-10-30.

_Last mapped: 2026-11-02_ **Calls arrive late.** The iPhone's calls reach the Mac's call history out of order: on 2026-11-01 two 14:13 / 14:14 calls landed after a 14:15 FaceTime row. The old cursor was the call time (`ZDATE`), so the hub had already read past them and never logged them. The cursor is now the row key `Z_PK`, which follows the order rows were stored. An old time cursor reads as a fresh start; the re-read on 2026-11-02 wrote the 4 calls it had missed and nothing else.

_Last mapped: 2026-10-22_ Texts older than `BRAIN2_PHONE_SYNC_TEXT_DAYS` (default 30; `0` keeps every text out) stay in the disk archive only and do not become Tracking rows (`inTrackWindow` in `write.ts`). Tracking lives in localStorage, and one Mac had 302k texts back to 2018. Calls always count.

_Last mapped: 2026-10-22_ **Hub storage.** `scripts/phone-hub.mjs` loads `phone-hub-polyfill.mjs` natively, and `phone-hub.ts` loads it again through jiti. That makes two module copies. `fillLocalStorage` and `dumpLocalStorage` must use the installed `globalThis.localStorage`; before this fix, the stores started empty and nothing the hub wrote reached the vault. Each sync pass also calls `rehydrateFromDisk()` first, so app edits made in between are not refused by the vault guard.

_Last mapped: 2026-10-22_ **Tracking key only.** Phone sync and the location drain flush through `flushTracking()`, which pushes only the Tracking persist key (`timegrid-store`). The hub fills every store from disk, and a full dump would send its copy of stores the app changed in the meantime. The vault guard refused those (tasks, points, baby-animals) on the first run with the dev app open. Telegram ingest still flushes every key, since it can touch several stores.

## People links

_Last mapped: 2026-10-23_

The link is the number saved on the Person. Numbers live in the Person type's **Phone Number** attribute (`attributes.phone`, type `phone`, several allowed), mirrored to `personProfile.phones`; emails in `personProfile.emails`. `personPhoneNumbers` (`lib/people-i-know.ts`) reads the attribute first. A Person type saved before the attribute existed gets it on load (`withPersonPhoneAttribute`).

- **Ways in.** Person detail → Phone numbers / Emails (suggests numbers no one has yet), or the Phone Number attribute in any list or table. Pen settings → Person, on iPhone Texts and iPhone Calls pens. Data → Texts → a relationship page → Person in Brain2 (link, unlink, or create a new person with the chat's numbers). All end in `lib/phone-person-links.ts`. `lib/people-sync-runner.ts` renames the pens on every task or scope change, so an edit anywhere reaches them.
- **One number, one person.** Linking a number takes it off anyone else.
- **Pens are renamed, not merged.** A linked pen keeps its id and its rows; it gets the person's name, `personId`, and its `handle`. Nothing is re-written, so the hub's union by id has nothing to fight. A person with an old name pen and a number pen shows two pens with one name.
- **Renames keep one pen.** `penFor` in `write.ts` picks the pen linked to the matched person before the name-derived id, and each sync renames linked pens. `personTimePenIds(person, scopes)` counts every linked call pen.
- **Unlink.** Taking the number off the person unlinks the pen and gives it the number as its name again. A pen Contacts named, with no number, can be linked by hand (pen and its text/call twin); its name follows the person.
- A pen matched by Contacts name only is not stamped with the number, since the name does not prove it.
