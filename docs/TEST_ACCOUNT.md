# Test account

_Last mapped: 2026-12-02_

A reusable Brain2 account for agents and test runs on this Mac. Use it to sign in to the running app (`http://127.0.0.1:3000`) in a browser, in Playwright, or from a script, without touching the real vault.

- **Who it is.** Username `testpilot`, email `testpilot@brain2.test`. It is user 3 on this hub, a normal account, not the owner.
- **Its data.** Its vault is its own folder (`data/users/3/`). It holds the stock fiction from `lib/demo-vault.ts` and `lib/demo-corpus/`: the River Hale persona, lists, items, habits, a week of time grid, goals, reviews, and day to quarter plans. No real person or real data. User 1's vault is never read or written by it.
- **The password.** It is in the gitignored `.env.local` as `BRAIN2_TEST_PASSWORD` (with `BRAIN2_TEST_EMAIL` and `BRAIN2_TEST_USERNAME`). It is not in the repo, because the repo is public. Read it from there; do not paste it into docs, commits, or chat.

## Commands

The dev server must be running (`npm run dev`).

| Command | What it does |
| --- | --- |
| `node scripts/test-account.mjs create` | Makes the account once and writes the login to `.env.local`. Does nothing when a login is already there. |
| `node scripts/test-account.mjs seed` | Logs in and loads the demo vault into the account. Safe to run again; it refuses if the login resolves to user 1. |
| `node scripts/test-account.mjs check` | Logs in and prints the account id and its vault key count. |

`BRAIN2_TEST_HUB` points the script at another hub. The default is `http://127.0.0.1:3000`.

## Signing in from a test

- **A script.** `import { testSession } from "./scripts/test-account.mjs"` returns `{ token, account }`. Send the token as the `X-Brain2-Session` header on `/api/*` calls.
- **A browser or Playwright.** Open the app, choose **Log in**, and type `BRAIN2_TEST_USERNAME` and `BRAIN2_TEST_PASSWORD` from `.env.local`. The device then stays signed in as user 3.
- **Block writes you do not mean.** A test that should leave the vault as seeded can answer non-GET `/api/*` requests itself (Playwright `context.route`). Re-run `seed` to reset the demo rows.
