import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { _setAccountsFileForTests } from "@/scripts/accounts.mjs"
import { _resetAuthTriesForTests, withRequestUser } from "@/scripts/auth-api.mjs"
import { currentUser } from "@/scripts/user-scope.mjs"
import { TERMS_VERSION } from "@/lib/terms.mjs"

const BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit Chrome"

type Fake = { status: number; headers: Record<string, string>; body: string }

function req(opts: { method?: string; url: string; headers?: Record<string, string>; ip?: string; body?: unknown }) {
  const r = Readable.from(opts.body === undefined ? [] : [Buffer.from(JSON.stringify(opts.body))]) as Readable & Record<string, unknown>
  r.method = opts.method ?? "GET"
  r.url = opts.url
  r.headers = { host: "localhost:3000", ...(opts.headers ?? {}) }
  r.socket = { remoteAddress: opts.ip ?? "127.0.0.1" }
  return r as never
}

function res() {
  const out: Fake = { status: 0, headers: {}, body: "" }
  const r = {
    writeHead(status: number, headers?: Record<string, string>) {
      out.status = status
      Object.assign(out.headers, headers ?? {})
    },
    end(body?: string) {
      out.body = body ?? ""
    },
  }
  return { r: r as never, out }
}

/** Runs one request through the server wrapper; `ran` is the user the handler ran as, or null. */
async function hit(opts: Parameters<typeof req>[0]) {
  const { r, out } = res()
  let ran: string | null = null
  const pathname = new URL(opts.url, "http://x").pathname
  await withRequestUser(req(opts), r, pathname, async () => {
    ran = currentUser()
  })
  return { ...out, json: out.body ? JSON.parse(out.body) : null, ran }
}

let dir: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "b2-auth-"))
  _setAccountsFileForTests(path.join(dir, "accounts.json"))
  _resetAuthTriesForTests()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  _setAccountsFileForTests()
})

/** Agrees to the current terms unless the body says otherwise. */
const signup = (body: Record<string, unknown>, ip = "127.0.0.1", ua = BROWSER) =>
  hit({ method: "POST", url: "/api/auth/signup", body: { acceptTerms: TERMS_VERSION, ...body }, ip, headers: { "user-agent": ua } })

describe("accounts", () => {
  it("lets a script on the Mac claim user 1 once, and never from the sign-in page or another address", async () => {
    const remote = await signup({ email: "a@x.io", username: "a", password: "password1", owner: true }, "192.168.1.9", "brain2-setup")
    expect(remote.status).toBe(403)
    const page = await signup({ email: "page@x.io", username: "page", password: "password1", owner: true })
    expect(page.status).toBe(403)
    const mine = await signup({ email: "owner@x.io", username: "owner", password: "password1", owner: true }, "127.0.0.1", "brain2-setup")
    expect(mine.json.account.id).toBe("1")
    const again = await signup({ email: "b@x.io", username: "b", password: "password1", owner: true }, "127.0.0.1", "brain2-setup")
    expect(again.status).toBe(400)
  })

  it("gives a new person an id that never held data", async () => {
    mkdirSync(path.join(dir, "users", "2"), { recursive: true })
    const r = await signup({ email: "m@x.io", username: "marilyn", password: "password1" }, "192.168.1.9")
    expect(r.json.account.id).toBe("3")
  })

  it("keeps every existing file when the first new person says the data is theirs", async () => {
    writeFileSync(path.join(dir, "shared-persist.json"), '{"items":{"brain2-task-storage":"keep-me"}}')
    mkdirSync(path.join(dir, "phone-sync"), { recursive: true })
    writeFileSync(path.join(dir, "phone-sync", "runs.json"), '{"runs":[1]}')
    const status = await hit({ url: "/api/auth/status" })
    expect(status.json.legacyVault).toBe(true)
    const r = await signup({ email: "ada@x.io", username: "ada", password: "password1", keepExisting: true })
    expect(r.status).toBe(200)
    expect(r.json.account.id).toBe("2")
    expect(r.json.legacyScope).toBe(true)
    expect(readFileSync(path.join(dir, "shared-persist.json"), "utf8")).toContain("keep-me")
    expect(readFileSync(path.join(dir, "phone-sync", "runs.json"), "utf8")).toContain('"runs"')
    expect(existsSync(path.join(dir, "users", "2"))).toBe(false)
    const disk = JSON.parse(readFileSync(path.join(dir, "accounts.json"), "utf8"))
    expect(disk.deviceOwnerId).toBe("2")
    expect(disk.accounts).toHaveLength(1)
    const again = await hit({ method: "POST", url: "/api/auth/login", body: { login: "ada", password: "password1" } })
    expect(again.json.legacyScope).toBe(true)
    const other = await signup({ email: "alan@x.io", username: "alan", password: "password1", keepExisting: true })
    expect(other.json.account.id).toBe("3")
    expect(other.json.legacyScope).toBe(false)
    expect(readFileSync(path.join(dir, "shared-persist.json"), "utf8")).toContain("keep-me")
  })

  it("does not give this Mac's vault to a new person signing up from another address", async () => {
    writeFileSync(path.join(dir, "shared-persist.json"), "owner-vault")
    const r = await signup({ email: "ada@x.io", username: "ada", password: "password1", keepExisting: true }, "192.168.1.9")
    expect(r.json.account.id).toBe("2")
    expect(r.json.legacyScope).toBe(false)
    expect(JSON.parse(readFileSync(path.join(dir, "accounts.json"), "utf8")).deviceOwnerId).toBe("1")
    expect(readFileSync(path.join(dir, "shared-persist.json"), "utf8")).toBe("owner-vault")
  })

  it("leaves the files in place when user 1 claims them", async () => {
    writeFileSync(path.join(dir, "shared-persist.json"), "owner-vault")
    const mine = await signup({ email: "owner@x.io", username: "owner", password: "password1", owner: true, keepExisting: true }, "127.0.0.1", "brain2-setup")
    expect(mine.json.account.id).toBe("1")
    expect(mine.json.legacyScope).toBe(false)
    expect(readFileSync(path.join(dir, "shared-persist.json"), "utf8")).toBe("owner-vault")
    expect(JSON.parse(readFileSync(path.join(dir, "accounts.json"), "utf8")).deviceOwnerId).toBe("1")
  })

  it("stores only a password hash and a token hash", async () => {
    const r = await signup({ email: "m@x.io", username: "marilyn", password: "password1" })
    const disk = readFileSync(path.join(dir, "accounts.json"), "utf8")
    expect(disk).not.toContain("password1")
    expect(disk).not.toContain(r.json.token)
  })

  it("logs in by email or username and refuses a wrong password", async () => {
    await signup({ email: "m@x.io", username: "marilyn", password: "password1" })
    const bad = await hit({ method: "POST", url: "/api/auth/login", body: { login: "marilyn", password: "nope-nope" } })
    expect(bad.status).toBe(400)
    const good = await hit({ method: "POST", url: "/api/auth/login", body: { login: "M@X.io", password: "password1" } })
    expect(good.json.account.username).toBe("marilyn")
    expect(good.headers["Set-Cookie"]).toContain("HttpOnly")
  })
})

describe("who a request runs as", () => {
  it("runs a session as its own user", async () => {
    const { json } = await signup({ email: "m@x.io", username: "marilyn", password: "password1" }, "192.168.1.9")
    const r = await hit({ url: "/api/persist", ip: "192.168.1.9", headers: { "x-brain2-session": json.token, "x-brain2-user": json.account.id, "user-agent": BROWSER } })
    expect(r.ran).toBe(json.account.id)
  })

  it("never hands user 1's vault to a browser on this Mac without a session", async () => {
    const r = await hit({ url: "/api/persist", headers: { "user-agent": BROWSER } })
    expect(r.status).toBe(401)
    expect(r.ran).toBeNull()
  })

  it("never falls back to user 1 for a device scoped to another user", async () => {
    const r = await hit({ url: "/api/persist", headers: { "x-brain2-user": "2" } })
    expect(r.status).toBe(401)
  })

  it("refuses a signed-out token instead of falling back", async () => {
    const r = await hit({ url: "/api/persist", headers: { "x-brain2-session": "x".repeat(43) } })
    expect(r.status).toBe(401)
  })

  it("refuses a session that claims someone else's vault", async () => {
    const { json } = await signup({ email: "m@x.io", username: "marilyn", password: "password1" })
    const r = await hit({ url: "/api/persist", headers: { "x-brain2-session": json.token, "x-brain2-user": "1" } })
    expect(r.ran).toBeNull()
    expect(r.status).toBe(401)
  })

  it("still runs scripts on this Mac as user 1", async () => {
    const r = await hit({ url: "/api/ingest/pending", headers: { "user-agent": "node" } })
    expect(r.ran).toBe("1")
  })

  it("keeps user 1's Mac feeds from another user", async () => {
    const { json } = await signup({ email: "m@x.io", username: "marilyn", password: "password1" })
    const r = await hit({ url: "/api/chrome-history", headers: { "x-brain2-session": json.token, "x-brain2-user": json.account.id } })
    expect(r.status).toBe(403)
  })

  it("lets anyone load the page itself", async () => {
    const r = await hit({ url: "/", ip: "192.168.1.9", headers: { "user-agent": BROWSER } })
    expect(r.ran).toBe("anon")
  })
})

describe("terms and admin-ledger sharing", () => {
  const ledgerSync = (token: string, value: unknown) =>
    hit({ method: "POST", url: "/api/auth/ledger-sync", body: { ledgerSync: value }, headers: { "x-brain2-session": token, "user-agent": BROWSER } })
  const accept = (token: string, version: unknown) =>
    hit({ method: "POST", url: "/api/auth/accept-terms", body: { version }, headers: { "x-brain2-session": token, "user-agent": BROWSER } })
  const disk = () => JSON.parse(readFileSync(path.join(dir, "accounts.json"), "utf8"))

  it("refuses a sign up that did not agree to the current terms", async () => {
    const none = await signup({ email: "ada@x.io", username: "ada", password: "password1", acceptTerms: undefined }, "192.168.1.9")
    expect(none.status).toBe(400)
    const stale = await signup({ email: "ada@x.io", username: "ada", password: "password1", acceptTerms: "2020-01-01" }, "192.168.1.9")
    expect(stale.status).toBe(400)
    expect(existsSync(path.join(dir, "accounts.json")) ? disk().accounts : []).toHaveLength(0)
  })

  it("turns sharing on and records the terms when a sign up agrees", async () => {
    const r = await signup({ email: "ada@x.io", username: "ada", password: "password1" }, "192.168.1.9")
    expect(r.json.account.ledgerSync).toBe(true)
    expect(r.json.account.termsVersion).toBe(TERMS_VERSION)
    expect(disk().accounts[0]).toMatchObject({ ledgerSync: true, termsVersion: TERMS_VERSION })
  })

  it("will not let an account that agreed turn sharing off", async () => {
    const r = await signup({ email: "ada@x.io", username: "ada", password: "password1" }, "192.168.1.9")
    const off = await ledgerSync(r.json.token, false)
    expect(off.status).toBe(400)
    expect(disk().accounts[0].ledgerSync).toBe(true)
  })

  it("lets an account from before the terms keep its opt-in until it agrees", async () => {
    const r = await signup({ email: "ada@x.io", username: "ada", password: "password1" }, "192.168.1.9")
    const db = disk()
    delete db.accounts[0].termsVersion
    delete db.accounts[0].termsAcceptedAt
    db.accounts[0].ledgerSync = false
    writeFileSync(path.join(dir, "accounts.json"), JSON.stringify(db))
    _setAccountsFileForTests(path.join(dir, "accounts.json"))
    const token = r.json.token
    expect((await ledgerSync(token, true)).json.account.ledgerSync).toBe(true)
    expect((await ledgerSync(token, false)).json.account.ledgerSync).toBe(false)
    expect((await accept(token, "2020-01-01")).status).toBe(400)
    const ok = await accept(token, TERMS_VERSION)
    expect(ok.status).toBe(200)
    expect(ok.json.account).toMatchObject({ ledgerSync: true, termsVersion: TERMS_VERSION })
    expect((await ledgerSync(token, false)).status).toBe(400)
  })

  it("puts user 1, the admin, on the ledger from the start and keeps it there", async () => {
    const r = await signup({ email: "carl@x.io", username: "carl", password: "password1", owner: true }, "127.0.0.1", "brain2-setup")
    expect(r.json.account).toMatchObject({ id: "1", ledgerSync: true })
    expect(disk().accounts[0].ledgerSync).toBe(true)
    const off = await ledgerSync(r.json.token, false)
    expect(off.status).toBe(400)
    expect(disk().accounts[0].ledgerSync).toBe(true)
  })

  it("counts an older user 1 with no sharing field as on the ledger", async () => {
    const r = await signup({ email: "carl@x.io", username: "carl", password: "password1", owner: true }, "127.0.0.1", "brain2-setup")
    const db = disk()
    delete db.accounts[0].ledgerSync
    writeFileSync(path.join(dir, "accounts.json"), JSON.stringify(db))
    _setAccountsFileForTests(path.join(dir, "accounts.json"))
    expect((await ledgerSync(r.json.token, true)).json.account.ledgerSync).toBe(true)
  })

  it("refuses a sync or terms change from someone not logged in", async () => {
    expect((await ledgerSync("x".repeat(43), true)).status).toBe(401)
    expect((await accept("x".repeat(43), TERMS_VERSION)).status).toBe(401)
  })
})
