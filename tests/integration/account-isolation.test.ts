import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { _setAccountsFileForTests, signUp } from "@/scripts/accounts.mjs"
import { _resetAuthTriesForTests, withRequestUser } from "@/scripts/auth-api.mjs"
import { _resetSharedPersistForTests, flushSharedPersistSync } from "@/scripts/persist-api.mjs"
import { createWindowApi } from "@/scripts/api/router.mjs"
import { _setDataRootForTests, hubServesRequest } from "@/scripts/user-scope.mjs"
import { sessionAccount } from "@/scripts/accounts.mjs"
import { TERMS_VERSION } from "@/lib/terms.mjs"

/**
 * Two accounts on one hub. Every call goes through the same wrapper and route
 * table the dev and prod servers use (`withRequestUser` + `createWindowApi`),
 * so this tests the real gate, not a copy of it. Each door that keeps a user's
 * data is covered: the vault (`/api/persist`), the BIM chat relay
 * (`/api/bim-chats`), the phone sync (`/api/sync`), the message queue
 * (`/api/ingest`), and the always-on phone hub's own gate.
 *
 * Fixture names are from the approved famous-names list. No real data.
 */

type Out = { status: number; body: string }
const BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit Chrome"

function makeReq(method: string, url: string, headers: Record<string, string>, body?: unknown) {
  const r = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as Readable & Record<string, unknown>
  r.method = method
  r.url = url
  r.headers = { host: "localhost:3000", "user-agent": BROWSER, ...headers }
  r.socket = { remoteAddress: "127.0.0.1" }
  return r as never
}

const api = createWindowApi()
let root = ""
let ada = ""
let carl = ""

async function hit(method: string, url: string, token: string | null, body?: unknown, extra: Record<string, string> = {}) {
  const out: Out = { status: 0, body: "" }
  const res = {
    statusCode: 200,
    setHeader() {},
    writeHead(status: number) {
      out.status = status
    },
    end(b?: string | Buffer) {
      out.body = b ? String(b) : ""
      if (!out.status) out.status = res.statusCode
    },
  }
  const headers = { ...(token ? { "x-brain2-session": token } : {}), ...extra }
  const pathname = new URL(url, "http://x").pathname
  await withRequestUser(makeReq(method, url, headers, body), res as never, pathname, async () => {
    if (!(await api(makeReq(method, url, headers, body), res as never, pathname))) {
      out.status = out.status || 404
    }
  })
  let json: Record<string, unknown> | null = null
  try {
    json = out.body ? JSON.parse(out.body) : null
  } catch {
    /* not json */
  }
  return { status: out.status, text: out.body, json }
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "b2-iso-"))
  mkdirSync(path.join(root, "data"), { recursive: true })
  _setAccountsFileForTests(path.join(root, "data", "accounts.json"))
  _setDataRootForTests(root)
  _resetSharedPersistForTests(path.join(root, "data", "shared-persist.json"))
  _resetAuthTriesForTests()
  delete process.env.BRAIN2_BIM_CHATS_FILE
  const a = signUp({ email: "ada@example.test", username: "ada", password: "analytical-engine", device: "t", acceptTerms: TERMS_VERSION })
  const c = signUp({ email: "carl@example.test", username: "carl", password: "shadow-archetype", device: "t", acceptTerms: TERMS_VERSION })
  if (!("token" in a) || !("token" in c)) throw new Error("fixture accounts failed")
  ada = a.token
  carl = c.token
})

afterEach(() => {
  _resetSharedPersistForTests()
  _setDataRootForTests()
  _setAccountsFileForTests()
  rmSync(root, { recursive: true, force: true })
})

describe("two accounts cannot read each other", () => {
  it("vault: a write by one never shows in the other's read or files", async () => {
    const put = await hit("POST", "/api/persist", ada, { name: "brain2-goals-store", value: '{"state":{"goals":["difference-engine"]}}' })
    expect(put.status).toBe(200)
    expect((await hit("GET", "/api/persist", ada)).text).toContain("difference-engine")
    const theirs = await hit("GET", "/api/persist", carl)
    expect(theirs.status).toBe(200)
    expect(theirs.text).not.toContain("difference-engine")
    const health = await hit("GET", "/api/persist/health", carl)
    expect(health.json?.keyCount).toBe(0)

    await hit("POST", "/api/persist", carl, { name: "brain2-goals-store", value: '{"state":{"goals":["active-imagination"]}}' })
    flushSharedPersistSync()
    const files = walk(path.join(root, "data", "users"))
    for (const f of files) {
      const text = readFileSync(f).toString("latin1")
      const mine = f.includes(`${path.sep}2${path.sep}`)
      expect(text.includes("difference-engine"), f).toBe(mine)
      expect(text.includes("active-imagination"), f).toBe(!mine)
    }
  })

  it("BIM chat relay: one account's chats never come back to the other", async () => {
    const line = { id: "l1", at: "2026-12-02T10:00:00.000Z", who: "you", text: "Marilyn Monroe, call back" }
    const push = await hit("POST", "/api/bim-chats", ada, { device: "mac", convos: [{ id: "c1", title: "", lines: [line] }], gone: { convos: [], lines: {} } })
    expect(push.status).toBe(200)
    expect((await hit("GET", "/api/bim-chats", ada)).text).toContain("Marilyn Monroe")
    const theirs = await hit("GET", "/api/bim-chats", carl)
    expect(theirs.status).toBe(200)
    expect(theirs.text).not.toContain("Marilyn Monroe")
    expect(theirs.text).not.toContain('"c1"')
    // Asking for the other's chat id by name gets nothing.
    expect((await hit("GET", "/api/bim-chats?ids=c1", carl)).text).not.toContain("Marilyn Monroe")
    const stored = walk(path.join(root, "data")).filter((f) => f.endsWith("bim-chats.json"))
    expect(stored).toHaveLength(1)
    expect(stored[0]).toContain(`${path.sep}users${path.sep}2${path.sep}`)
  })

  it("phone sync: a pushed snapshot is only that account's", async () => {
    const backup = { app: "brain2", exportedAt: "2026-12-02T10:00:00.000Z", stores: { "brain2-task-storage": { state: { tasks: [{ id: "t1", title: "Ada's private task" }], lists: [] } } } }
    expect((await hit("POST", "/api/sync/push", ada, { backup })).status).toBe(200)
    expect((await hit("GET", "/api/sync/pull", ada)).text).toContain("Ada's private task")
    const status = await hit("GET", "/api/sync/status", carl)
    expect(status.json).toMatchObject({ ok: true, hasData: false })
    const pull = await hit("GET", "/api/sync/pull", carl)
    expect(pull.text).not.toContain("Ada's private task")
    // A push from the other account does not overwrite or merge with it.
    const smaller = { ...backup, stores: { "brain2-task-storage": { state: { tasks: [{ id: "t9", title: "Carl's task" }], lists: [] } } } }
    expect((await hit("POST", "/api/sync/push", carl, { backup: smaller })).status).toBe(200)
    expect((await hit("GET", "/api/sync/pull", ada)).text).not.toContain("Carl's task")
  })

  it("message queue: pending texts stay with their account", async () => {
    await hit("POST", "/api/ingest/enqueue", ada, { chatId: "1", text: "buy milk" })
    expect((await hit("GET", "/api/ingest/status", ada)).json?.pending).toBe(1)
    expect((await hit("GET", "/api/ingest/status", carl)).json?.pending).toBe(0)
    const drained = await hit("GET", "/api/ingest/pending", carl)
    expect(drained.text).not.toContain("buy milk")
    expect((await hit("GET", "/api/ingest/status", ada)).json?.pending).toBe(1)
  })
})

describe("a request cannot reach another account's door", () => {
  it("refuses a session scoped to someone else's id", async () => {
    await hit("POST", "/api/persist", ada, { name: "brain2-goals-store", value: '{"state":{"goals":["difference-engine"]}}' })
    const me = sessionAccount(ada) as { id: string }
    const spoof = await hit("GET", "/api/persist", carl, undefined, { "x-brain2-user": me.id })
    expect(spoof.status).toBe(401)
    expect(spoof.text).not.toContain("difference-engine")
    const beacon = await hit("GET", `/api/persist?brain2User=${me.id}`, carl)
    expect(beacon.status).toBe(401)
  })

  it("refuses an unknown session, and a claim with no session", async () => {
    const forged = await hit("GET", "/api/persist", "0".repeat(64))
    expect(forged.status).toBe(401)
    const me = sessionAccount(ada) as { id: string }
    const bare = await hit("GET", "/api/persist", null, undefined, { "x-brain2-user": me.id })
    expect(bare.status).toBe(401)
    const nobody = await hit("GET", "/api/sync/pull", null)
    expect(nobody.status).toBe(401)
  })

  it("is never handed user 1's vault after a sign out", async () => {
    await hit("POST", "/api/auth/logout", ada)
    const after = await hit("GET", "/api/persist", ada)
    expect(after.status).toBe(401)
  })

  it("keeps the Mac's private feeds for the device owner", async () => {
    for (const url of ["/api/notes", "/api/screentime", "/api/chrome-history", "/api/shopping-cart", "/api/phone-sync/status", "/api/phone-texts", "/api/file-activity"]) {
      const r = await hit("GET", url, ada)
      expect(r.status, url).toBe(403)
    }
  })

  it("keeps path tricks out of the user folder", async () => {
    const r = await hit("GET", "/api/persist", ada, undefined, { "x-brain2-user": "../1" })
    expect(r.status).toBe(200)
    expect(walk(path.join(root, "data", "users")).every((f) => !f.includes(".."))).toBe(true)
  })
})

describe("doors added after the first isolation pass", () => {
  it("keeps the private docs library from a non-owner account", async () => {
    expect((await hit("GET", "/api/code-docs", ada)).status).toBe(403)
    expect((await hit("GET", "/api/code-docs/raw/TEST_ACCOUNT.md", ada)).status).toBe(403)
  })
})

describe("the always-on phone hub", () => {
  const req = (headers: Record<string, string>, url = "/api/persist") => ({ headers, url })
  it("serves the device owner and refuses every other account", () => {
    const lookup = (t: string) => (t === "owner-token" ? { id: "1" } : t === "other-token" ? { id: "2" } : null)
    expect(hubServesRequest(req({}), "1", lookup)).toBe(true)
    expect(hubServesRequest(req({ "x-brain2-session": "owner-token" }), "1", lookup)).toBe(true)
    expect(hubServesRequest(req({ "x-brain2-session": "other-token" }), "1", lookup)).toBe(false)
    expect(hubServesRequest(req({ "x-brain2-session": "forged" }), "1", lookup)).toBe(false)
    expect(hubServesRequest(req({ "x-brain2-user": "2" }), "1", lookup)).toBe(false)
    expect(hubServesRequest(req({}, "/api/persist?brain2User=2"), "1", lookup)).toBe(false)
  })

  it("serves a device owner who is not user 1, and refuses user 1", () => {
    const lookup = (t: string) => (t === "a" ? { id: "2" } : t === "b" ? { id: "1" } : null)
    expect(hubServesRequest(req({}), "2", lookup)).toBe(true)
    expect(hubServesRequest(req({ "x-brain2-session": "a" }), "2", lookup)).toBe(true)
    expect(hubServesRequest(req({ "x-brain2-session": "b" }), "2", lookup)).toBe(false)
    expect(hubServesRequest(req({ "x-brain2-user": "1" }), "2", lookup)).toBe(false)
    expect(hubServesRequest(req({}, "/api/persist?brain2User=1"), "2", lookup)).toBe(false)
  })
})
