import { afterEach, beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { createOperation } from "@/components/Operations/operation-actions"
import { resetOpsForTests } from "@/lib/ops-bimby/run"
import { resetOpsAskForTests } from "@/lib/ops-bimby/ask-run"
import { readWhenAsk } from "@/lib/ops-bimby/last"
import { normalizeFolder, readFolderTell, readWorkFolders } from "./folders"
import { folderSittings, type FolderEvent } from "./sittings"
import { setFolderEventsForTests } from "./client"
import { eventRow, loadWatch, mergeRows, resolveFolder, scanFolder, handleFolderWatchApi, stopFolderWatchForTests } from "../../scripts/folder-watch-api.mjs"

// Demo fiction: Ada Lovelace's holiday cards, kept in a folder whose name has a space and a colon.
const FOLDER = "~/Design/Holiday Cards: 2026"
const now = new Date(2026, 11, 20, 16, 0)
const at = (h: number, m: number, day = 20) => new Date(2026, 11, day, h, m).getTime()
const ev = (h: number, m: number, k: "new" | "mod", p: string, day = 20): FolderEvent => ({ at: at(h, m, day), k, f: FOLDER, p })

describe("reading the folder tell", () => {
  it("reads a quoted path with spaces and a colon, for this operation", () => {
    expect(readFolderTell(`you can assume I am working on this operation when files are opened, edited, or added in '${FOLDER}'`)).toEqual({ folders: [FOLDER], name: null })
    expect(readFolderTell(`assume I'm working on this operation whenever files change in "/Volumes/Studio/Ada: cards"`)).toEqual({ folders: ["/Volumes/Studio/Ada: cards"], name: null })
  })
  it("reads a named operation, a bare path, and two folders", () => {
    expect(readFolderTell(`Holiday Cards: assume I'm working on it when files are added in ${FOLDER}`)).toEqual({ folders: [FOLDER], name: "Holiday Cards" })
    expect(readFolderTell(`you can assume I'm working on the holiday cards operation when files are edited in "~/Design/Cards" or "~/Desktop/Cards scans/"`)).toEqual({
      folders: ["~/Design/Cards", "~/Desktop/Cards scans"],
      name: "holiday cards",
    })
  })
  it("reads a Finder path with colons as separators", () => {
    expect(normalizeFolder("Macintosh HD:Users:ada:Design:Cards")).toBe("/Users/ada/Design/Cards")
    expect(normalizeFolder("not a path")).toBeNull()
  })
  it("leaves other lines alone", () => {
    expect(readFolderTell("I was working on the holiday cards all afternoon")).toBeNull()
    expect(readFolderTell("assume I'm busy tomorrow")).toBeNull()
  })
  it("reads the day question", () => {
    expect(readWhenAsk("when did I work on holiday cards today?")).toEqual({ name: "holiday cards", day: "today" })
    expect(readWhenAsk("when did i work on the holiday cards operation yesterday")).toEqual({ name: "holiday cards", day: "yesterday" })
    expect(readWhenAsk("when did I last work on holiday cards?")).toBeNull()
  })
})

describe("sittings", () => {
  it("joins close saves into one sitting and splits on the gap", () => {
    const s = folderSittings([ev(10, 5, "mod", "front.psd"), ev(10, 18, "new", "back.psd"), ev(10, 31, "mod", "front.psd"), ev(14, 10, "mod", "list.txt")])
    expect(s).toHaveLength(2)
    expect(s[0]).toMatchObject({ date: "2026-12-20", startMin: 605, endMin: 631, files: 2, added: 1, edited: 1 })
    // A lone save still counts as a short sitting.
    expect(s[1]).toMatchObject({ startMin: 850, endMin: 855, files: 1 })
  })
  it("never crosses midnight", () => {
    const s = folderSittings([ev(23, 55, "mod", "a.psd", 19), ev(0, 5, "mod", "a.psd", 20)])
    expect(s.map((x) => x.date)).toEqual(["2026-12-19", "2026-12-20"])
  })
})

describe("the Mac watcher", () => {
  let dir: string
  let file: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain2-folder-watch-"))
    fs.mkdirSync(path.join(dir, "Cards: 2026", ".git"), { recursive: true })
    fs.writeFileSync(path.join(dir, "Cards: 2026", "front.psd"), "x")
    fs.writeFileSync(path.join(dir, "Cards: 2026", ".git", "HEAD"), "x")
    file = path.join(dir, "watch.json")
  })
  afterEach(() => {
    stopFolderWatchForTests()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("resolves ~ and a colon name, scans files and skips machine folders", () => {
    const abs = resolveFolder("~/Cards: 2026", dir)
    expect(abs).toBe(path.join(dir, "Cards: 2026"))
    expect(resolveFolder("~/Nope", dir)).toBeNull()
    const rows = scanFolder("~/Cards: 2026", abs!, Date.now() - 60_000)
    expect(rows.map((r: { p: string }) => r.p)).toEqual(["front.psd"])
    expect(eventRow("~/Cards: 2026", abs!, ".git/HEAD")).toBeNull()
    expect(eventRow("~/Cards: 2026", abs!, "front.psd")).toMatchObject({ k: "new", p: "front.psd" })
  })

  it("keeps one row per file, kind and minute", () => {
    const state = { folders: [], rows: [] as FolderEvent[] }
    const r = { at: Date.now(), k: "mod" as const, f: FOLDER, p: "a.psd" }
    expect(mergeRows(state, [r, { ...r, at: r.at + 1 }])).toBe(1)
  })

  it("POST sets the folders, GET returns recorded rows", async () => {
    const call = async (method: string, url: string, body?: unknown) => {
      const req = Object.assign(new (await import("node:stream")).Readable({ read() {} }), { method, url, headers: {} })
      if (body !== undefined) req.push(JSON.stringify(body))
      req.push(null)
      let status = 0
      let out = ""
      const res = { writeHead: (s: number) => (status = s), end: (b: string) => (out = b) }
      await handleFolderWatchApi(req, res, "/api/folder-watch", { file, home: dir, noWatch: true })
      return { status, body: JSON.parse(out) }
    }
    const posted = await call("POST", "/api/folder-watch", { folders: ["~/Cards: 2026", "~/Missing"] })
    expect(posted.body.folders).toEqual([
      { folder: "~/Cards: 2026", exists: true },
      { folder: "~/Missing", exists: false },
    ])
    expect(loadWatch(file).folders).toEqual(["~/Cards: 2026", "~/Missing"])
    const got = await call("GET", "/api/folder-watch?days=2")
    expect(got.body.rows.map((r: FolderEvent) => r.p)).toContain("front.psd")
  })
})

describe("BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    resetOpsForTests()
    resetOpsAskForTests()
    resetPhoneUndoForTests()
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({ tasks: [] })
    setFolderEventsForTests([], (async () => new Response(JSON.stringify({ ok: true, folders: [{ folder: FOLDER, exists: true }], rows: [] }))) as typeof fetch)
  })

  it("keeps the folder on the operation named just before, once, and undo takes it back", async () => {
    const op = createOperation("Holiday Cards")
    await sendToBim("when did I last work on holiday cards?", now, { llm: false })
    const r = await sendToBim(`you can assume I am working on this operation when files are opened, edited, or added in '${FOLDER}'`, now, { llm: false })
    expect(r.route).toBe("OPS · folder · code")
    expect(r.text).toContain(FOLDER)
    const fresh = () => useTaskStore.getState().tasks.find((t) => t.id === op.id)!
    expect(readWorkFolders(fresh())).toEqual([FOLDER])
    const again = await sendToBim(`Holiday Cards: assume I'm working on it when files are added in '${FOLDER}'`, now, { llm: false })
    expect(again.route).toBe("OPS · folder · already · code")
    expect(readWorkFolders(fresh())).toEqual([FOLDER])
    await sendToBim("undo", now, { llm: false })
    expect(readWorkFolders(fresh())).toEqual([])
  })

  it("answers when I worked on it today from the folder, labeled inferred", async () => {
    const op = createOperation("Holiday Cards")
    useTaskStore.getState().updateTask({ ...useTaskStore.getState().tasks.find((t) => t.id === op.id)!, attributes: { ...op.attributes, workFolders: [FOLDER] } })
    const rows = [ev(10, 5, "mod", "front.psd"), ev(10, 18, "new", "back.psd"), ev(14, 10, "mod", "list.txt")]
    setFolderEventsForTests(rows, (async () => new Response(JSON.stringify({ ok: true, rows }))) as typeof fetch)
    const r = await sendToBim("when did I work on holiday cards today?", now, { llm: false })
    expect(r.route).toBe("OPS · day · folder · code")
    expect(r.text).toContain("inferred")
    expect(r.text).toContain("10:05 AM–10:18 AM")
    expect(r.text).toContain("2:10 PM–2:15 PM")
    const last = await sendToBim("when did I last work on holiday cards?", now, { llm: false })
    expect(last.route).toBe("OPS · last · folder · code")
    expect(last.text).toContain("today")
  })
})
