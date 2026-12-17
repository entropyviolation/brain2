import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { handleBimbyThreadsApi } from "@/scripts/bimby-threads-api.mjs"
import { flagSideBundle, flagSideThreads, sideChats, wholeChats } from "./side-threads.mjs"

const you = (text: string, at: string, id = text) => ({ id, who: "you", text, at })
const bimby = (text: string, at: string, extra: Record<string, unknown> = {}) => ({ id: `b-${at}`, who: "bimby", text, at, ...extra })

describe("flagSideThreads", () => {
  const store = (lines: Record<string, unknown>[]) => ({ threads: { studio: { lines } } })

  it("leaves a good answer unflagged, and still keeps it in the chat", () => {
    const lines = [you("what phase am I on", "2026-12-16T12:00:00Z"), bimby("Phase two.", "2026-12-16T12:00:20Z", { ms: 30000 })]
    expect(flagSideThreads(store(lines), "operation")).toEqual([])
    expect(sideChats(store(lines), "operation")).toMatchObject([{ text: "what phase am I on", reply: "Phase two.", reasons: [] }])
  })

  it("flags a correction, an undo on the reply, and a don't-know", () => {
    const lines = [
      you("all drafts done", "2026-12-16T12:00:00Z", "a"),
      bimby("Nothing matched.", "2026-12-16T12:00:05Z", { undone: true }),
      you("nope the drafts", "2026-12-16T12:01:00Z", "b"),
      bimby("I don't know which to-dos.", "2026-12-16T12:01:05Z"),
    ]
    const flagged = flagSideThreads(store(lines), "operation", { now: Date.parse("2026-12-16T13:00:00Z") })
    const byText = Object.fromEntries(flagged.map((f) => [f.text, f.reasons]))
    expect(byText["all drafts done"]).toEqual(expect.arrayContaining(["undone", "corrected"]))
    expect(byText["nope the drafts"]).toEqual(["dont-know"])
    expect(flagged[0]).toMatchObject({ bimby: "operation", subject: "studio" })
    const chat = sideChats(store(lines), "operation", { now: Date.parse("2026-12-16T13:00:00Z") })
    expect(chat.map((t) => t.text)).toEqual(["all drafts done", "nope the drafts"])
    expect(wholeChats(chat, "dont-know").map((t) => t.text)).toEqual(["all drafts done", "nope the drafts"])
  })

  it("drops a secret line and an unknown BIMBY", () => {
    const lines = [you("buy oat milk \\secret", "2026-12-16T12:00:00Z"), bimby("Logged.", "2026-12-16T12:00:05Z")]
    expect(flagSideThreads(store(lines), "operation")).toEqual([])
    expect(flagSideThreads(store([you("hi", "2026-12-16T12:00:00Z")]), "nope")).toEqual([])
  })

  it("reads Item Expert and the nested side file, and ignores a second Item Expert copy", () => {
    const itemExpert = { threads: { ada: { lines: [you("where does she live", "2026-12-16T12:00:00Z", "q"), { id: "e", who: "expert", text: "I don't know.", at: "2026-12-16T12:00:04Z" }] } } }
    const side = {
      threads: {
        "item-expert": { ada: { lines: [you("again", "2026-12-16T12:02:00Z")] } },
        operation: { studio: { lines: [you("all drafts done", "2026-12-16T12:03:00Z"), bimby("Done.", "2026-12-16T12:03:02Z", { undone: true })] } },
        "topic-ask": { "topic:meaning|form": { lines: [you("what is open", "2026-12-16T12:04:00Z"), bimby("Three gaps.", "2026-12-16T12:04:02Z")] } },
      },
    }
    const flagged = flagSideBundle({ itemExpert, side }, { now: Date.parse("2026-12-16T13:00:00Z") })
    expect(flagged.map((f) => `${f.bimby}:${f.subject}:${f.text}`)).toEqual(["operation:studio:all drafts done", "item-expert:ada:where does she live"])
  })
})

describe("/api/bimby-threads", () => {
  it("merges a chat by id and clears it", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bimby-threads-"))
    const file = path.join(dir, "threads.json")
    const call = async (body: unknown) => {
      const raw = Buffer.from(JSON.stringify(body))
      const chunks: Buffer[] = []
      let status = 0
      const req = { method: "POST", url: "/api/bimby-threads", headers: {}, socket: { remoteAddress: "127.0.0.1" }, destroy() {}, on(ev: string, cb: (a?: Buffer) => void) { if (ev === "data") cb(raw); if (ev === "end") cb() } }
      const res = { writeHead: (c: number) => { status = c }, end: (d?: string) => d && chunks.push(Buffer.from(d)) }
      await handleBimbyThreadsApi(req, res, "/api/bimby-threads", { file, token: "" })
      return { status, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }
    }
    expect((await call({ bimby: "item-expert", subject: "ada", lines: [] })).status).toBe(400)
    await call({ bimby: "operation", subject: "studio", lines: [{ id: "a", who: "you", text: "all drafts done", at: "2026-12-16T12:00:00Z" }] })
    await call({ bimby: "operation", subject: "studio", lines: [{ id: "a", who: "you", text: "all drafts done", at: "2026-12-16T12:00:00Z" }, { id: "b", who: "bimby", text: "Done.", at: "2026-12-16T12:00:02Z", undone: true }] })
    const saved = JSON.parse(fs.readFileSync(file, "utf8"))
    expect(saved.threads.operation.studio.lines.map((l: { id: string }) => l.id)).toEqual(["a", "b"])
    await call({ bimby: "topic-ask", subject: "topic:meaning|form", lines: [{ who: "you", text: "what is open", at: "2026-12-16T12:04:00Z" }] })
    expect(JSON.parse(fs.readFileSync(file, "utf8")).threads["topic-ask"]["topic:meaning|form"].lines).toHaveLength(1)
    await call({ bimby: "operation", subject: "studio", lines: [] })
    expect(JSON.parse(fs.readFileSync(file, "utf8")).threads.operation).toBeUndefined()
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
