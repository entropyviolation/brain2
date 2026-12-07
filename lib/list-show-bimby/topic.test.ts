/**
 * "What (else) do I have (left) to do for X?" (`topic.ts`). Made-up vault in the shape of a real one (2026-12-06):
 * a band's stuff list, an operation for its CDs, and CD design items that are steps of a to-do.
 */
import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { tryListShow } from "./run"
import { findTopic, readTopicAsk } from "./topic"

const lists = [
  { id: "stuff", name: "lighthouse stuff" },
  { id: "work", name: "lighthouse work" },
  { id: "op-list-cds", name: "Lighthouse CDs" },
  { id: "op-list-tv", name: "Lighthouse TV Show" },
  { id: "tv", name: "lighthouse tv show" },
  { id: "design", name: "Design" },
]
const t = (id: string, title: string, more: Partial<Task> = {}): Task => ({ id, title, description: title, type: "task", lists: [], completed: false, createdAt: new Date(), ...more }) as Task
const op = (id: string, title: string, listId: string) => t(id, title, { type: "operation", attributes: { taskListId: listId } } as never)
const tasks: Task[] = [
  t("a", "order new merch", { lists: ["stuff"] }),
  t("b", "edit bot", { lists: ["stuff"], completed: true }),
  t("w", "book the room", { lists: ["work"] }),
  op("op-cds", "Lighthouse CDs", "op-list-cds"),
  op("op-tv", "Lighthouse TV Show", "op-list-tv"),
  t("c1", "Insert — mockup", { lists: ["op-list-cds"] }),
  t("c2", "Disc — clean", { lists: ["op-list-cds"] }),
  t("tv1", "write episode 2", { lists: ["op-list-tv"] }),
  t("tv2", "cast the host", { lists: ["op-list-tv"] }),
  t("tv3", "pick a title", { lists: ["tv"] }),
  t("finish", "Finish CDs"),
  t("d1", "Ada CD Design", { stepOf: { taskId: "finish", stepId: "s1" }, parentTaskId: "finish" }),
  t("d2", "Carl CD Design", { stepOf: { taskId: "finish", stepId: "s2" }, parentTaskId: "finish" }),
  t("d3", "Old CD Design", { completed: true }),
  t("d1a", "scan the lighter for the insert", { parentTaskId: "d1" }),
  t("logo", "Poster design"),
]
const deps = { lists: () => lists, tasks: () => tasks }
const now = new Date(2026, 11, 6, 18, 22)

describe("readTopicAsk", () => {
  it("reads the thing after for / on / with, typos and all", () => {
    expect(readTopicAsk("what do i have to do for lighthouse")).toBe("lighthouse")
    expect(readTopicAsk("what else to i have left to do for the CD design?")).toBe("CD design")
    expect(readTopicAsk("whats left for the cds")).toBe("cds")
    expect(readTopicAsk("what all needs to be done for brain2")).toBe("brain2")
    expect(readTopicAsk("what still needs doing on the garden")).toBe("garden")
    expect(readTopicAsk("what do i still need to do on the poster?")).toBe("poster")
  })
  it("leaves periods, rooms and other questions", () => {
    expect(readTopicAsk("what do i have to do for today")).toBeNull()
    expect(readTopicAsk("what's left in the kitchen")).toBeNull()
    expect(readTopicAsk("what did Carl say about the poster")).toBeNull()
    expect(readTopicAsk("what time is it for Ada")).toBeNull()
  })
})

describe("findTopic", () => {
  it("a list by name first, with the others named for it", () => {
    const hit = findTopic("lighthouse", lists, tasks)!
    expect(hit).toMatchObject({ kind: "list", title: "lighthouse stuff", listIds: ["stuff"] })
    expect(hit.also.map((a) => a.name)).toEqual(expect.arrayContaining(["Lighthouse CDs", "Lighthouse TV Show", "lighthouse work"]))
  })
  it("two-letter words count: CD design is the CD design items and their open children, not the Design list", () => {
    const hit = findTopic("CD design", lists, tasks)!
    expect(hit.kind).toBe("items")
    expect(hit.itemIds).toEqual(["d1", "d2", "d1a"])
    expect(hit.also.map((a) => a.name)).toContain("Lighthouse CDs")
  })
  it("an operation by its words: its To do list", () => {
    expect(findTopic("cds", lists, tasks)).toMatchObject({ kind: "operation", title: "Lighthouse CDs", listIds: ["op-list-cds"] })
  })
  it("a list and an operation with the same name: the one with more open", () => {
    expect(findTopic("lighthouse tv show", lists, tasks)).toMatchObject({ kind: "operation", title: "Lighthouse TV Show" })
  })
})

describe("through the list-show lane", () => {
  it("answers the CD design ask with a card in code", () => {
    const r = tryListShow("what else to i have left to do for the CD design?", now, deps)!
    expect(r.route).toBe("LIST · named · code")
    expect(r.text).toBe("CD design: 3 open items named for it.\nAlso named for it: Lighthouse CDs (operation, 2 open).")
    expect(r.show).toEqual({ title: "CD design", itemIds: ["d1", "d2", "d1a"] })
  })
  it("still answers a list by name as before, with the others after", () => {
    const r = tryListShow("what do i have to do for lighthouse", now, deps)!
    expect(r.route).toBe("LIST · list · code")
    expect(r.text.split("\n")[0]).toBe("lighthouse stuff: 1 open, 1 done.")
  })
})
