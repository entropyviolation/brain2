/**
 * scripts/user-scope.mjs — Which Brain2 user a hub request belongs to
 *
 * Who a request is comes from its session (`X-Brain2-Session` or the
 * `brain2_session` cookie, issued by `scripts/auth-api.mjs`), never from
 * `X-Brain2-User` alone: that header only says which vault the browser is
 * scoped to, and a mismatch or a missing session is refused, never served
 * as user 1 (`resolveRequestUser`). The dev and prod servers wrap each
 * request in `runAsUser`, so code under it asks `currentUser()` without
 * threading a parameter. AsyncLocalStorage carries the user across awaits
 * and debounce timers.
 *
 * User 1 (the owner) keeps `data/` exactly as it was. Another user's files
 * live under `data/users/<id>/` with the same names inside. One exception:
 * the first account on a Mac that already had a vault, when that person is
 * not user 1 and said the data is theirs (`deviceOwnerId` in
 * `scripts/accounts.mjs`), also keeps `data/`. Nothing is moved.
 * Mac-private feeds (iPhone texts and contacts, Chrome history, Notes,
 * Screen Time, Instagram, phone-sync, file activity) are that device
 * owner's and answer 403 to anyone else (`refuseUnlessOwner`).
 */
import { deviceOwnerId } from "./accounts.mjs"
import { AsyncLocalStorage } from "node:async_hooks"
import path from "node:path"

export const OWNER_USER_ID = "1"
export const USER_HEADER = "x-brain2-user"
export const USER_QUERY = "brain2User"
/** Feeds that read user 1's Mac or phone, and the private docs library. Another user gets 403. */
export const OWNER_ONLY_API = [
  "/api/notes",
  "/api/screentime",
  "/api/chrome-history",
  "/api/shopping-cart",
  "/api/instagram",
  "/api/phone-sync",
  "/api/code-docs",
  "/api/rule-ladder",
]
/**
 * Rows anyone may call with no session (`auth: "public"` in `scripts/api/router.mjs`).
 * `/api/releases` is the download page's door: a friend downloads the app before
 * they have an account. It serves builds only, never a vault.
 */
export const PUBLIC_API = ["/api/health", "/api/releases"]
const USER_ID_RE = /^[a-z0-9-]{1,32}$/

const als = new AsyncLocalStorage()

export const SESSION_HEADER = "x-brain2-session"
export const SESSION_COOKIE = "brain2_session"

function headerOf(req, name) {
  const v = req?.headers?.[name]
  return Array.isArray(v) ? v[0] : v
}

/** The session token a request carries: `X-Brain2-Session`, else the `brain2_session` cookie. */
export function sessionTokenOf(req) {
  const h = headerOf(req, SESSION_HEADER)
  if (typeof h === "string" && h.trim()) return h.trim()
  const cookie = headerOf(req, "cookie")
  if (typeof cookie !== "string") return ""
  for (const part of cookie.split(";")) {
    const [k, ...v] = part.trim().split("=")
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("="))
  }
  return ""
}

/** The user id a browser says it is scoped to (`X-Brain2-User` or `?brain2User=`), else "". */
export function claimedUserOf(req) {
  let id = headerOf(req, USER_HEADER)
  if (!id && typeof req?.url === "string" && req.url.includes(USER_QUERY)) {
    try {
      id = new URL(req.url, "http://hub").searchParams.get(USER_QUERY)
    } catch {
      id = ""
    }
  }
  return typeof id === "string" && USER_ID_RE.test(id) ? id : ""
}

/**
 * Who a request is. `lookupSession(token)` returns `{ id }` or null.
 * `deviceTrusted` is true for a caller on this Mac or with the phone hub token.
 *
 * 1. A valid session decides it.
 * 2. A session that is not valid, or a browser scoped to a user other than 1
 *    with no session, is nobody. It is never user 1: a new user's device must
 *    not be handed user 1's vault because it lost its sign in.
 * 3. No session and no claim: user 1 when the device is trusted (this Mac,
 *    Telegram, the always-on phone hub, a phone paired with the hub token).
 */
export function resolveRequestUser(req, { lookupSession, deviceTrusted }) {
  const token = sessionTokenOf(req)
  const claim = claimedUserOf(req)
  if (token) {
    const account = lookupSession(token)
    if (!account) return { user: null, reason: "Signed out. Log in again." }
    if (claim && claim !== account.id) return { user: null, reason: "This device is scoped to another user." }
    return { user: account.id, account }
  }
  if (claim && claim !== OWNER_USER_ID) return { user: null, reason: "Log in required." }
  return deviceTrusted ? { user: OWNER_USER_ID, account: null } : { user: null, reason: "Log in required." }
}

/** Old name, kept for callers that only need the claim. */
export function requestUser(req) {
  return claimedUserOf(req) || OWNER_USER_ID
}

export function runAsUser(user, fn) {
  return als.run(USER_ID_RE.test(String(user)) ? String(user) : OWNER_USER_ID, fn)
}

export function currentUser() {
  return als.getStore() ?? OWNER_USER_ID
}

/** The account that owns this computer's original `data/` vault. User 1, or the first account that kept an existing vault. */
export function isDeviceOwner(user = currentUser()) {
  return user === deviceOwnerId()
}

export function isOwnerRequest() {
  return isDeviceOwner()
}

let rootOverride = null

/** Tests: serve every user's files from another root. No argument restores the real one. */
export function _setDataRootForTests(root) {
  rootOverride = root || null
}

/** `<root>/data` for the device owner, `<root>/data/users/<id>` for anyone else. */
export function userDataDir(root, user = currentUser()) {
  const base = path.join(rootOverride ?? root, "data")
  return isDeviceOwner(user) ? base : path.join(base, "users", user)
}

/** Same file, under the user's folder: `data/x.json` → `data/users/2/x.json`. The device owner stays on `data/x.json`. */
export function userScopedFile(ownerFile, user = currentUser()) {
  if (isDeviceOwner(user)) return ownerFile
  return path.join(path.dirname(ownerFile), "users", user, path.basename(ownerFile))
}

/**
 * Whether the always-on phone hub (`scripts/phone-hub.ts`) may answer a request.
 * That process holds the device owner's vault only, so a request that claims
 * or signs in as anyone else is refused. `accountOf(token)` returns `{ id }` or null.
 */
export function hubServesRequest(req, owner, accountOf) {
  const claim = claimedUserOf(req)
  const session = sessionTokenOf(req)
  if (claim && claim !== owner) return false
  if (session && accountOf(session)?.id !== owner) return false
  return true
}

/** True when it answered. For feeds that read the owner's Mac or phone. */
export function refuseUnlessOwner(res) {
  if (isOwnerRequest()) return false
  res.writeHead(403, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" })
  res.end(JSON.stringify({ ok: false, error: "This source belongs to user 1's devices." }))
  return true
}
