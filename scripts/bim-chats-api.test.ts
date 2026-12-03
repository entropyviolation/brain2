import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { handleBimChatsApi, loadBimChats } from "@/scripts/bim-chats-api.mjs"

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

function mockReq(method: string, url: string, opts: { remote?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const raw = opts.body === undefined ? undefined : Buffer.from(JSON.stringify(opts.body))
  return {
    method,
    url,
    headers: opts.headers || {},
    socket: { remoteAddress: opts.remote || "127.0.0.1" },
    destroy() {},
    on(event: string, cb: (arg?: Buffer) => void) {
      if (event === "data" && raw) cb(raw)
      if (event === "end") cb()
    },
  }
}

let dir = ""
let file = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bim-chats-"))
  file = path.join(dir, "private", "bim-chats.json")
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const call = async (method: string, url: string, opts: Parameters<typeof mockReq>[2] = {}) => {
  const res = mockRes()
  const handled = await handleBimChatsApi(mockReq(method, url, opts) as never, res as never, url.split("?")[0], { file, token: "tok" })
  return { handled, status: res.status, body: res.body() }
}

describe("/api/bim-chats", () => {
  it("leaves other routes alone", async () => {
    expect((await call("GET", "/api/bim-chatsX")).handled).toBe(false)
  })

  it("merges pushes from both devices and serves them, whole or since a seq", async () => {
    const a = await call("POST", "/api/bim-chats", { body: { device: "mac", convos: [{ id: "c1", title: "", lines: [{ id: "l1", at: "2026-12-02T10:00:00.000Z", who: "you", text: "Ada Lovelace" }] }], gone: { convos: [], lines: {} } } })
    expect(a).toMatchObject({ status: 200, body: { ok: true, seq: 1 } })
    await call("POST", "/api/bim-chats", { body: { device: "iphone", convos: [{ id: "c1", lines: [{ id: "l2", at: "2026-12-02T10:01:00.000Z", who: "you", text: "Carl Jung" }] }] } })
    const all = await call("GET", "/api/bim-chats")
    expect(all.body.seq).toBe(2)
    expect(all.body.convos[0].lines.map((l: { from: string }) => l.from)).toEqual(["mac", "iphone"])
    const since = await call("GET", "/api/bim-chats?since=1")
    expect(since.body.convos[0].lines.map((l: { id: string }) => l.id)).toEqual(["l2"])
    // Written atomically to the user's private folder, no tmp file left.
    expect(fs.readdirSync(path.dirname(file))).toEqual(["bim-chats.json"])
    expect(loadBimChats(file).convos.c1.origin).toBe("mac")
  })

  it("a caller off this Mac needs the token", async () => {
    const off = await call("GET", "/api/bim-chats", { remote: "192.168.1.9" })
    expect(off.status).toBe(401)
    const ok = await call("GET", "/api/bim-chats", { remote: "192.168.1.9", headers: { authorization: "Bearer tok" } })
    expect(ok.status).toBe(200)
  })

  it("a bad body is refused and the file is untouched", async () => {
    const res = mockRes()
    const req = { method: "POST", url: "/api/bim-chats", headers: {}, socket: { remoteAddress: "127.0.0.1" }, on: (e: string, cb: (b?: Buffer) => void) => (e === "data" ? cb(Buffer.from("{not json")) : e === "end" ? cb() : undefined) }
    await handleBimChatsApi(req as never, res as never, "/api/bim-chats", { file, token: "tok" })
    expect(res.status).toBe(400)
    expect(fs.existsSync(file)).toBe(false)
  })
})
