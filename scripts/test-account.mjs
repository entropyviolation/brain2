#!/usr/bin/env node
/**
 * scripts/test-account.mjs — The reusable Brain2 test account (`docs/TEST_ACCOUNT.md`).
 *
 * The account is a normal, non-owner account on this Mac's hub. Its vault is
 * its own (`data/users/<id>/`) and holds only the stock fiction from
 * `lib/demo-vault.ts` (River Hale, Cedar Stacks library, Portland). It never
 * sees user 1's vault.
 *
 * The login lives in the gitignored `.env.local`, never in the repo (the repo
 * is public): `BRAIN2_TEST_EMAIL`, `BRAIN2_TEST_USERNAME`, `BRAIN2_TEST_PASSWORD`.
 *
 *   node scripts/test-account.mjs create   make the account once, write the login to .env.local
 *   node scripts/test-account.mjs seed     log in and load the demo vault into it (safe to re-run)
 *   node scripts/test-account.mjs check    log in and print the account id and vault key count
 *
 * Hub: `BRAIN2_TEST_HUB`, else http://127.0.0.1:3000 (the dev server must be running).
 * Helpers for other scripts: `readTestLogin()`, `testSession()`.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { brain2Env, brain2EnvLine } from "../lib/brain2-env.mjs"
import { TERMS_VERSION } from "../lib/terms.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ENV_FILE = path.join(ROOT, ".env.local")
const DEFAULT_EMAIL = "testpilot@brain2.test"
const DEFAULT_USERNAME = "testpilot"

function envValue(suffix) {
  const fromEnv = brain2Env(suffix)
  if (fromEnv) return fromEnv
  try {
    return brain2EnvLine(fs.readFileSync(ENV_FILE, "utf8"), suffix)
  } catch {
    return ""
  }
}

export function testHub() {
  return (envValue("TEST_HUB") || "http://127.0.0.1:3000").replace(/\/+$/, "")
}

/** The saved login, or null before `create` has run. */
export function readTestLogin() {
  const password = envValue("TEST_PASSWORD")
  if (!password) return null
  return { email: envValue("TEST_EMAIL") || DEFAULT_EMAIL, username: envValue("TEST_USERNAME") || DEFAULT_USERNAME, password }
}

async function post(url, body, headers = {}) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

/** A fresh session token for the test account: `{ token, account }`. */
export async function testSession(hub = testHub()) {
  const login = readTestLogin()
  if (!login) throw new Error("No test account yet. Run: node scripts/test-account.mjs create")
  const { status, json } = await post(`${hub}/api/auth/login`, { login: login.username, password: login.password, device: "test-account script" })
  if (status !== 200 || !json.token) throw new Error(`Log in failed (${status}): ${json.error ?? "no token"}`)
  return { token: json.token, account: json.account }
}

function appendEnv(lines) {
  let text = ""
  try {
    text = fs.readFileSync(ENV_FILE, "utf8")
  } catch {
    /* a new file */
  }
  const block = ["", "# Reusable Brain2 test account (docs/TEST_ACCOUNT.md). Not a real person; its vault is demo fiction.", ...lines, ""].join("\n")
  fs.writeFileSync(ENV_FILE, text.replace(/\n*$/, "\n") + block, { mode: 0o600 })
}

async function create() {
  if (readTestLogin()) {
    console.log("[test-account] A test login is already in .env.local. Nothing to do.")
    return
  }
  const hub = testHub()
  const password = crypto.randomBytes(18).toString("base64url")
  const { status, json } = await post(`${hub}/api/auth/signup`, { email: DEFAULT_EMAIL, username: DEFAULT_USERNAME, password, device: "test-account script", acceptTerms: TERMS_VERSION })
  if (status !== 200) throw new Error(`Sign up failed (${status}): ${json.error ?? "unknown"}`)
  if (json.legacyScope) throw new Error("The hub gave this account the existing vault. Stop and check data/accounts.json.")
  appendEnv([`BRAIN2_TEST_EMAIL=${DEFAULT_EMAIL}`, `BRAIN2_TEST_USERNAME=${DEFAULT_USERNAME}`, `BRAIN2_TEST_PASSWORD=${password}`])
  console.log(`[test-account] Created ${DEFAULT_USERNAME} (user ${json.account?.id}). Login saved to .env.local.`)
}

/** The demo vault as hub items: `brain2-demo-*` keys renamed to `brain2-*`. */
export function demoVaultItems() {
  const store = new Map()
  const shim = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
    clear: () => store.clear(),
  }
  const had = globalThis.localStorage
  globalThis.localStorage = shim
  try {
    store.set("brain2-data-profile", "demo")
    const require = createRequire(import.meta.url)
    const jiti = require("jiti")(fileURLToPath(import.meta.url), { alias: { "@": ROOT }, interopDefault: true })
    jiti(path.join(ROOT, "lib/demo-vault.ts")).ensureDemoVault({ force: true })
  } finally {
    globalThis.localStorage = had
  }
  const items = {}
  for (const [key, value] of store) {
    if (!key.startsWith("brain2-demo-") || key === "brain2-demo-vault-ready") continue
    items[`brain2-${key.slice("brain2-demo-".length)}`] = value
  }
  return items
}

async function seed() {
  const hub = testHub()
  const { token, account } = await testSession(hub)
  if (String(account?.id) === "1") throw new Error("The test login resolves to user 1. Refusing to seed.")
  const items = demoVaultItems()
  const res = await fetch(`${hub}/api/persist`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Brain2-Session": token },
    body: JSON.stringify({ items, source: "test-account-seed" }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Seed failed (${res.status}): ${json.error ?? "unknown"}`)
  console.log(`[test-account] Seeded user ${account.id} with ${Object.keys(items).length} demo vaults. Hub now holds ${json.keyCount ?? "?"} keys.`)
}

async function check() {
  const hub = testHub()
  const { token, account } = await testSession(hub)
  const res = await fetch(`${hub}/api/persist/health`, { headers: { "X-Brain2-Session": token } })
  const json = await res.json().catch(() => ({}))
  console.log(`[test-account] ${account.username} is user ${account.id}. Vault keys: ${json.keyCount ?? "?"}.`)
}

const run = { create, seed, check }[process.argv[2] ?? ""]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!run) {
    console.log("Usage: node scripts/test-account.mjs create | seed | check")
    process.exit(1)
  }
  run().catch((err) => {
    console.error(`[test-account] ${err.message}`)
    process.exit(1)
  })
}
