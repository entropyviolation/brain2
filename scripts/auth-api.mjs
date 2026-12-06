/**
 * scripts/auth-api.mjs — Sign up, log in, stay logged in
 *
 * Routes (JSON):
 * - `GET  /api/auth/status`  → `{ accounts, ownerClaimed, canClaimOwner }`
 * - `POST /api/auth/signup`  `{ email, username, password, device, owner? }`
 * - `POST /api/auth/login`   `{ login, password, device }` (login = email or username)
 * - `GET  /api/auth/me`      → the signed-in account, or 401
 * - `POST /api/auth/logout`
 * - `POST /api/auth/ledger-sync` `{ ledgerSync }` (refused off once terms are agreed)
 * - `POST /api/auth/accept-terms` `{ version }` (an account from before the terms agrees now)
 *
 * Sign up and log in answer `{ token, account }` and also set an HttpOnly
 * `brain2_session` cookie for same-origin pages (beacons carry it). The app
 * keeps the token and sends it as `X-Brain2-Session` (`lib/user-scope.ts`),
 * which is what the iPhone app uses against a hub on another origin.
 *
 * A browser cannot create user 1, including from this Mac. A script on the
 * Mac, or the hub token, still can.
 *
 * `withRequestUser` wraps every request in the dev and prod servers: auth
 * routes first, then `resolveRequestUser` (`scripts/user-scope.mjs`), then a
 * 401 for any other `/api/` call that is nobody. Ten tries per minute per
 * address for sign up and log in.
 */
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { timingSafeEqual } from "node:crypto"
import { isLoopbackAddress, readHubToken, vaultRequestAllowed } from "../lib/ingest/lan-gate.mjs"
import { acceptTerms, accountsStatus, logIn, logOut, sessionAccount, setLedgerSync, signUp } from "./accounts.mjs"
import { readBody } from "./local-api-json.mjs"
import { OWNER_ONLY_API, PUBLIC_API, SESSION_COOKIE, refuseUnlessOwner, resolveRequestUser, runAsUser, sessionTokenOf } from "./user-scope.mjs"

const HUB_TOKEN = readHubToken()
const ALLOW_HEADERS = "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session, X-File-Name, X-Brain2-Persist-Name, X-Brain2-Persist-Source"
const ANON = "anon"

function send(res, status, body, extra = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": ALLOW_HEADERS,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Cache-Control": "no-store",
    ...extra,
  })
  res.end(status === 204 ? undefined : JSON.stringify(body))
}

function sessionCookie(token) {
  const maxAge = token ? 365 * 24 * 3600 : 0
  return `${SESSION_COOKIE}=${token ? encodeURIComponent(token) : ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
}

const tries = new Map()
function tooManyTries(req) {
  const ip = req.socket?.remoteAddress || "?"
  const now = Date.now()
  const recent = (tries.get(ip) || []).filter((t) => now - t < 60_000)
  recent.push(now)
  tries.set(ip, recent)
  return recent.length > 10
}

/** Tests only. */
export function _resetAuthTriesForTests() {
  tries.clear()
}

/** This Mac or the phone hub token. Enough for a script here to create user 1. */
function deviceTrusted(req) {
  return vaultRequestAllowed(req, HUB_TOKEN)
}

/** The sign-in page. A browser may not claim user 1, even on this Mac. */
function browserPage(req) {
  const origin = String(req.headers?.origin || "")
  if (origin.startsWith("chrome-extension://")) return false
  return /Mozilla\//.test(String(req.headers?.["user-agent"] || ""))
}

function bearerIsHubToken(req) {
  if (!HUB_TOKEN) return false
  const header = req.headers?.authorization
  const m = /^Bearer\s+(.+)$/i.exec(Array.isArray(header) ? header[0] : header || "")
  if (!m) return false
  const a = Buffer.from(m[1].trim())
  const b = Buffer.from(HUB_TOKEN)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Who may act as user 1 without a session: a phone paired with the hub
 * token, or a non-browser caller on this Mac (scripts, Telegram, the Chrome
 * history extension). A browser page on this Mac must log in like any other
 * device, so a new person at the Mac is never handed user 1's vault.
 */
function trustedAsOwner(req) {
  if (bearerIsHubToken(req)) return true
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false
  const ua = String(req.headers?.["user-agent"] || "")
  const origin = String(req.headers?.origin || "")
  return !/Mozilla\//.test(ua) || origin.startsWith("chrome-extension://")
}

export async function handleAuthApi(req, res, pathname) {
  if (!pathname.startsWith("/api/auth/")) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    send(res, 204, null)
    return true
  }
  if (pathname === "/api/auth/status" && req.method === "GET") {
    send(res, 200, { ok: true, ...accountsStatus(), canClaimOwner: !accountsStatus().ownerClaimed && deviceTrusted(req) })
    return true
  }
  if (pathname === "/api/auth/me" && req.method === "GET") {
    const account = sessionAccount(sessionTokenOf(req))
    if (!account) send(res, 401, { ok: false, error: "Not logged in." })
    else send(res, 200, { ok: true, account })
    return true
  }
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    logOut(sessionTokenOf(req))
    send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie("") })
    return true
  }
  if (pathname === "/api/auth/accept-terms" && req.method === "POST") {
    const account = sessionAccount(sessionTokenOf(req))
    if (!account) {
      send(res, 401, { ok: false, error: "Not logged in." })
      return true
    }
    let body
    try {
      body = JSON.parse((await readBody(req)) || "{}")
    } catch {
      send(res, 400, { ok: false, error: "Expected JSON." })
      return true
    }
    const result = acceptTerms(account.id, body.version)
    send(res, result.ok ? 200 : 400, result)
    return true
  }
  if (pathname === "/api/auth/ledger-sync" && req.method === "POST") {
    const account = sessionAccount(sessionTokenOf(req))
    if (!account) {
      send(res, 401, { ok: false, error: "Not logged in." })
      return true
    }
    let body
    try {
      body = JSON.parse((await readBody(req)) || "{}")
    } catch {
      send(res, 400, { ok: false, error: "Expected JSON." })
      return true
    }
    const result = setLedgerSync(account.id, body.ledgerSync === true)
    send(res, result.ok ? 200 : 400, result)
    return true
  }
  if ((pathname === "/api/auth/signup" || pathname === "/api/auth/login") && req.method === "POST") {
    if (tooManyTries(req)) {
      send(res, 429, { ok: false, error: "Too many tries. Wait a minute." })
      return true
    }
    let body
    try {
      body = JSON.parse((await readBody(req)) || "{}")
    } catch {
      send(res, 400, { ok: false, error: "Expected JSON." })
      return true
    }
    let result
    if (pathname === "/api/auth/signup") {
      const owner = body.owner === true
      if (owner && (!deviceTrusted(req) || browserPage(req))) {
        send(res, 403, { ok: false, error: "User 1 is not created from the sign-in page." })
        return true
      }
      const keepExisting = body.keepExisting === true && !owner && deviceTrusted(req)
      result = signUp({ email: body.email, username: body.username, password: body.password, device: body.device, owner, keepExisting, acceptTerms: typeof body.acceptTerms === "string" ? body.acceptTerms : "" })
    } else {
      result = logIn({ login: body.login, password: body.password, device: body.device })
    }
    if (!result.ok) send(res, 400, result)
    else send(res, 200, result, { "Set-Cookie": sessionCookie(result.token) })
    return true
  }
  send(res, 405, { ok: false, error: "Method not allowed" })
  return true
}

/**
 * Auth routes, then the request runs as its user. Any other `/api/` call
 * from nobody gets 401; a remote preflight (no headers yet) gets 204.
 * Mac-private feeds answer 403 to anyone but user 1.
 */
export async function withRequestUser(req, res, pathname, handle) {
  if (await handleAuthApi(req, res, pathname)) return
  const who = resolveRequestUser(req, { lookupSession: sessionAccount, deviceTrusted: trustedAsOwner(req) })
  const isPublic = PUBLIC_API.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  const isApi = pathname.startsWith("/api/") && !isPublic
  if (isApi && !who.user) {
    if (req.method === "OPTIONS") send(res, 204, null)
    else send(res, 401, { ok: false, error: who.reason || "Log in required.", login: true })
    return
  }
  if (who.account) req.brain2Session = true
  return runAsUser(who.user ?? ANON, async () => {
    if (OWNER_ONLY_API.some((p) => pathname.startsWith(p)) && refuseUnlessOwner(res)) return
    return handle()
  })
}
