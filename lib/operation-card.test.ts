import { describe, expect, it } from "vitest"
import {
  OPERATION_NEGLECT_DAYS,
  daysBetween,
  lastWorkedLabel,
  operationCardFacts,
  operationProgressPercent,
  operationRowFacts,
  targetLabel,
} from "@/lib/operation-card"
import { OPERATION_ATTR, OPERATION_TYPE_ID, operationEffectiveValues, resolveOperationPanels } from "@/lib/operation-types"
import type { Task } from "@/lib/types"

const NOW = new Date(2026, 11, 6, 12)

function op(overrides: Partial<Task> = {}, attrs: Record<string, unknown> = {}): Task {
  return {
    id: "op",
    description: "Analytical Engine notes",
    type: OPERATION_TYPE_ID,
    stage: "clarified",
    createdAt: new Date(2026, 10, 1),
    completed: false,
    lists: [],
    links: [],
    attributes: { [OPERATION_ATTR.stage]: "active", ...attrs },
    ...overrides,
  }
}

describe("operationProgressPercent", () => {
  it("averages phases and to-dos, skipping an empty side", () => {
    expect(operationProgressPercent({ done: 1, total: 2 }, 3, 3)).toBe(75)
    expect(operationProgressPercent({ done: 0, total: 0 }, 1, 4)).toBe(25)
    expect(operationProgressPercent({ done: 0, total: 0 }, 0, 0)).toBe(0)
  })
})

describe("operationCardFacts", () => {
  it("reads hours and the last worked day from time logs", () => {
    const facts = operationCardFacts(
      op({
        timeLogs: [
          { id: "a", date: "2026-12-01", durationMinutes: 90 },
          { id: "b", date: "2026-12-04", durationMinutes: 30 },
        ],
      }),
      [],
      [],
      [],
      NOW,
    )
    expect(facts.hours).toBe(2)
    expect(facts.lastWorked).toBe("2026-12-04")
    expect(facts.daysSinceWorked).toBe(2)
    expect(facts.neglectedFor).toBeNull()
  })

  it("counts days to the target date, negative when overdue", () => {
    expect(operationCardFacts(op({}, { [OPERATION_ATTR.targetDate]: "2026-12-20" }), [], [], [], NOW).daysToTarget).toBe(14)
    expect(operationCardFacts(op({}, { [OPERATION_ATTR.targetDate]: "2026-12-03" }), [], [], [], NOW).daysToTarget).toBe(-3)
    expect(operationCardFacts(op(), [], [], [], NOW).targetDate).toBeNull()
  })

  it("flags a live operation untouched past the neglect line, never an archived one", () => {
    const stale = op({ timeLogs: [{ id: "a", date: "2026-11-10", durationMinutes: 60 }] })
    expect(operationCardFacts(stale, [], [], [], NOW).neglectedFor).toBe(26)
    const paused = op({ timeLogs: stale.timeLogs }, { [OPERATION_ATTR.stage]: "paused" })
    expect(operationCardFacts(paused, [], [], [], NOW).neglectedFor).toBeNull()
    // Never worked: counts from the day it was created.
    expect(operationCardFacts(op(), [], [], [], NOW).neglectedFor).toBe(35)
    const fresh = op({ createdAt: new Date(2026, 11, 1) })
    expect(operationCardFacts(fresh, [], [], [], NOW).neglectedFor).toBeNull()
    expect(OPERATION_NEGLECT_DAYS).toBe(14)
  })
})

describe("labels", () => {
  it("words the last worked day and the target", () => {
    expect(lastWorkedLabel(null)).toBe("Never worked")
    expect(lastWorkedLabel(0)).toBe("Worked today")
    expect(lastWorkedLabel(1)).toBe("Worked yesterday")
    expect(lastWorkedLabel(5)).toBe("Worked 5 days ago")
    expect(targetLabel(null)).toBeNull()
    expect(targetLabel(0)).toBe("Due today")
    expect(targetLabel(1)).toBe("Due tomorrow")
    expect(targetLabel(9)).toBe("Due in 9 days")
    expect(targetLabel(-1)).toBe("1 day overdue")
    expect(targetLabel(-4)).toBe("4 days overdue")
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2)
  })
})

describe("operationRowFacts", () => {
  it("reads stage, target, categories and mission; no progress before any work exists", () => {
    const facts = operationRowFacts(
      op({}, { [OPERATION_ATTR.targetDate]: "2026-12-04", [OPERATION_ATTR.categories]: ["computer work"], [OPERATION_ATTR.mission]: " Ship it " }),
      [],
      [],
      NOW,
    )
    expect(facts).toMatchObject({ stage: "active", percent: null, target: "2 days overdue", overdue: true, categories: ["computer work"], mission: "Ship it" })
  })

  it("does not count down on a finished operation", () => {
    const facts = operationRowFacts(op({}, { [OPERATION_ATTR.stage]: "done", [OPERATION_ATTR.targetDate]: "2026-12-04" }), [], [], NOW)
    expect(facts.target).toBeNull()
    expect(facts.overdue).toBe(false)
  })
})

describe("operationEffectiveValues", () => {
  it("shows the default panels when none are saved, and the saved ones otherwise", () => {
    expect(operationEffectiveValues({ attributes: {} })[OPERATION_ATTR.panels]).toEqual(resolveOperationPanels({ attributes: {} }))
    expect(operationEffectiveValues({ attributes: { [OPERATION_ATTR.panels]: ["home", "log"] } })[OPERATION_ATTR.panels]).toEqual(["home", "docs", "log", "bimby"])
  })
})
