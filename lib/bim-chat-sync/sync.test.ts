import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { convoEntries, searchConvos, setConvoTitler, useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { emptyHub, mergePush, readSince } from "./merge.mjs"
import { useBimChatSyncStore } from "./store"
import { chatsOf, halvePart, pullNow, pushNow, setBimChatSyncDeps, startBimChatSync, stopBimChatSync, useBimSyncStatus } from "./sync"

// Two devices, one hub, in one page: each device's two stores are swapped in and out. Demo fiction only.
type Dev = "mac" | "iphone"
const T = (m: number) => `2026-12-02T10:${String(m).padStart(2, "0")}:00.000Z`
const you = (id: string, m: number, text: string): BimLine => ({ id, at: T(m), who: "you", text })
const bim = (id: string, m: number, text: string, extra: Partial<BimLine> = {}): BimLine => ({ id, at: T(m), who: "bim", text, status: "ok", ...extra })

let hub = emptyHub()
let up = true
let clock = 1_000
const saved: Partial<Record<Dev, { chat: object; sync: object }>> = {}
let current: Dev | null = null

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) }) as Response
const fakeFetch = (async (url: string, init?: RequestInit) => {
  if (!up) throw new Error("offline")
  const u = new URL(url, "http://hub")
  if (init?.method === "POST") {
    const body = JSON.parse(String(init.body))
    mergePush(hub, body, body.device)
    return json({ ok: true, seq: hub.seq })
  }
  const ids = (u.searchParams.get("ids") || "").split(",").filter(Boolean)
  return json({ ok: true, ...readSince(hub, Number(u.searchParams.get("since")) || 0, ids) })
}) as typeof fetch

const freshChat = (id: string) => ({ lines: [], openId: id, openStartedAt: "", openMeta: { title: "" }, past: [], busy: false, queued: 0 })
const freshSync = () => ({ dirty: {}, orphans: {}, gone: { convos: [], lines: {}, kept: [] }, chats: {}, cursor: 0, hub: "" })

/** Switch the page to device `d` (like opening the app there). */
function on(d: Dev): void {
  stopBimChatSync()
  if (current) {
    const c = useBimChatStore.getState()
    const s = useBimChatSyncStore.getState()
    saved[current] = { chat: { lines: c.lines, openId: c.openId, openStartedAt: c.openStartedAt, openMeta: c.openMeta, past: c.past }, sync: { dirty: s.dirty, orphans: s.orphans, gone: s.gone, chats: s.chats, cursor: s.cursor, hub: s.hub } }
  }
  current = d
  useBimChatStore.setState(saved[d]?.chat ?? freshChat(`open-${d}`))
  useBimChatSyncStore.setState(saved[d]?.sync ?? freshSync())
  setBimChatSyncDeps({ fetch: fakeFetch, hub: async () => ({ base: "", headers: {} }), device: () => d, now: () => ++clock })
  startBimChatSync()
}

const add = (...lines: BimLine[]) => useBimChatStore.setState((s) => ({ lines: [...s.lines, ...lines], openStartedAt: s.openStartedAt || lines[0].at }))
const ids = (lines: BimLine[]) => lines.map((l) => l.id)
const chat = (id: string) => chatsOf(useBimChatStore.getState()).find((c) => c.id === id)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] })
  setConvoTitler(async () => null)
  hub = emptyHub()
  up = true
  current = null
  delete saved.mac
  delete saved.iphone
})
afterEach(() => {
  stopBimChatSync()
  setBimChatSyncDeps(null)
  setConvoTitler(null)
  vi.useRealTimers()
})

describe("BIM chat sync between the Mac and the iPhone", () => {
  it("a chat started on the Mac shows on the phone and back, lines interleaved by time", async () => {
    on("mac")
    add(you("m1", 1, "Ada Lovelace called"), bim("m2", 2, "Noted."))
    await pullNow()
    on("iphone")
    await pullNow()
    expect(chat("open-mac")?.lines.map((l) => l.text)).toEqual(["Ada Lovelace called", "Noted."])
    expect(useBimChatSyncStore.getState().chats["open-mac"].origin).toBe("mac")
    useBimChatStore.getState().openConvo("open-mac")
    add(you("p1", 3, "Carl Jung at 4"))
    await pullNow()
    on("mac")
    add(you("m3", 4, "and Marilyn Monroe"))
    await pullNow()
    expect(ids(useBimChatStore.getState().lines)).toEqual(["m1", "m2", "p1", "m3"])
    expect(useBimChatStore.getState().lines.find((l) => l.id === "p1")?.from).toBe("iphone")
    on("iphone")
    await pullNow()
    expect(ids(useBimChatStore.getState().lines)).toEqual(["m1", "m2", "p1", "m3"])
  })

  it("a waiting slot stays on its device until its reply is in; a running turn's slot is kept through a pull", async () => {
    on("mac")
    add(you("y1", 1, "what is on today?"), bim("s1", 1, "…", { waiting: true, replyTo: "y1" }))
    await pullNow()
    expect(Object.keys(hub.convos["open-mac"].lines)).toEqual(["y1"])
    on("iphone")
    await pullNow()
    useBimChatStore.getState().openConvo("open-mac")
    add(you("p1", 2, "also Ada Lovelace"))
    await pullNow()
    on("mac")
    await pullNow()
    // The slot is still there, waiting, and the phone's line came in around it.
    expect(useBimChatStore.getState().lines.map((l) => [l.id, !!l.waiting])).toEqual([
      ["y1", false],
      ["s1", true],
      ["p1", false],
    ])
    useBimChatStore.setState((s) => ({ lines: s.lines.map((l) => (l.id === "s1" ? bim("s1", 3, "Nothing yet.", { replyTo: "y1" }) : l)) }))
    await pushNow()
    expect(hub.convos["open-mac"].lines.s1.text).toBe("Nothing yet.")
  })

  it("offline sends are kept and go up later, also across a reload", async () => {
    on("mac")
    up = false
    add(you("o1", 1, "sent offline"))
    expect(await pushNow()).toBe(false)
    expect(useBimChatSyncStore.getState().dirty.o1).toBeTruthy()
    // Reload: the stores come back from storage, the watcher starts over.
    on("iphone")
    on("mac")
    up = true
    expect(await pushNow()).toBe(true)
    expect(hub.convos["open-mac"].lines.o1.text).toBe("sent offline")
    expect(useBimChatSyncStore.getState().dirty).toEqual({})
    expect(useBimChatStore.getState().lines[0].rev).toBeGreaterThan(0)
  })

  it("a line the chat cap drops before it is sent is still sent", async () => {
    on("mac")
    up = false
    add(you("a", 1, "first"), you("b", 2, "second"))
    useBimChatStore.setState((s) => ({ lines: s.lines.slice(-1) }))
    expect(Object.keys(useBimChatSyncStore.getState().orphans)).toEqual(["a"])
    up = true
    await pushNow()
    expect(Object.keys(hub.convos["open-mac"].lines).sort()).toEqual(["a", "b"])
    expect(useBimChatSyncStore.getState().orphans).toEqual({})
  })

  it("a delete and a clear stay done on the other device", async () => {
    on("mac")
    add(you("a", 1, "keep me"))
    useBimChatStore.getState().newConvo()
    add(you("b", 2, "clear me"))
    const second = useBimChatStore.getState().openId
    await pullNow()
    on("iphone")
    await pullNow()
    expect(useBimChatStore.getState().past.map((c) => c.id).sort()).toEqual(["open-mac", second].sort())
    on("mac")
    useBimChatStore.getState().dropConvo("open-mac")
    useBimChatStore.getState().openConvo(second)
    useBimChatStore.getState().clear()
    await pullNow()
    on("iphone")
    // The phone pushes what it holds before it pulls: the deleted chat does not come back from it.
    await pullNow()
    expect(useBimChatStore.getState().past.map((c) => c.id)).toEqual([])
    expect(hub.convos["open-mac"]).toBeUndefined()
    expect(hub.kept["open-mac"].lines.a.text).toBe("keep me")
    expect(readSince(hub, 0).convos.find((c: { id: string }) => c.id === "open-mac")).toBeUndefined()
    expect(Object.keys(hub.convos[second].lines)).toEqual([])
  })

  it("a name you give on one device wins over a BIMBY name from the other", async () => {
    on("mac")
    add(you("a", 1, "x"))
    useBimChatStore.setState({ openMeta: { title: "Errands", titleBy: "ai", titledAt: 1 } })
    await pullNow()
    on("iphone")
    await pullNow()
    useBimChatStore.getState().renameConvo("open-mac", "Groceries")
    await pullNow()
    on("mac")
    // The Mac's BIMBY names it again before the Mac hears of the rename.
    useBimChatStore.setState({ openMeta: { title: "Store run", titleBy: "ai", titledAt: 3 } })
    await pullNow()
    expect(useBimChatStore.getState().openMeta).toMatchObject({ title: "Groceries", titleBy: "you" })
    on("iphone")
    await pullNow()
    expect(chat("open-mac")).toMatchObject({ title: "Groceries", titleBy: "you" })
  })

  it("a deleted line stays gone on the other device", async () => {
    on("mac")
    add(you("a", 1, "status"), bim("r", 2, "Here.", { replyTo: "a" }))
    await pullNow()
    on("iphone")
    await pullNow()
    on("mac")
    useBimChatStore.getState().dropLine("a")
    await pullNow()
    on("iphone")
    await pullNow()
    expect(chat("open-mac")?.lines.map((l) => l.id)).toEqual(["r"])
  })

  it("a Make secret rewrite on one device replaces the plain line on the other", async () => {
    on("mac")
    add(you("a", 1, "Carl Jung owes me"), bim("r", 2, "Noted.", { replyTo: "a" }))
    await pullNow()
    on("iphone")
    await pullNow()
    on("mac")
    useBimChatStore.setState((s) => ({ lines: s.lines.map((l) => (l.id === "a" ? { ...l, text: "\\secret Carl Jung owes me" } : l)) }))
    await pullNow()
    on("iphone")
    await pullNow()
    expect(chat("open-mac")?.lines.find((l) => l.id === "a")?.text).toBe("\\secret Carl Jung owes me")
  })

  it("an archived chat leaves the list on both devices and comes back when opened", async () => {
    on("mac")
    add(you("a", 1, "Ada's birthday plan"))
    const id = useBimChatStore.getState().openId
    await pullNow()
    useBimChatStore.getState().archiveConvo(id)
    await pullNow()
    on("iphone")
    await pullNow()
    expect(convoEntries(useBimChatStore.getState()).some((c) => c.id === id)).toBe(false)
    expect(searchConvos(useBimChatStore.getState(), "birthday").map((c) => c.id)).toContain(id)
    expect(hub.convos[id].archived).toBe(true)
    useBimChatStore.getState().openConvo(id)
    await pullNow()
    on("mac")
    await pullNow()
    expect(useBimChatStore.getState().past.find((c) => c.id === id)?.archived).toBeUndefined()
    expect(convoEntries(useBimChatStore.getState()).some((c) => c.id === id)).toBe(true)
    expect(hub.kept[id]).toBeUndefined()
  })

  it("when the hub is down, a downloaded build leaves the lines at the relay and clears them", async () => {
    on("mac")
    up = false
    const sent: { lines: string[] }[] = []
    setBimChatSyncDeps({
      fetch: fakeFetch,
      hub: async () => ({ base: "http://hub.example", headers: {} }),
      relay: async () => async (part) => {
        sent.push({ lines: part.convos.flatMap((c) => c.lines.map((l) => l.text)) })
        return { ok: true, seq: 1 }
      },
      device: () => "mac",
      now: () => ++clock,
    })
    add(you("r1", 1, "Ada Lovelace"))
    expect(await pushNow()).toBe(true)
    expect(sent).toEqual([{ lines: ["Ada Lovelace"] }])
    expect(useBimChatSyncStore.getState().dirty).toEqual({})
    expect(chat("open-mac")?.lines.find((l) => l.id === "r1")?.rev).toBeGreaterThan(0)
    expect(useBimSyncStatus.getState().state).toBe("ok")
  })
})

describe("a relay part that is too big", () => {
  it("splits into two", () => {
    const gone = { convos: ["c"], lines: {}, kept: [] }
    const part = { convos: [{ id: "c", lines: [you("a", 1, "Ada"), you("b", 2, "Carl")] }], gone }
    const halves = halvePart(part)
    expect(halves?.[0].convos[0].lines.map((l) => l.id)).toEqual(["a"])
    expect(halves?.[1].convos[0].lines.map((l) => l.id)).toEqual(["b"])
    expect(halves?.[0].gone).toBe(gone)
    expect(halves?.[1].gone.convos).toEqual([])
  })
})
