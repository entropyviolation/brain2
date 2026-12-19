import { describe, expect, it } from "vitest"
import { habitsForTask, itemsAbove, standingObjectives, toggleLinkId, withStandingObjectives } from "@/lib/objective-links"
import type { Task } from "@/lib/types"

const t = (id: string, extra: Partial<Task> = {}) => ({ id, lists: [], links: [], attributes: {}, ...extra }) as Task

describe("itemsAbove", () => {
  it("walks parentTaskId, part-of links, has-part links, and operation task lists", () => {
    const op = t("op", { type: "operation", attributes: { taskListId: "op-list-op" } })
    const phase = t("phase", { links: [{ relation: "phase-of", targetId: "op" } as never] })
    const part = t("part", { lists: ["op-list-op"] })
    const sub = t("sub", { parentTaskId: "part" })
    const owner = t("owner", { links: [{ relation: "has-part", targetId: "loose" } as never] })
    const loose = t("loose")
    const all = [op, phase, part, sub, owner, loose]
    expect(itemsAbove(sub, all)).toEqual(["sub", "part", "op"])
    expect(itemsAbove(phase, all)).toEqual(["phase", "op"])
    expect(itemsAbove(loose, all)).toEqual(["loose", "owner"])
  })

  it("stops on a loop", () => {
    const a = t("a", { parentTaskId: "b" })
    const b = t("b", { parentTaskId: "a" })
    expect(itemsAbove(a, [a, b])).toEqual(["a", "b"])
  })
})

describe("habitsForTask", () => {
  it("reads the habit join and a habit's list link", () => {
    const row = t("row", { attributes: { sourceHabitId: "h1" }, lists: ["l1"] })
    const habits = [{ id: "h1" }, { id: "h2", listLink: { listName: "Deep Work", count: 1 } }]
    expect(habitsForTask(row, habits, [{ id: "l1", name: "deep work" }])).toEqual(["h1", "h2"])
    expect(habitsForTask(t("x"), habits, [])).toEqual([])
  })
})

describe("standingObjectives", () => {
  const op = t("op", { type: "operation", attributes: { taskListId: "op-list-op" } })
  const step = t("step", { lists: ["op-list-op"] })
  const objectives = [
    { id: "money", linkedItemIds: ["op"] },
    { id: "health", linkedHabitIds: ["h1"] },
    { id: "old", archived: true, linkedItemIds: ["op"] },
    { id: "plain" },
  ]

  it("adds objectives linked to anything above the task, with the reason", () => {
    expect(standingObjectives(step, { tasks: [op, step], objectives })).toEqual({
      objectiveIds: ["money"],
      sources: [{ kind: "item", id: "op", objectiveId: "money" }],
    })
  })

  it("adds a habit's objectives to its Done row", () => {
    const row = t("row", { attributes: { sourceHabitId: "h1" } })
    expect(standingObjectives(row, { tasks: [row], objectives, habits: [{ id: "h1" }] }).objectiveIds).toEqual(["health"])
  })

  it("adds nothing with no links", () => {
    expect(standingObjectives(step, { tasks: [op, step], objectives: [{ id: "plain" }] }).objectiveIds).toEqual([])
  })
})

describe("helpers", () => {
  it("merges own picks first without duplicates", () => {
    expect(withStandingObjectives(["a"], ["b", "a"])).toEqual(["a", "b"])
    expect(withStandingObjectives(undefined, ["b"])).toEqual(["b"])
  })
  it("toggles a link id", () => {
    expect(toggleLinkId(undefined, "x")).toEqual(["x"])
    expect(toggleLinkId(["x", "y"], "x")).toEqual(["y"])
  })
})
