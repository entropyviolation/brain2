/**
 * scripts/bim-chat-test-api.test.ts — The BIM chat test route: reads chats, writes only its own file
 *
 * Temp files only. Reruns need the sealed worker and the local models, so they are checked by hand, not here.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { bimBuild, editTags, handleBimChatTest, loadTestState } from "./bim-chat-test-api.mjs"

let dir = ""
let chatsFile = ""
let stateFile = ""

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bim-chat-test-"))
  chatsFile = path.join(dir, "bim-chats.json")
  stateFile = path.join(dir, "private", "bim-chat-test.json")
  fs.writeFileSync(
    chatsFile,
    JSON.stringify({
      convos: {
        c1: {
          id: "c1",
          title: "Morning",
          lines: {
            y1: { id: "y1", at: "2026-11-01T09:00:00.000Z", who: "you", text: "call Ada Lovelace" },
            b1: { id: "b1", at: "2026-11-01T09:00:01.000Z", who: "bim", text: "Added.", replyTo: "y1" },
          },
        },
      },
    }),
  )
})

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

function call(method: string, body?: unknown): Promise<{ status: number; b: any }> {
  return new Promise((done) => {
    handleBimChatTest({ method }, {}, {
      root: dir,
      chatsFile,
      stateFile,
      vaultFile: () => path.join(dir, "no-vault.json"),
      sendJson: (_res: unknown, status: number, b: unknown) => done({ status, b }),
      readBody: async () => JSON.stringify(body ?? {}),
    })
  })
}

describe("bim-chat-test api", () => {
  it("serves the pairs with empty reruns and notes, and an off worker", async () => {
    const { status, b } = await call("GET")
    expect(status).toBe(200)
    expect(b.pairs.map((p: { text: string }) => p.text)).toEqual(["call Ada Lovelace"])
    expect(b.reruns).toEqual({})
    expect(b.notes).toEqual({})
    expect(b.worker.state).toBe("off")
  })

  it("saves an optimal note, and removes it when empty", async () => {
    const saved = await call("POST", { note: { id: "y1", optimal: "File it for tomorrow." } })
    expect(saved.b.note.optimal).toBe("File it for tomorrow.")
    expect(loadTestState(stateFile).notes.y1.optimal).toBe("File it for tomorrow.")
    await call("POST", { note: { id: "y1", optimal: "  " } })
    expect(loadTestState(stateFile).notes.y1).toBeUndefined()
  })

  it("drops one saved rerun", async () => {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true })
    fs.writeFileSync(stateFile, JSON.stringify({ reruns: { y1: [{ id: "a" }, { id: "b" }] }, notes: {} }))
    await call("POST", { drop: { id: "y1", rerunId: "a" } })
    expect(loadTestState(stateFile).reruns.y1.map((r: { id: string }) => r.id)).toEqual(["b"])
    await call("POST", { drop: { id: "y1", rerunId: "b" } })
    expect(loadTestState(stateFile).reruns.y1).toBeUndefined()
  })

  it("refuses a rerun of a line it does not have, and an unknown body", async () => {
    expect((await call("POST", { rerun: { id: "nope" } })).status).toBe(404)
    expect((await call("POST", { what: 1 })).status).toBe(400)
  })

  it("writes nothing but its own file", async () => {
    const before = fs.readFileSync(chatsFile, "utf8")
    await call("POST", { note: { id: "y1", optimal: "x" } })
    expect(fs.readFileSync(chatsFile, "utf8")).toBe(before)
    expect(fs.readdirSync(dir).sort()).toEqual(["bim-chats.json", "private"])
  })

  it("keeps a typed line, reruns can find it, and removes it with its reruns, note and tags", async () => {
    const added = await call("POST", { add: { text: "  log two eggs  ", lastBim: "Morning." } })
    expect(added.b.pair).toMatchObject({ text: "log two eggs", source: "typed", lastBim: "Morning.", replies: [] })
    const id = added.b.pair.id
    const got = await call("GET")
    expect(got.b.pairs.map((p: { text: string }) => p.text)).toEqual(["call Ada Lovelace", "log two eggs"])
    await call("POST", { tag: { ids: [id], add: ["food"] } })
    await call("POST", { note: { id, optimal: "Log it." } })
    expect((await call("POST", { remove: { id } })).b.ok).toBe(true)
    const s = loadTestState(stateFile)
    expect(s.typed[id]).toBeUndefined()
    expect(s.tags[id]).toBeUndefined()
    expect(s.notes[id]).toBeUndefined()
    expect((await call("POST", { remove: { id: "y1" } })).status).toBe(404)
    expect((await call("POST", { add: { text: "   " } })).status).toBe(400)
  })

  it("tags many lines at once, case-blind, and drops a line's tags when the last goes", async () => {
    const out = await call("POST", { tag: { ids: ["y1", "y2"], add: ["Simple", " food ", "simple"] } })
    expect(out.b.tags).toEqual({ y1: ["Simple", "food"], y2: ["Simple", "food"] })
    await call("POST", { tag: { ids: ["y1"], remove: ["SIMPLE", "food"] } })
    const got = await call("GET")
    expect(got.b.tags).toEqual({ y2: ["Simple", "food"] })
    expect(editTags(["a"], ["b", ""], ["a"])).toEqual(["b"])
  })

  it("deletes from the page: a chat line is only hidden, a typed line goes for good, and restore brings hidden lines back", async () => {
    const added = await call("POST", { add: { text: "  log two eggs  " } })
    const typedId = added.b.pair.id
    await call("POST", { tag: { ids: [typedId], add: ["food"] } })
    const out = await call("POST", { delete: { ids: ["y1", typedId] } })
    expect(out.b.hidden).toEqual(["y1"])
    expect(out.b.removed).toEqual([typedId])
    const s = loadTestState(stateFile)
    expect(s.hidden).toEqual(["y1"])
    expect(s.typed[typedId]).toBeUndefined()
    expect(s.tags[typedId]).toBeUndefined()
    expect((await call("GET")).b.hidden).toEqual(["y1"])
    await call("POST", { restore: { ids: ["y1"] } })
    expect(loadTestState(stateFile).hidden).toEqual([])
    expect((await call("GET")).b.hidden).toEqual([])
  })

  it("names the BIM build by the code under lib/, the same until the code changes", () => {
    const lib = path.join(dir, "lib")
    fs.mkdirSync(lib)
    fs.writeFileSync(path.join(lib, "a.ts"), "export const a = 1\n")
    fs.writeFileSync(path.join(lib, "a.test.ts"), "test\n")
    const one = bimBuild(dir)
    expect(bimBuild(dir).build.id).toBe(one.build.id)
    fs.writeFileSync(path.join(lib, "a.test.ts"), "test changed\n")
    expect(bimBuild(dir).build.id).toBe(one.build.id)
    fs.writeFileSync(path.join(lib, "a.ts"), "export const a = 2\n")
    const two = bimBuild(dir)
    expect(two.build.id).not.toBe(one.build.id)
    expect(two.sig).not.toBe(one.sig)
  })
})
