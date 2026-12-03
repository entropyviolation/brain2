import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { seedHouseCleaning } from "@/lib/house-cleaning"
import { persistHouseCleaningItems, resolveHouseCleaning } from "@/lib/house-cleaning-items"
import { useModulesStore, type ModuleInstance } from "@/lib/modules-store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { KITCHEN, LIVING } from "./parse.test"
import { findRoomTodo, findTidy, openChores, resetRoomForTests, tryRoom } from "./run"

const NOW = new Date(2026, 10, 24, 12, 7)
const TIDY: ModuleInstance = { id: "mod-tidy", type: "workspace", title: "Tidy", kind: "workspace", templateId: "house-cleaning", config: { houseCleaning: seedHouseCleaning(1_700_000_000_000) } } as ModuleInstance
// The To Do the living room line made before this BIMBY: the whole list in its title.
const MISFILED = { id: "todo-old", description: "To clean living room: clear wooden table, clean wooden table surface, sweep many times", type: "task", completed: false, scheduledDate: new Date(2026, 10, 24), lists: [] } as unknown as Task

const house = () => resolveHouseCleaning(findTidy()!, useTaskStore.getState().tasks, useTaskStore.getState().lists)

beforeEach(() => {
  resetRoomForTests()
  useModulesStore.setState({ modules: [TIDY] })
  useTaskStore.setState({ tasks: [MISFILED], lists: [], folders: [] } as never)
  persistHouseCleaningItems(TIDY, TIDY.config.houseCleaning!)
})

describe("filing the real lines", () => {
  it("puts the kitchen chores in Tidy's kitchen, keeps take out trash, and adds the ideas", () => {
    const reply = tryRoom(KITCHEN, NOW)!
    expect(reply.route).toBe("ROOM · kitchen · tidy · code")
    const h = house()
    const titles = openChores(h, "kitchen").map((c) => c.title)
    expect(titles.filter((t) => t === "Take out trash")).toHaveLength(1)
    expect(titles).toContain("Put clean dishes away again")
    expect(h.tasks.find((t) => t.title === "Take out trash")!.importance).toBe("crucial")
    expect(h.stuckTasks.map((s) => s.title)).toContain("Put {n} things away")
    expect(reply.text).toContain("already there (Take out trash)")
    expect(reply.text).toMatch(/Not for today: Clean the trash area, Repair grout/)
    const todo = useTaskStore.getState().tasks.find((t) => t.title === "Clean the kitchen")!
    expect(todo.scheduledDate).toBeTruthy()
    const grout = useTaskStore.getState().tasks.find((t) => t.title === "Repair grout")!
    expect(grout.lists?.[0]).toContain("tidy-a-kitchen")
    expect(grout.tags).toContain("later")
    expect(grout.notes).toBe("Got the kit")
  })

  it("renames the one-line living room To Do instead of adding a second", () => {
    const reply = tryRoom(LIVING, NOW)!
    expect(reply.text).toContain("Your earlier one-line To Do is now “Clean the living room”")
    const open = useTaskStore.getState().tasks.filter((t) => t.type === "task" && !t.completed)
    expect(open.map((t) => t.id)).toEqual(["todo-old"])
    expect(findRoomTodo({ id: "living", name: "Living Room" })?.id).toBe("todo-old")
  })

  it("saying the list again adds no twins", () => {
    tryRoom(KITCHEN, NOW)
    const n = house().tasks.length
    tryRoom(KITCHEN, NOW)
    expect(house().tasks.length).toBe(n)
  })

  it("undo takes the whole list back", () => {
    const n = house().tasks.length
    tryRoom(KITCHEN, NOW)
    undoLastAction()
    expect(house().tasks.length).toBe(n)
  })
})

describe("asks, search and ticks", () => {
  beforeEach(() => {
    tryRoom(LIVING, NOW)
    tryRoom(KITCHEN, NOW)
  })
  it("lists a room, numbered", () => {
    const reply = tryRoom("what's left in the living room?", NOW)!
    expect(reply.text).toMatch(/^Living Room: \d+ left\.\n1\. Clear surfaces/)
    expect(reply.text).toContain("Clean off rug · asap — to whatever extent possible")
  })
  it("finds sweeping in both rooms", () => {
    const reply = tryRoom("which rooms need sweeping", NOW)!
    expect(reply.text).toMatch(/Kitchen: Sweep/)
    expect(reply.text).toMatch(/Living Room: Sweep/)
  })
  it("asks which room when a tick could be either", () => {
    expect(tryRoom("swept", NOW)!.text).toMatch(/Which room\?/)
  })
  it("ticks by words and by number", () => {
    const words = tryRoom("cleared the wooden table", NOW)!
    expect(words.text).toMatch(/^Checked off Clear wooden table\./)
    tryRoom("kitchen list", NOW)
    const nums = tryRoom("done 1", NOW)!
    expect(nums.text).toMatch(/^Checked off Do dishes\. Kitchen: \d+ left/)
  })
  it("leaves lines that name no chore", () => {
    expect(tryRoom("done with shower", NOW)).toBeNull()
    expect(tryRoom("took another advil", NOW)).toBeNull()
  })
  it("checks off the room's To Do when only later chores are left", () => {
    const open = openChores(house(), "kitchen").map((c) => c.title).filter((t) => !["Clean the trash area", "Repair grout"].includes(t))
    tryRoom(`kitchen done ${open.map((_, i) => i + 1).join(", ")}`, NOW)
    const reply = tryRoom("kitchen list", NOW)!
    expect(reply.text).toMatch(/Kitchen: 2 left/)
    expect(useTaskStore.getState().tasks.find((t) => t.title === "Clean the kitchen")!.completed).toBe(true)
  })
})
