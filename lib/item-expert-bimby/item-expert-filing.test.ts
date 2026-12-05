import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { handleItemExpertApi } from "@/scripts/item-expert-api.mjs"
import type { Task } from "@/lib/types"
import { proposalPatch } from "./apply"
import { expertPrompt, scriptAnswer } from "./ask"
import { factSheet, itemFacts } from "./facts"
import { logSpanMs, sittingsFrom, withSittings } from "./folder-watch"
import { checkProposals, codeProposals, folderPaths, honestAnswer, isUpdate } from "./propose"
import { stallFacts } from "./stall"
import { mergeThread, normalizeThread } from "./thread-merge.mjs"

// Fiction only: a record sleeve job for Marilyn Monroe's band.
const NOW = new Date("2026-12-03T12:00:00")
const sleeves = {
  id: "cds",
  title: "Finish CDs",
  description: "Finish CDs",
  type: "item",
  stage: "todo",
  completed: false,
  createdAt: new Date("2026-10-01T10:00:00"),
  daysPushed: 4,
  lists: [],
  subtasks: [
    { id: "s1", description: "Submit cover designs", completed: true, completedAt: new Date("2026-10-20T10:00:00") },
    { id: "s2", description: "Swap green and wood", completed: false },
    { id: "s3", description: "Inserts", completed: false, subtasks: [{ id: "s3a", description: "Photo page", completed: false }] },
  ],
  timeLogs: [
    { id: "t1", date: "2026-10-20", startTime: "10:00", endTime: "11:00", durationMinutes: 60, sessionReview: { blocker: "waiting on the band's photos" } },
  ],
  estimatedDuration: 120,
  itemAttributeDefinitions: [
    { id: "label", name: "Label", type: "string" },
    { id: "copies", name: "Copies", type: "number" },
  ],
  attributes: { label: "Foxglove", copies: 300 },
} as unknown as Task

const src = { lists: [], types: [], tasks: [sleeves], history: [], now: NOW }

const NEWS =
  "Basically I already submitted these cd designs, and we agreed to swap the green and the wood. Now all I need to do is redesign the inserts, export, upload final checks, and figure out payment."

describe("holdup facts", () => {
  it("measures what is holding an item up", () => {
    const lines = stallFacts(sleeves, { tasks: [sleeves], now: NOW })
    const text = Object.fromEntries(lines.map((l) => [l.label, l.text]))
    expect(text["Open for"]).toMatch(/^open 63 days/)
    expect(text["Last worked"]).toMatch(/44 days ago/)
    expect(text["Steps left"]).toContain("3 of 4 steps open")
    expect(text["Steps left"]).toContain("Photo page")
    expect(text["Pushed"]).toBe("pushed 4 times")
    expect(text["Sitting blockers"]).toBe("waiting on the band's photos")
    expect(text["Against estimate"]).toContain("50%")
  })

  it("keeps the holdup facts for a 'what is stopping me' question", () => {
    const facts = itemFacts(sleeves, src)
    expect(facts.some((f) => f.id === "X1")).toBe(true)
    const sheet = factSheet(facts, 1400, "what's stopping me from finishing this?")
    expect(sheet).toContain("Holdup · Pushed")
  })

  it("answers from the holdup facts when the model is off", () => {
    const facts = itemFacts(sleeves, src)
    const r = scriptAnswer("Finish CDs", facts, "what's taking this so long?")
    expect(r.answer).toContain("Pushed: pushed 4 times")
    const open = scriptAnswer("Finish CDs", facts, "what steps are marked as unfinished?")
    expect(open.answer).toContain("Open steps with nothing open inside")
  })
})

describe("proposals", () => {
  it("tells news from questions", () => {
    expect(isUpdate(NEWS)).toBe(true)
    expect(isUpdate("what steps are marked as unfinished?")).toBe(false)
    expect(isUpdate("What is taking this so long")).toBe(false)
    expect(isUpdate("done")).toBe(false)
  })

  it("finds folder paths, quoted with spaces or bare", () => {
    const said = "whenever files change in '/Users/ada/Desktop/Desktop - other’s MacBook Pro/band:fox/cds' I am on this"
    expect(folderPaths(said)).toEqual(["/Users/ada/Desktop/Desktop - other’s MacBook Pro/band:fox/cds"])
    expect(folderPaths("watch ~/Work/sleeves/ please")).toEqual(["~/Work/sleeves"])
    expect(folderPaths("no path here")).toEqual([])
  })

  it("offers a note with the person's own words, and a folder", () => {
    const ps = codeProposals(`${NEWS} The files are in "/Users/ada/cds".`)
    expect(ps.map((p) => p.kind)).toEqual(["note", "watch_folder"])
    expect(ps[0]!.text).toContain("redesign the inserts")
    expect(codeProposals("what is left?")).toEqual([])
    expect(codeProposals('count "/Users/ada/cds" as work', ["/Users/ada/cds"])).toEqual([])
  })

  it("places the model's proposals on real steps and attributes", () => {
    const facts = itemFacts(sleeves, src)
    const sid = (desc: string) => facts.find((f) => f.section === "Steps" && f.ref && f.text.includes(desc))!.id
    const aid = facts.find((f) => f.label === "Copies")!.id
    const ps = checkProposals(
      [
        { kind: "step_done", text: "", ref: sid("Swap green and wood") },
        { kind: "step_done", text: "", ref: sid("Submit cover designs") }, // already done: dropped
        { kind: "add_step", text: "Figure out payment", ref: "" },
        { kind: "add_step", text: "Export final files", ref: sid("Inserts") },
        { kind: "add_step", text: "Photo page", ref: "" }, // exists: dropped
        { kind: "attribute", text: "500", ref: aid },
        { kind: "attribute", text: "x", ref: "Z9" }, // unknown: dropped
        { kind: "note", text: "x", ref: "" }, // notes are code's: dropped
      ],
      facts,
    )
    expect(ps.map((p) => [p.kind, p.ref ?? "", p.text])).toEqual([
      ["step_done", "s2", "Swap green and wood"],
      ["add_step", "", "Figure out payment"],
      ["add_step", "s3", "Export final files"],
      ["attribute", "copies", "500"],
    ])
  })

  it("writes ticked proposals as one patch", () => {
    const patch = proposalPatch(
      sleeves,
      [
        { id: "a", kind: "note", text: "Sent the designs." },
        { id: "b", kind: "step_done", text: "Swap green and wood", ref: "s2" },
        { id: "c", kind: "add_step", text: "Export final files", ref: "s3" },
        { id: "d", kind: "attribute", text: "500", ref: "copies" },
        { id: "e", kind: "watch_folder", text: "/Users/ada/cds" },
      ],
      { now: NOW, penId: "pen-work" },
    )
    expect((patch.noteLog as { text: string; date: string }[]).at(-1)).toMatchObject({ text: "Sent the designs.", date: "2026-12-03" })
    const steps = patch.subtasks as Task["subtasks"]
    expect(steps!.find((s) => s.id === "s2")!.completed).toBe(true)
    expect(steps!.find((s) => s.id === "s3")!.subtasks!.map((s) => s.description)).toEqual(["Photo page", "Export final files"])
    expect((patch.attributes as Record<string, unknown>).copies).toBe(500)
    expect(patch.watchedFolders).toEqual([{ path: "/Users/ada/cds", since: NOW.toISOString(), penId: "pen-work" }])
  })

  it("tells the model to propose on news and not to parrot", () => {
    const { system, user } = expertPrompt("Finish CDs", itemFacts(sleeves, src), [], NEWS)
    expect(system).toContain("do not repeat it back")
    expect(user).toContain("Person (news):")
  })
})

describe("folder sittings", () => {
  const t = (hm: string) => new Date(`2026-12-03T${hm}:00`).getTime()

  it("groups saves less than 20 minutes apart, starting 10 minutes early", () => {
    const s = sittingsFrom([t("10:00"), t("10:15"), t("10:30"), t("13:00")])
    expect(s).toEqual([
      { startMs: t("09:50"), endMs: t("10:30"), count: 3 },
      { startMs: t("12:50"), endMs: t("13:00"), count: 1 },
    ])
  })

  it("extends the last folder log when work runs on across scans", () => {
    const first = withSittings({ id: "cds", timeLogs: [] }, "/Users/ada/cds", sittingsFrom([t("10:00"), t("10:15")]), t("10:16"))
    expect(first.logs).toHaveLength(1)
    expect(first.logs[0]).toMatchObject({ date: "2026-12-03", startTime: "09:50", endTime: "10:15", durationMinutes: 25, activityLabel: "Files: cds" })
    const second = withSittings({ id: "cds", timeLogs: first.logs }, "/Users/ada/cds", sittingsFrom([t("10:25")]), t("10:26"))
    expect(second.logs).toHaveLength(1)
    expect(second.logs[0]).toMatchObject({ id: first.logs[0]!.id, startTime: "09:50", endTime: "10:25", durationMinutes: 35 })
    expect(second.logs[0]!.notes).toMatch(/^3 file saves/)
    const third = withSittings({ id: "cds", timeLogs: second.logs }, "/Users/ada/cds", sittingsFrom([t("15:00")]), t("15:01"))
    expect(third.logs).toHaveLength(2)
    expect(logSpanMs(third.logs[1]!)!.startMs).toBe(t("14:50"))
  })
})

describe("thread merge", () => {
  const line = (id: string, at: string, extra = {}) => ({ id, who: "you" as const, text: id, at, ...extra })

  it("joins two devices' lines by id, later edit wins, clear wins", () => {
    const mac = { lines: [line("a", "2026-12-03T10:00:00Z"), line("b", "2026-12-03T10:01:00Z")], clearedAt: "" }
    const phone = { lines: [line("b", "2026-12-03T10:01:00Z", { editedAt: "2026-12-03T10:05:00Z", text: "applied" }), line("c", "2026-12-03T10:02:00Z")], clearedAt: "" }
    const m = mergeThread(mac, phone)
    expect(m.lines.map((l: { id: string; text: string }) => `${l.id}:${l.text}`)).toEqual(["a:a", "b:applied", "c:c"])
    const cleared = mergeThread(m, { lines: [], clearedAt: "2026-12-03T10:01:30Z" })
    expect(cleared.lines.map((l: { id: string }) => l.id)).toEqual(["c"])
  })

  it("reads old bare arrays and gives their lines a stable id", () => {
    const t = normalizeThread([{ who: "you", text: "hi", at: "2026-12-01T00:00:00Z" }])
    expect(t.lines[0].id).toBe("y-2026-12-01T00:00:00Z")
  })

  it("keeps one thread on the hub for the Mac and the phone", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "item-expert-"))
    const file = path.join(dir, "threads.json")
    const call = async (method: string, url: string, body?: unknown) => {
      const raw = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
      const chunks: Buffer[] = []
      let status = 0
      const req = { method, url, headers: {}, socket: { remoteAddress: "127.0.0.1" }, destroy() {}, on(ev: string, cb: (a?: Buffer) => void) { if (ev === "data" && raw) cb(raw); if (ev === "end") cb() } }
      const res = { writeHead: (c: number) => (status = c), end: (d?: string) => d && chunks.push(Buffer.from(d)) }
      await handleItemExpertApi(req, res, url.split("?")[0], { file, token: "" })
      return { status, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }
    }
    await call("POST", "/api/item-expert", { item: "cds", lines: [line("a", "2026-12-03T10:00:00Z")], clearedAt: "" })
    const phone = await call("POST", "/api/item-expert", { item: "cds", lines: [line("b", "2026-12-03T10:01:00Z")], clearedAt: "" })
    expect(phone.body.thread.lines.map((l: { id: string }) => l.id)).toEqual(["a", "b"])
    const got = await call("GET", "/api/item-expert?item=cds")
    expect(got.status).toBe(200)
    expect(got.body.thread.lines).toHaveLength(2)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe("honest replies", () => {
  const note = { id: "n", kind: "note" as const, text: "make it a to-do due Dec 6 and add the tag advance", state: "open" as const }

  it("cuts a claimed write the card does not make", () => {
    const said = "make it a to-do due Dec 6 and add the tag advance"
    const r = honestAnswer(said, "The item is now a to-do with a deadline of Sunday, December 6, and has the tag 'advance'.", [note])
    expect(r.fixed).toBe(true)
    expect(r.text).toMatch(/^I have not changed the item\./)
    expect(r.text).not.toContain("is now a to-do")
  })

  it("names what the card can write when there is something", () => {
    const step = { id: "s", kind: "add_step" as const, text: "Send stage plot", state: "open" as const }
    const r = honestAnswer("add a step to send the stage plot", "I've added the step Send stage plot.", [step])
    expect(r.text).toContain("The card below can write: Add step: Send stage plot")
  })

  it("leaves questions and news alone", () => {
    expect(honestAnswer("what is left?", "The item is now waiting on the stage plot.", []).fixed).toBe(false)
    expect(honestAnswer("I sent the designs and now need the inserts", "Submit designs is now done; the inserts are left.", []).fixed).toBe(false)
  })
})
