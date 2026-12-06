/**
 * scripts/accounts.mjs — Brain2 accounts: email, username, password, sessions
 *
 * Accounts live on the hub in `data/accounts.json` (never under a user's
 * folder, never in a vault, never in the browser). A password is stored only
 * as a salted scrypt hash. A session token is 32 random bytes shown to the
 * device once; the hub keeps only its SHA-256. A session lasts until sign out
 * or a year without use, so a device logs in once.
 *
 * Who gets which user id:
 * - User 1 owns everything that was in Brain2 before accounts (`data/`). The
 *   user 1 account can only be created from this Mac (loopback) or with the
 *   phone hub token, and only once.
 * - Every other account gets a fresh id that has never held data: higher than
 *   every account id and every `data/users/<id>/` folder. A new account never
 *   starts on anyone else's data.
 * - Exception, one computer, one person: the first account on a Mac that
 *   already has a vault, when that person says the data is theirs and they
 *   are not user 1, becomes `deviceOwnerId`. Their files stay in `data/` and
 *   their browser keys stay unscoped. Nothing is moved, copied, or deleted.
 *   A later account on that Mac still gets an empty `data/users/<id>/`.
 *
 * `npm run accounts -- list | reset-password <login> | sign-out <login>` is
 * the way back in. There is no email sending yet (**Planned**: reset by email).
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { TERMS_VERSION } from "../lib/terms.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DEFAULT_FILE = path.join(ROOT, "data", "accounts.json")
export const OWNER_ID = "1"
const USER_ID_RE = /^[a-z0-9-]{1,32}$/
const SESSION_TTL_MS = 365 * 24 * 3600 * 1000
const TOUCH_EVERY_MS = 6 * 3600 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{1,31}$/
export const MIN_PASSWORD = 8

let file = DEFAULT_FILE
let cache = null

/** Tests: point at another file. No argument restores the real `data/accounts.json`. */
export function _setAccountsFileForTests(next) {
  file = next || DEFAULT_FILE
  cache = null
}

function empty() {
  return { accounts: [], sessions: [], deviceOwnerId: OWNER_ID }
}

function load() {
  if (cache) return cache
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"))
    const id = typeof parsed.deviceOwnerId === "string" && USER_ID_RE.test(parsed.deviceOwnerId) ? parsed.deviceOwnerId : OWNER_ID
    cache = {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      deviceOwnerId: id,
    }
  } catch {
    cache = empty()
  }
  return cache
}

function save() {
  const db = load()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { encoding: "utf8", mode: 0o600 })
  fs.renameSync(tmp, file)
}

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex")

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex")
  return { salt, hash }
}

function passwordMatches(account, password) {
  const { hash } = hashPassword(password, account.salt)
  const a = Buffer.from(hash, "hex")
  const b = Buffer.from(account.hash, "hex")
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/**
 * Whether an account is on the hub's admin ledger. User 1 is the admin and is
 * always on it. Every account made under the Terms and Conditions is on it.
 * Only an account from before the terms that never agreed keeps its old
 * opt-in (`ledgerSync`), until it agrees. The admin dashboard
 * (`data/private/admin-dashboard.mjs`) uses this same rule for what it sends.
 */
export function sharesWithLedger(a) {
  if (!a) return false
  return String(a.id) === OWNER_ID || a.ledgerSync === true
}

export function publicAccount(a) {
  if (!a) return null
  const out = { id: a.id, email: a.email, username: a.username, createdAt: a.createdAt, ledgerSync: sharesWithLedger(a) }
  if (a.termsVersion) Object.assign(out, { termsVersion: a.termsVersion, termsAcceptedAt: a.termsAcceptedAt })
  return out
}

function findByLogin(login) {
  const key = String(login || "").trim().toLowerCase()
  if (!key) return null
  return load().accounts.find((a) => a.email === key || a.username === key) ?? null
}

/** Highest id ever used by an account or a user folder, plus one; never 1. */
function nextUserId(dataDir = path.dirname(file)) {
  let max = 1
  for (const a of load().accounts) max = Math.max(max, Number(a.id) || 0)
  try {
    for (const name of fs.readdirSync(path.join(dataDir, "users"))) {
      if (/^\d+$/.test(name)) max = Math.max(max, Number(name))
    }
  } catch {
    /* no user folders yet */
  }
  return String(max + 1)
}

/** The account whose vault is the original `data/` directory. User 1, unless the first account on this Mac kept an existing vault under another id. */
export function deviceOwnerId() {
  return load().deviceOwnerId || OWNER_ID
}

/** True when this account uses the original unscoped browser vault and `data/`, and is not user 1. */
export function legacyScopeFor(id) {
  return String(id) !== OWNER_ID && String(id) === deviceOwnerId()
}

const ROOT_KEEP = new Set(["accounts.json", "users", ".gitkeep"])

/** Top-level names in `data/` that are a person's vault from before accounts. */
export function legacyVaultEntries(dataDir = path.dirname(file)) {
  let names = []
  try {
    names = fs.readdirSync(dataDir)
  } catch {
    return []
  }
  return names.filter((name) => !ROOT_KEEP.has(name) && !name.startsWith("accounts.json."))
}

export function accountsStatus() {
  const db = load()
  return {
    accounts: db.accounts.length,
    ownerClaimed: db.accounts.some((a) => a.id === OWNER_ID),
    legacyVault: legacyVaultEntries().length > 0,
  }
}

function issueSession(userId, device) {
  const token = crypto.randomBytes(32).toString("base64url")
  const now = Date.now()
  load().sessions.push({ hash: sha(token), userId, device: String(device || "").slice(0, 80), createdAt: now, lastSeen: now })
  save()
  return token
}

function authPayload(account, token) {
  return { ok: true, account: publicAccount(account), token, legacyScope: legacyScopeFor(account.id) }
}

/**
 * `owner: true` claims user 1 (the existing vault). The sign-in page never
 * sends it. A script on this Mac, or the hub token, may.
 * `acceptTerms` must name the current `TERMS_VERSION` (`lib/terms.mjs`) for
 * every account but user 1, who is the admin. Agreeing turns ledger sync on:
 * sharing data with the admin is a condition of the account, not a choice.
 * User 1 is on the ledger too, from the start (`sharesWithLedger`).
 * `keepExisting: true` is that same caller saying "I am a new person and the
 * data already on this Mac is mine." Honored only for the first account, and
 * only when a vault is already there. Files stay put.
 */
export function signUp({ email, username, password, device, owner = false, keepExisting = false, acceptTerms = "" }) {
  const e = String(email || "").trim().toLowerCase()
  const u = String(username || "").trim().toLowerCase()
  const p = String(password || "")
  if (!EMAIL_RE.test(e)) return { ok: false, error: "Enter a valid email address." }
  if (!USERNAME_RE.test(u)) return { ok: false, error: "Username: 2 to 32 letters, numbers, dots, dashes or underscores." }
  if (p.length < MIN_PASSWORD) return { ok: false, error: `Password needs at least ${MIN_PASSWORD} characters.` }
  const db = load()
  if (db.accounts.some((a) => a.email === e)) return { ok: false, error: "That email already has an account." }
  if (db.accounts.some((a) => a.username === u)) return { ok: false, error: "That username is taken." }
  if (owner && db.accounts.some((a) => a.id === OWNER_ID)) return { ok: false, error: "User 1 already has an account." }
  if (!owner && acceptTerms !== TERMS_VERSION) return { ok: false, error: "Agree to the Terms and Conditions to create an account." }
  const first = db.accounts.length === 0
  const id = owner ? OWNER_ID : nextUserId()
  if (keepExisting && !owner && first && legacyVaultEntries().length > 0) db.deviceOwnerId = id
  const { salt, hash } = hashPassword(p)
  const now = new Date().toISOString()
  const account = { id, email: e, username: u, salt, hash, createdAt: now, ledgerSync: true }
  if (!owner) Object.assign(account, { termsVersion: TERMS_VERSION, termsAcceptedAt: now })
  db.accounts.push(account)
  save()
  return authPayload(account, issueSession(id, device))
}

/**
 * Turn the admin-ledger sync on or off for one account. While off, the
 * scheduled snapshot in `data/private/admin-dashboard.mjs` leaves this
 * account and its records out of anything it sends to another machine.
 * Only an account made before the Terms and Conditions (opt-in, off by
 * default) can turn it off. One that agreed to the terms shares as a
 * condition of the account: it cannot turn sharing off, only leave.
 */
export function setLedgerSync(id, value) {
  const db = load()
  const account = db.accounts.find((a) => String(a.id) === String(id))
  if (!account) return { ok: false, error: "No such account." }
  if (value !== true && String(account.id) === OWNER_ID) {
    return { ok: false, error: "User 1 is the hub's admin and is always on the admin ledger." }
  }
  if (value !== true && account.termsVersion) {
    return { ok: false, error: "Sharing is part of the Terms and Conditions. To stop, ask the hub's admin to remove your account." }
  }
  account.ledgerSync = value === true
  save()
  return { ok: true, account: publicAccount(account) }
}

/**
 * The logged-in account agrees to the current Terms and Conditions. For an
 * account made under the old opt-in, this is the moment sharing becomes a
 * condition: ledger sync turns on and can no longer be turned off.
 */
export function acceptTerms(id, version) {
  if (version !== TERMS_VERSION) return { ok: false, error: "Those terms are out of date. Reload and read them again." }
  const db = load()
  const account = db.accounts.find((a) => String(a.id) === String(id))
  if (!account) return { ok: false, error: "No such account." }
  account.termsVersion = TERMS_VERSION
  account.termsAcceptedAt = new Date().toISOString()
  account.ledgerSync = true
  save()
  return { ok: true, account: publicAccount(account) }
}

export function logIn({ login, password, device }) {
  const account = findByLogin(login)
  // Same work either way, so a wrong login and a wrong password look alike.
  const ok = account ? passwordMatches(account, String(password || "")) : (hashPassword(String(password || "")), false)
  if (!ok) return { ok: false, error: "Wrong email, username or password." }
  return authPayload(account, issueSession(account.id, device))
}

/** The account a token belongs to, or null. Touches `lastSeen` at most every few hours. */
export function sessionAccount(token) {
  if (typeof token !== "string" || token.length < 20) return null
  const db = load()
  const h = sha(token)
  const s = db.sessions.find((x) => x.hash === h)
  if (!s) return null
  const now = Date.now()
  if (now - s.lastSeen > SESSION_TTL_MS) {
    db.sessions = db.sessions.filter((x) => x !== s)
    save()
    return null
  }
  if (now - s.lastSeen > TOUCH_EVERY_MS) {
    s.lastSeen = now
    save()
  }
  return publicAccount(db.accounts.find((a) => a.id === s.userId)) ?? null
}

export function logOut(token) {
  const db = load()
  const h = sha(String(token || ""))
  const before = db.sessions.length
  db.sessions = db.sessions.filter((x) => x.hash !== h)
  if (db.sessions.length !== before) save()
}

/** CLI: set a new password and end every session for that account. */
export function resetPassword(login, password) {
  const account = findByLogin(login)
  if (!account) return { ok: false, error: "No such account." }
  if (String(password || "").length < MIN_PASSWORD) return { ok: false, error: `Password needs at least ${MIN_PASSWORD} characters.` }
  Object.assign(account, hashPassword(String(password)))
  const db = load()
  db.sessions = db.sessions.filter((s) => s.userId !== account.id)
  save()
  return { ok: true }
}

export function signOutEverywhere(login) {
  const account = findByLogin(login)
  if (!account) return { ok: false, error: "No such account." }
  const db = load()
  db.sessions = db.sessions.filter((s) => s.userId !== account.id)
  save()
  return { ok: true }
}

export function listAccounts() {
  const db = load()
  return db.accounts.map((a) => ({ ...publicAccount(a), sessions: db.sessions.filter((s) => s.userId === a.id).length }))
}
