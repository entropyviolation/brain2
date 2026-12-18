/**
 * lib/ingest/bim-loop-1214.test.ts — Kinds of line the nightly loop of 2026-12-14 found missed in code
 *
 * Paraphrased, with famous names. Each case names a class of line, not one sentence: a quoted `add "…"`, "ask
 * someone for a thing", a bare "check my texts", a bug line that names the app, "summarize X from the graph",
 * a status remark ("everything else is done") that is never a to-do, and a sitting on Brain2 that is a note.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { OPERATION_TYPE_ID } from "@/lib/operation-types"
import { createListItem } from "@/lib/item-utils"
import { readItemAsk } from "@/lib/item-show-bimby/read"
import { readFiling } from "@/lib/filing-bimby/read"
import { parseKeepTodo } from "./bim-keep"
import { parseCheckTexts } from "./bim-owed"
import { isBrain2ProgressNote, isSelfNamedBrain2Idea } from "./brain2-chat-idea"
import { sendToBim, useBimChatStore } from "./bim-chat"

const NOW = new Date(2026, 11, 14, 18, 20)

beforeEach(() => {
  resetAllStores()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

const titles = () => useTaskStore.getState().tasks.map((t) => t.title ?? "")

describe("plain to-dos", () => {
  it("reads a quoted add and an ask for someone", () => {
    expect(parseKeepTodo('add "help Ada with the pr boxes"')).toEqual({ what: "help Ada with the pr boxes", dayOffset: 0 })
    expect(parseKeepTodo("ask Carl for a mac mini")).toEqual({ what: "Ask Carl for a mac mini", dayOffset: 0 })
    expect(parseKeepTodo("I need to ask Marilyn about the lease")).toEqual({ what: "Ask Marilyn about the lease", dayOffset: 0 })
  })
  it("leaves asks of BIM, questions and timed asks alone", () => {
    expect(parseKeepTodo("ask me about it later")).toBeNull()
    expect(parseKeepTodo("ask if it's raining")).toBeNull()
    expect(parseKeepTodo("ask Carl for a mac mini on friday")).toBeNull()
    expect(parseKeepTodo('add "miso" to grocery')).toBeNull()
  })
  it("puts them on today's To Do, not a log", async () => {
    const a = await sendToBim("ask Carl for a mac mini", NOW, { llm: false })
    expect(a.route).toBe("KEEP · to do · code")
    const b = await sendToBim('add "help Ada with the pr boxes"', NOW, { llm: false })
    expect(b.text).toBe("On today's To Do: help Ada with the pr boxes.")
    expect(titles().some((t) => /mac mini/i.test(t))).toBe(true)
  })
})

describe("a bare check of the texts", () => {
  it("reads the shapes and leaves a named person to the texts question", () => {
    for (const l of ["check my texts", "any new texts?", "did anyone text me", "can you read my messages for me"]) expect(parseCheckTexts(l)).toBe(true)
    expect(parseCheckTexts("check my texts from Ada")).toBe(false)
    expect(parseCheckTexts("i texted Carl")).toBe(false)
  })
  it("is answered by the texts lane, never logged", async () => {
    const line = await sendToBim("check my texts", NOW, { llm: false })
    expect(line.route ?? "").toMatch(/^TEXTS · check · code/)
    expect(line.text).not.toMatch(/^Logged/)
  })
})

describe("a bug or idea line that names the app", () => {
  it("is an idea in any chat", () => {
    expect(isSelfNamedBrain2Idea("MUST FIX ON IOS: WHEN VOICE DICTATING IT RANDOMLY STARTS OVER AND ERASES EVERYTHING, SO SAD")).toBe(true)
    expect(isSelfNamedBrain2Idea("these are about brain2 and the ios interface for bim chat, you should be better at chatting and logging")).toBe(true)
  })
  it("is not a line that only files into the app, a question, or a log", () => {
    expect(isSelfNamedBrain2Idea("i wanna make bread and put everything into brain2")).toBe(false)
    expect(isSelfNamedBrain2Idea("how do I fix the bim chat keyboard?")).toBe(false)
    expect(isSelfNamedBrain2Idea("log: brain2 crash fixed")).toBe(false)
  })
  it("files it on the Brain2 list, not the day's must", async () => {
    const line = await sendToBim("MUST FIX ON IOS: voice dictation starts over and erases everything", NOW, { llm: false })
    expect(line.route).toBe("BRAIN2 IDEA · code")
    const lists = useTaskStore.getState().lists
    const filed = useTaskStore.getState().tasks.find((t) => /dictation/i.test(t.title ?? ""))
    expect(filed?.lists?.map((id) => lists.find((l) => l.id === id)?.name.toLowerCase())).toContain("brain2")
  })
})

describe("a sitting on Brain2 is a note, not an Inbox item", () => {
  const SITTING =
    "music on while I work on brain2 (at the desk). glad how it is going, still far from my vision. the eventual idea is one program for the whole computer, modules being apps. hypersoftware"
  it("reads the vision as a note and leaves bugs to the list", () => {
    expect(isBrain2ProgressNote(SITTING)).toBe(true)
    expect(isBrain2ProgressNote("working on brain2 and the bim chat keyboard is broken")).toBe(false)
    expect(isBrain2ProgressNote("working on the garden today")).toBe(false)
  })
  it("notes it on the Brain2 operation and item, and files nothing new", async () => {
    const store = useTaskStore.getState()
    store.addTask({ ...createListItem("Brain2"), title: "Brain2", type: OPERATION_TYPE_ID } as never)
    store.addTask({ ...createListItem("Brain2"), title: "Brain2" } as never)
    store.addTask({ ...createListItem("Modules being apps"), title: "Modules being apps" } as never)
    const before = useTaskStore.getState().tasks.length
    const line = await sendToBim(SITTING, NOW, { llm: false })
    expect(line.route).toBe("BRAIN2 NOTE · code")
    expect(line.text).toBe("Noted on Brain2. Also on Modules being apps.")
    const tasks = useTaskStore.getState().tasks
    expect(tasks.length).toBe(before)
    const noted = tasks.filter((t) => (t.noteLog ?? []).length)
    expect(noted.map((t) => t.title).sort()).toEqual(["Brain2", "Brain2", "Modules being apps"])
    expect(noted.find((t) => t.title === "Modules being apps")?.noteLog?.[0]?.text).toMatch(/^Brain2: /)
  })
})

describe("summarize a node from the graph", () => {
  it("is not a request to open the card", () => {
    expect(readItemAsk("Summarize Ada Lovelace from the graph.")).toBeNull()
  })
  it("distills the record, and the next statement proposes an edit", async () => {
    useTaskStore.getState().addTask({ ...createListItem("Ada Lovelace"), title: "Ada Lovelace", type: "person", personProfile: { relation: "friend" } } as never)
    const line = await sendToBim("Summarize Ada Lovelace from the graph.", NOW, { llm: false })
    expect(line.route).toBe("RECORD · summary · code")
    expect(line.openItemId).toBeUndefined()
    expect(line.text).toMatch(/Ada Lovelace/)
    expect(line.summaryFor).toBeTruthy()
    const edit = await sendToBim("She lives at 245 Wallaby Way.", NOW, { llm: false, summaryFor: line.summaryFor })
    expect(edit.route).toMatch(/^RECORD · edit/)
    expect(edit.reportId).toBeTruthy()
    expect(edit.summaryFor).toBe(line.summaryFor)
  })
})

describe("a status remark is not a to-do", () => {
  it("drops “everything else is done” from the to-dos", () => {
    const r = readFiling("for the spring poster i still need to proof the border and add the class dates, everything else is done", { now: NOW, people: [], items: [], habits: [], thread: [], model: "off" })
    const todos = r.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!.title)
    expect(todos.some((t) => /everything else/i.test(t))).toBe(false)
  })
})
