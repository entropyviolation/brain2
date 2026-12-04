# BIM hosting options — keeping the phone hub always on

_Last mapped: 2026-10-20_

BIM only answers while `npm run phone:hub` (`scripts/phone-hub.ts`) runs. A
closed laptop cannot. Telegram holds unclaimed updates for about 24 hours, so a
short gap loses nothing; a longer one drops texts. This file lists where the hub
can live. The first pick is at the top. The rest are kept in case it falls through.

## What any host must give the hub

- Node 20+ and this repo checked out (`npm ci`).
- A **persistent** `data/` folder (`shared-persist.json`, ~13 MB, plus
  `recovery-backups/` and `telegram-update-offset.json`).
- `BRAIN2_TELEGRAM_BOT_TOKEN`, and on any public host `BRAIN2_PHONE_HUB_TOKEN`
  (bearer token for the vault API, see below).
- The process restarted on crash and on boot.
- Outbound HTTPS to `api.telegram.org`. Long-poll needs no inbound port at all.
  Webhook mode (`BRAIN2_TELEGRAM_WEBHOOK`) needs a public HTTPS URL.
- The machine's timezone set to yours. Send-time clocks use the process zone.

## Options, cheapest first

| Option | Cost | Always on? | Catch |
| --- | --- | --- | --- |
| **Oracle Cloud Always Free VM** (ARM, up to 4 CPU / 24 GB) | $0 | Yes | Signup wants a card for verification. Idle accounts can be reclaimed. Run the hub under `pm2` or `systemd` yourself. |
| **Fly.io** with a small volume | About $0–3/month | Yes | No true free tier now. Needs a Dockerfile and a volume mounted at `data/`. |
| **Raspberry Pi or old Mac at home** | $0 after buying it | Only while home power and wifi hold | Easiest. Long-poll works with no public URL. |
| **Render / Railway free tiers** | $0 | No | They sleep, and disks are ephemeral. Fails "always store". |
| **Cloudflare Worker that only queues updates** | $0 | Yes | Telegram already holds updates ~24 h, so it only helps gaps longer than that. Means writing a second ingest path. |

Other ideas, not evaluated in depth: Hetzner / DigitalOcean / Vultr entry VPS
(about $4–6/month, no surprises), Google Cloud `e2-micro` free tier (US regions
only, small), a home NAS (Synology / Unraid) running the same Node process.

## Why not a serverless webhook-only design

Brain2 is offline-first. The vault is a file the hub rehydrates and writes back
(`lib/vault-guard.js` merges). A stateless function has no file to merge into,
so it would need a real database first. That is a larger rewrite than hosting
the existing process.

## Security: the vault API

The hub's `/api/persist` and `/api/recovery-backups` serve the **whole vault**.
They are unauthenticated unless `BRAIN2_PHONE_HUB_TOKEN` is set. When set, those
routes need `Authorization: Bearer <token>` (`lib/ingest/hub-auth.ts`).
_Last mapped: 2026-10-27_ A browser page on a public origin cannot read them:
`lib/ingest/request-origin.mjs` refuses that `Origin` and does not send
`Access-Control-Allow-Origin: *`. No `Origin` (a Shortcut or curl) is still
allowed, and the process listens on `0.0.0.0`, so a token is what closes the
vault to other machines. `/health`, `/api/ingest/status`, and the Telegram
webhook (its own secret, compared in constant time) stay open to non-browser
clients. Settings → Message ingest → **Hub token** sends it on Sync vault. The hub
warns at startup when the token is unset. Alternative: bind to a private network
(Tailscale) and skip public exposure.

## Decision

_2026-10-20:_ start on the Oracle Free VM as a **sealed capture box** so the
provider holds only encrypted texts and never the vault or private key. Details,
threat table and setup: [`ORACLE_CAPTURE_BOX.md`](../ORACLE_CAPTURE_BOX.md). Down
alerts: Healthchecks.io messaging Telegram. Move to an owned device as soon as possible.

_2026-10-31:_ the Oracle VM stays a **temporary relay** until a home server
exists (Boa, then likely an Apple silicon Mac mini, which can also run local
language models). It may carry sealed phone patches too, but never the vault in
the clear. Tiers, limits, and the exit plan:
[`ORACLE_INTERIM_SYNC.md`](../ORACLE_INTERIM_SYNC.md). The Pi, old-Mac and Fly.io
rows above stay as fallbacks.

## Plan

See [`MESSAGE_INGEST.md`](../MESSAGE_INGEST.md) for how the hub works. Steps:

1. **Pick the host.** Done: Oracle Free VM, sealed capture box.
2. **Auth on the vault API.** Done in code, 2026-10-20. The host name is `BRAIN2_PHONE_HUB_TOKEN`.
3. **Package it.** Done for Oracle: `deploy/oracle/` systemd unit and env example. Dockerfile for Fly.io stays **Planned**.
4. **Stand it up.** You: Oracle account, VM, Healthchecks. Steps in `ORACLE_CAPTURE_BOX.md`. No vault is copied to the VM.
5. **Verify.** Close the laptop, text `groc`, expect a reply. Text something, reopen the laptop, Sync vault, expect it in the Inbox.
6. **Back up.** Nightly copy of `data/` off the host. **Planned.**
7. **Watch.** Done: the box pings Healthchecks.io, which messages you when pings stop.
