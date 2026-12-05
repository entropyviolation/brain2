import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanEvent, handleAppHealthApi } from "@/scripts/app-health-api.mjs"
import { runAsUser } from "@/scripts/user-scope.mjs"

function mockRes() {
  const chunks: Buffer[] = []
  let status = 0
  return {
    get status() {
      return status
    },
    body: () => JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"),
    writeHead(code: number) {
      status = code
    },
    end(data?: string | Buffer) {
      if (data) chunks.push(Buffer.from(data))
    },
  }
}

function mockReq(method: string, body: unknown, remote = "127.0.0.1") {
  const raw = Buffer.from(JSON.stringify(body))
  return {
    method,
    url: "/api/app-health",
    headers: {},
    socket: { remoteAddress: remote },
    destroy() {},
    on(event: string, cb: (arg?: Buffer) => void) {
      if (event === "data") cb(raw)
      if (event === "end") cb()
    },
  }
}

let dir = ""
let file = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-health-"))
  file = path.join(dir, "private", "app-health.jsonl")
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const post = async (body: unknown, remote?: string) => {
  const res = mockRes()
  const handled = await runAsUser("3", () => handleAppHealthApi(mockReq("POST", body, remote) as never, res as never, "/api/app-health", { file, token: "tok" }))
  return { handled, status: res.status, body: res.body() }
}

describe("/api/app-health", () => {
  it("cleans events: known kinds only, cut to size", () => {
    expect(cleanEvent({ t: "screen", at: "2026-12-01T10:00:00Z", screen: "home/habits" })).toEqual({ t: "screen", at: "2026-12-01T10:00:00.000Z", screen: "home/habits" })
    expect(cleanEvent({ t: "error", msg: "x".repeat(900), count: 3 })?.msg).toHaveLength(500)
    expect(cleanEvent({ t: "cookie", msg: "nope" })).toBeNull()
    expect(cleanEvent({ t: "error", msg: "  " })).toBeNull()
  })

  it("appends the user's events with their id and device", async () => {
    const r = await post({ device: "iPhone app", events: [{ t: "error", msg: "TypeError: x is undefined", count: 2 }, { t: "screen", screen: "lists" }, { t: "bogus" }] })
    expect(r).toMatchObject({ handled: true, status: 200, body: { ok: true, kept: 2 } })
    const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ t: "error", user: "3", device: "iPhone app", count: 2 })
  })

  it("refuses a caller off this Mac with no session or token", async () => {
    expect((await post({ events: [{ t: "screen", screen: "x" }] }, "192.168.1.9")).status).toBe(401)
    expect(fs.existsSync(file)).toBe(false)
  })
})
