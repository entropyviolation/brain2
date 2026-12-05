import { describe, it, expect, beforeEach } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { usePointsStore } from "@/lib/points-store"
import type { Task } from "@/lib/types"

const task = (overrides: Partial<Task>): Task => ({
  id: "p1",
  description: "Water the plants",
  stage: "list",
  createdAt: new Date("2026-06-01T08:30:00.000Z"),
  completed: false,
  lists: [],
  pointsOverride: 10,
  ...overrides,
})

const paidFor = (taskId: string) =>
  usePointsStore
    .getState()
    .pointsHistory.filter((e) => e.taskId === taskId)
    .reduce((sum, e) => sum + e.points, 0)

describe("task-store completion points", () => {
  beforeEach(() => resetAllStores())

  it("pays once across complete → reopen → complete", () => {
    useTaskStore.getState().setTasks([task({})])
    const finish = () => {
      const t = useTaskStore.getState().tasks.find((x) => x.id === "p1")!
      useTaskStore.getState().updateTask({ ...t, completed: true })
    }
    const reopen = () => {
      const t = useTaskStore.getState().tasks.find((x) => x.id === "p1")!
      useTaskStore.getState().updateTask({ ...t, completed: false, completedDate: undefined })
    }
    finish()
    expect(paidFor("p1")).toBe(10)
    reopen()
    expect(paidFor("p1")).toBe(0)
    finish()
    expect(paidFor("p1")).toBe(10)
  })
})
