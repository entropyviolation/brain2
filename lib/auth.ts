/**
 * lib/auth.ts — Log in once per device, stay logged in
 *
 * Talks to the hub's `/api/auth/*` (`scripts/auth-api.mjs`). A successful
 * sign up or log in keeps the session token, the account, and the hub
 * address in unscoped keys (`lib/user-scope.ts`), points the device at that
 * account's vault (`brain2-user`), and reloads. From then on every hub call
 * carries the session, so the device stays logged in until Sign out (or a
 * year without use).
 *
 * A new account starts empty, except the first account on a Mac that already
 * has a vault when that person says the data is theirs (`legacyScope`).
 * That account keeps every unscoped key and IndexedDB database, and the hub
 * keeps every file in `data/`. Nothing is moved or deleted. Before any other
 * switch, keys and IndexedDB that another account left in the target scope
 * on this device are wiped (`brain2-account-email` marker). User 1's scope,
 * and a legacy scope, are never wiped.
 */
import { readMobileSyncUrl } from "@/lib/mobile-sync"
import { desktopRelease } from "@/lib/desktop-release"
import { TERMS_VERSION } from "@/lib/terms.mjs"
import { FIRST_RUN_KEY, startsFirstRun } from "@/lib/first-run"
import {
  ACCOUNT_KEY,
  HUB_URL_KEY,
  OWNER_USER_ID,
  SESSION_HEADER,
  SESSION_KEY,
  USER_KEY,
  USER_KEY_TAG,
  type Brain2Account,
} from "@/lib/user-scope"

type RawStore = {
  get: (k: string) => string | null
  set: (k: string, v: string) => void
  remove: (k: string) => void
  keys: () => string[]
  deleteDb: (name: string) => unknown
  dbs?: () => Promise<{ name?: string }[]>
}

const SCOPE_MARKER = "brain2-account-email"

/** Unscoped storage. Falls back to plain localStorage when the boot script did not run (tests). */
function raw(): RawStore {
  const scope = typeof window !== "undefined" ? (window as unknown as { __brain2UserScope?: { raw?: RawStore } }).__brain2UserScope : undefined
  if (scope?.raw) return scope.raw
  return {
    get: (k) => (typeof localStorage === "undefined" ? null : localStorage.getItem(k)),
    set: (k, v) => localStorage.setItem(k, v),
    remove: (k) => localStorage.removeItem(k),
    keys: () => {
      const out: string[] = []
      for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)!)
      return out
    },
    deleteDb: (n) => (typeof indexedDB === "undefined" ? null : indexedDB.deleteDatabase(n)),
  }
}

export function readSession(): string {
  try {
    return raw().get(SESSION_KEY) ?? ""
  } catch {
    return ""
  }
}

export function readAccount(): Brain2Account | null {
  try {
    const parsed = JSON.parse(raw().get(ACCOUNT_KEY) || "null")
    return parsed && typeof parsed.id === "string" ? parsed : null
  } catch {
    return null
  }
}

function isHttpPage(): boolean {
  return typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)
}

function isLoopbackUrl(url: string): boolean {
  try {
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname)
  } catch {
    return false
  }
}

/**
 * Where to sign in: the saved hub, else this page's origin, else the hub a downloaded desktop
 * app came from (`electron/release.json`), else the phone's hub address.
 * A saved localhost hub never wins over a localhost page: dev servers move between
 * ports (3000, 3001, 3010…), so the old port is usually dead and this page's server is the hub.
 */
export function defaultHubUrl(): string {
  const saved = raw().get(HUB_URL_KEY)
  if (saved && isHttpPage() && isLoopbackUrl(saved) && isLoopbackUrl(window.location.origin)) return window.location.origin
  if (saved) return saved
  if (isHttpPage()) return window.location.origin
  return desktopRelease()?.hubUrl || readMobileSyncUrl()
}

/**
 * Point the signed-in hub at `url` (its origin) and return the old value, so a
 * failed try can put it back. The session rides only to that origin
 * (`lib/user-scope.ts`). Why: the Mac's LAN address moved, the phone's saved
 * hub went dead, and the app's built-in new address got "Log in required".
 */
export function moveSignedInHub(url: string): string | null {
  const r = raw()
  const old = r.get(HUB_URL_KEY)
  let origin = ""
  try {
    origin = new URL(url).origin
  } catch {
    return old
  }
  if (old) r.set(HUB_URL_KEY, origin)
  return old
}

/** Undo `moveSignedInHub`. */
export function restoreSignedInHub(old: string | null): void {
  if (old) raw().set(HUB_URL_KEY, old)
}

export function cleanHubUrl(url: string): string {
  let u = url.trim()
  if (!u) return isHttpPage() ? window.location.origin : ""
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`
  try {
    return new URL(u).origin
  } catch {
    return ""
  }
}

export type AuthStatus = { ok: boolean; accounts: number; ownerClaimed: boolean; canClaimOwner: boolean; legacyVault?: boolean }

async function call<T>(hub: string, path: string, init?: RequestInit): Promise<T & { ok: boolean; error?: string }> {
  let res: Response
  try {
    res = await fetch(`${hub}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } })
  } catch {
    return { ok: false, error: `Can't reach the Brain2 hub at ${hub}. Check the address and that the Mac is awake.` } as T & { ok: boolean; error?: string }
  }
  try {
    return (await res.json()) as T & { ok: boolean; error?: string }
  } catch {
    return { ok: false, error: `The hub answered ${res.status}.` } as T & { ok: boolean; error?: string }
  }
}

export function authStatus(hub: string) {
  return call<AuthStatus>(hub, "/api/auth/status")
}

function deviceLabel(): string {
  if (typeof navigator === "undefined") return ""
  const ua = navigator.userAgent
  if (/iPhone|iPad/.test(ua)) return "iPhone app"
  if (/Electron/.test(ua)) return "Brain2 desktop"
  return "Browser"
}

function scopePrefix(id: string): string {
  return id === OWNER_USER_ID ? "" : `${USER_KEY_TAG}${id}:`
}

/**
 * Wipe what another account (or the 2026-11-30 picker) left in this scope on
 * this device, so a new account starts empty. Never touches user 1's scope,
 * and never touches a legacy scope (the data already on this computer).
 */
async function claimScope(account: Brain2Account, legacyScope: boolean): Promise<void> {
  if (legacyScope) return
  const r = raw()
  const prefix = scopePrefix(account.id)
  const marker = r.get(`${prefix}${SCOPE_MARKER}`)
  if (prefix && marker !== account.email) {
    for (const k of r.keys()) if (k.startsWith(prefix)) r.remove(k)
    const suffix = `::${USER_KEY_TAG}${account.id}`
    try {
      const list = (await r.dbs?.()) ?? []
      await Promise.all(
        list
          .filter((db) => db.name?.endsWith(suffix))
          .map(
            (db) =>
              new Promise<void>((done) => {
                const req = r.deleteDb(db.name!) as IDBOpenDBRequest | null
                if (!req) return done()
                req.onsuccess = req.onerror = req.onblocked = () => done()
              }),
          ),
      )
    } catch {
      /* no IndexedDB listing in this browser */
    }
  }
  r.set(`${prefix}${SCOPE_MARKER}`, account.email)
}

async function enter(hub: string, token: string, account: Brain2Account, legacyScope: boolean, firstRun = false): Promise<void> {
  await claimScope(account, legacyScope)
  const r = raw()
  // A brand-new account opens on the Demo profile once (`lib/first-run.ts`).
  if (firstRun && account.id !== OWNER_USER_ID) r.set(`${scopePrefix(account.id)}${FIRST_RUN_KEY}`, "1")
  r.set(SESSION_KEY, token)
  r.set(ACCOUNT_KEY, JSON.stringify(account))
  r.set(HUB_URL_KEY, hub)
  // Legacy scope keeps the keys this browser already had. Setting the user
  // id would hide them behind b2user:<id>: and the vault would look empty.
  if (account.id === OWNER_USER_ID || legacyScope) r.remove(USER_KEY)
  else r.set(USER_KEY, account.id)
  // A phone reaches the hub on another origin; give this account's vault the address.
  if (!isHttpPage() || hub !== window.location.origin) {
    const key = `${scopePrefix(account.id)}brain2-mobile-sync-url`
    if (!r.get(key)) r.set(key, hub)
  }
  window.location.reload()
}

type AuthResult = { ok: boolean; error?: string; token?: string; account?: Brain2Account; legacyScope?: boolean }

export async function logIn(hubUrl: string, login: string, password: string): Promise<AuthResult> {
  const hub = cleanHubUrl(hubUrl)
  if (!hub) return { ok: false, error: "Enter the hub address." }
  const r = await call<AuthResult>(hub, "/api/auth/login", { method: "POST", body: JSON.stringify({ login, password, device: deviceLabel() }) })
  if (r.ok && r.token && r.account) await enter(hub, r.token, r.account, r.legacyScope === true)
  return r
}

export async function signUp(
  hubUrl: string,
  fields: { email: string; username: string; password: string; owner: boolean; keepExisting?: boolean; acceptTerms?: string },
): Promise<AuthResult> {
  const hub = cleanHubUrl(hubUrl)
  if (!hub) return { ok: false, error: "Enter the hub address." }
  const r = await call<AuthResult>(hub, "/api/auth/signup", { method: "POST", body: JSON.stringify({ ...fields, device: deviceLabel() }) })
  if (r.ok && r.token && r.account) {
    const first = startsFirstRun({ owner: fields.owner, keepExisting: fields.keepExisting, legacyScope: r.legacyScope })
    await enter(hub, r.token, r.account, r.legacyScope === true, first)
  }
  return r
}

/**
 * The logged-in account agrees to the Terms and Conditions (`lib/terms.mjs`).
 * Sharing with the hub's admin turns on and stays on. Remembered on this device.
 */
export async function acceptTerms(version: string): Promise<{ ok: boolean; error?: string }> {
  const token = readSession()
  if (!token) return { ok: false, error: "Not logged in." }
  try {
    const res = await fetch(`${defaultHubUrl()}/api/auth/accept-terms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [SESSION_HEADER]: token },
      body: JSON.stringify({ version }),
    })
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; account?: Brain2Account }
    if (!res.ok || !body.ok) return { ok: false, error: body.error || "That did not save." }
    const account = readAccount()
    if (account) raw().set(ACCOUNT_KEY, JSON.stringify({ ...account, ...(body.account ?? {}), ledgerSync: true }))
    return { ok: true }
  } catch {
    return { ok: false, error: "The hub is out of reach." }
  }
}

/**
 * Turn the admin-ledger sync on or off for the logged-in account, and remember
 * the new value on this device. Only an account from before the Terms and
 * Conditions can turn it off; the hub refuses that for one that agreed.
 */
export async function setLedgerSync(value: boolean): Promise<{ ok: boolean; error?: string }> {
  const token = readSession()
  if (!token) return { ok: false, error: "Not logged in." }
  try {
    const res = await fetch(`${defaultHubUrl()}/api/auth/ledger-sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [SESSION_HEADER]: token },
      body: JSON.stringify({ ledgerSync: value === true }),
    })
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || !body.ok) return { ok: false, error: body.error || "That did not save." }
    const account = readAccount()
    if (account) raw().set(ACCOUNT_KEY, JSON.stringify({ ...account, ledgerSync: value === true }))
    return { ok: true }
  } catch {
    return { ok: false, error: "The hub is out of reach." }
  }
}

/** Ask the hub whether this device's session still holds. Null when the hub is out of reach. */
export async function checkSession(): Promise<boolean | null> {
  const token = readSession()
  if (!token) return false
  try {
    const res = await fetch(`${defaultHubUrl()}/api/auth/me`, { headers: { [SESSION_HEADER]: token } })
    if (res.status === 401) return false
    if (!res.ok) return null
    // Keep this device's copy of the account current (terms agreed on another device, say).
    const body = (await res.json().catch(() => ({}))) as { account?: Brain2Account }
    const account = readAccount()
    if (account && body.account && body.account.id === account.id) raw().set(ACCOUNT_KEY, JSON.stringify({ ...account, ...body.account }))
    return true
  } catch {
    return null
  }
}

/**
 * True when this account must agree to the current Terms and Conditions
 * before it can use the app (`components/Auth/TermsGate.tsx`). User 1 is the
 * admin and never does.
 */
export function needsTerms(account: Brain2Account | null = readAccount()): boolean {
  return Boolean(account) && String(account!.id) !== OWNER_USER_ID && account!.termsVersion !== TERMS_VERSION
}

/** Forget this device's session. The vault stays on the device for the next log in. */
export function forgetSession(): void {
  const r = raw()
  r.remove(SESSION_KEY)
  r.remove(ACCOUNT_KEY)
}

export async function logOut(): Promise<void> {
  const token = readSession()
  if (token) {
    try {
      await fetch(`${defaultHubUrl()}/api/auth/logout`, { method: "POST", headers: { [SESSION_HEADER]: token } })
    } catch {
      /* hub out of reach: the device forgets the session anyway */
    }
  }
  forgetSession()
  window.location.reload()
}
