import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { taskRepository } from "@/lib/data/task-repository"
import type { Task } from "@/lib/types"
import { RegretLogDialog, regretLogRows } from "./RegretLog"

function task(overrides: Partial<Task>): Task {
  return {
    id: "t",
    description: "Task",
    stage: "inbox",
    createdAt: new Date("2026-12-01T12:00:00Z"),
    completed: false,
    lists: [],
    ...overrides,
  } as Task
}

describe("RegretLog", () => {
  beforeEach(() => resetAllStores())

  it("lists missed opportunities, scored highest first, and skips open work", () => {
    const rows = regretLogRows([
      task({ id: "open" }),
      task({ id: "low", status: "missed", missedAt: new Date("2026-12-02"), missRegretLog: [{ at: "2026-12-02T00:00:00.000Z", value: 10 }] }),
      task({ id: "none", status: "missed", missedAt: new Date("2026-12-05") }),
      task({ id: "high", status: "missed", missedAt: new Date("2026-12-01"), missRegretLog: [{ at: "2026-12-01T00:00:00.000Z", value: 90 }] }),
    ])
    expect(rows.map((t) => t.id)).toEqual(["high", "low", "none"])
  })

  it("logs a new reading and keeps the earlier one", () => {
    taskRepository.add(
      task({
        id: "m",
        description: "Ada Lovelace's lecture",
        status: "missed",
        missedAt: new Date("2025-12-10"),
        missRegretLog: [{ at: "2025-12-10T12:00:00.000Z", value: 20 }],
      }),
    )
    render(<RegretLogDialog open onOpenChange={() => {}} />)
    const list = screen.getByRole("list", { name: "Missed opportunities" })
    expect(within(list).getByLabelText("Latest regret 20")).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("Regret now for Ada Lovelace's lecture, 0 to 100"), { target: { value: "90" } })
    fireEvent.click(screen.getByRole("button", { name: "Log" }))

    const log = taskRepository.getById("m")?.missRegretLog ?? []
    expect(log.map((e) => e.value)).toEqual([20, 90])
    expect(screen.getByLabelText("Latest regret 90")).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Regret history for Ada Lovelace's lecture" })).getAllByRole("listitem")).toHaveLength(2)
  })
})
