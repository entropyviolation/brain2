import { describe, expect, it } from "vitest"
import { generateKeyPair, open, seal } from "../../scripts/sealed-box.mjs"
import { emptyHub } from "./merge.mjs"
import { drainRelayChatsOnce, readRelayPush } from "./relay-drain.mjs"

const keys = generateKeyPair()
const line = (id: string, text: string) => ({ id, at: "2026-12-14T18:00:00.000Z", who: "you", text, rev: 1 })

function upload(seq: number, session: string, text: string, id = "l1") {
  const payload = { v: 1, session, device: "mac", push: { convos: [{ id: "c1", lines: [line(id, text)] }], gone: { convos: [], lines: {} } } }
  return { seq, kind: "bim-chats", sealed: seal(keys.publicKey, JSON.stringify(payload)) }
}

function world(items: { seq: number; kind: string; sealed: string }[]) {
  const hubs = new Map<string, ReturnType<typeof emptyHub>>()
  const saved: string[] = []
  let cursor = 0
  let acked: { upto?: number; kind?: string } | null = null
  const accounts: Record<string, string> = { "session-ada": "2", "session-carl": "3" }
  const deps = {
    boxUrl: "https://relay.test",
    token: "pull",
    privateKey: keys.privateKey,
    open,
    accountOf: (session: string) => (accounts[session] ? { id: accounts[session] } : null),
    load: (id: string) => hubs.get(id) ?? emptyHub(),
    save: (id: string, hub: ReturnType<typeof emptyHub>) => {
      hubs.set(id, hub)
      saved.push(id)
    },
    getCursor: () => cursor,
    setCursor: (seq: number) => {
      cursor = seq
    },
    fetch: (async (url: string, init?: RequestInit) => {
      const u = new URL(url)
      if (u.pathname === "/uploads/ack") {
        acked = JSON.parse(String(init?.body))
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response
      }
      const after = Number(u.searchParams.get("after")) || 0
      return { ok: true, status: 200, json: async () => ({ items: items.filter((r) => r.seq > after && r.kind === "bim-chats") }) } as Response
    }) as typeof fetch,
  }
  return { deps, hubs, saved, acked: () => acked, cursor: () => cursor }
}

describe("relay chat drain", () => {
  it("reads a sealed chat push", () => {
    const raw = JSON.parse(new TextDecoder().decode(open(keys.privateKey, upload(1, "session-ada", "Ada Lovelace").sealed)))
    expect(readRelayPush(JSON.stringify(raw))?.session).toBe("session-ada")
    expect(readRelayPush("{}")).toBeNull()
    expect(readRelayPush("not json")).toBeNull()
  })

  it("files each upload under the account the session belongs to", async () => {
    const box = world([upload(1, "session-ada", "Ada Lovelace", "a"), upload(2, "session-carl", "Carl Jung", "c")])
    const run = await drainRelayChatsOnce(box.deps)
    expect(run?.users.sort()).toEqual(["2", "3"])
    expect(box.hubs.get("2")?.convos.c1.lines.a.text).toBe("Ada Lovelace")
    expect(box.hubs.get("3")?.convos.c1.lines.c.text).toBe("Carl Jung")
    expect(box.hubs.get("2")?.convos.c1.lines.c).toBeUndefined()
    expect(box.acked()).toEqual({ upto: 2, kind: "bim-chats" })
    expect(box.cursor()).toBe(2)
  })

  it("skips a session this hub does not know and still acks it", async () => {
    const box = world([upload(4, "no-one", "lost")])
    const run = await drainRelayChatsOnce(box.deps)
    expect(run).toMatchObject({ merged: 0, skipped: 1, users: [] })
    expect(box.saved).toEqual([])
    expect(box.cursor()).toBe(4)
  })

  it("leaves the cursor when the ack fails, after the lines are saved", async () => {
    const box = world([upload(1, "session-ada", "Ada Lovelace")])
    box.deps.fetch = (async (url: string) => {
      if (new URL(url).pathname === "/uploads/ack") return { ok: false, status: 500, json: async () => ({}) } as Response
      return { ok: true, status: 200, json: async () => ({ items: [upload(1, "session-ada", "Ada Lovelace")] }) } as Response
    }) as typeof fetch
    await expect(drainRelayChatsOnce(box.deps)).rejects.toThrow(/ack HTTP 500/)
    expect(box.hubs.get("2")?.convos.c1.lines.l1.text).toBe("Ada Lovelace")
    expect(box.cursor()).toBe(0)
  })

  it("stops before a seal it cannot open, and does not ack", async () => {
    const box = world([upload(1, "session-ada", "Ada Lovelace"), { seq: 2, kind: "bim-chats", sealed: "v1.nope.nope.nope.nope" }])
    await expect(drainRelayChatsOnce(box.deps)).rejects.toThrow()
    expect(box.saved).toEqual([])
    expect(box.cursor()).toBe(0)
    expect(box.acked()).toBeNull()
  })
})
