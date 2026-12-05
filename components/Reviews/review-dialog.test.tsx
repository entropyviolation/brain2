/**
 * Draft vs done, yesterday's unfinished rows, and the Est. flag.
 */
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { usePointsStore } from "@/lib/points-store"
import { useReviewsStore } from "@/lib/reviews-store"
import { useLifeDesignStore } from "@/lib/life-design/store"
import { useReframeStore } from "@/lib/reframe-bimby/store"
import { getWeekString } from "@/lib/date-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { ReviewDialog } from "./reviews"

function task(partial: Partial<Task> & { id: string }): Task {
  return {
    description: partial.description ?? partial.id,
    stage: "scheduled",
    createdAt: new Date(2026, 9, 1, 12, 0, 0),
    completed: false,
    lists: [],
    ...partial,
  }
}

/** The end ritual walks one step at a time; jump with the lamp strip. */
function goTo(label: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Go to ${label}`) }))
}

describe("ReviewDialog drafts and date scope", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("saves a draft on close and does not award points or mark the night done", () => {
    const onClose = vi.fn()
    const view = render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={onClose} />)
    goTo("Day summary")
    fireEvent.change(screen.getByRole("textbox", { name: /^Day summary/ }), { target: { value: "kept the draft" } })
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    const saved = useReviewsStore.getState().getReview("day", "2026-10-04")
    expect(saved?.summary).toBe("kept the draft")
    expect(saved?.endCompleted).toBe(false)
    expect(usePointsStore.getState().pointsHistory).toEqual([])
    expect(onClose).toHaveBeenCalled()
    view.unmount()

    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    expect(screen.getByRole("textbox", { name: /^Day summary/ })).toHaveValue("kept the draft")
  })

  it("awards section points only when the night is submitted", () => {
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Day summary")
    fireEvent.change(screen.getByRole("textbox", { name: /^Day summary/ }), { target: { value: "done for the night" } })
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }))
    const saved = useReviewsStore.getState().getReview("day", "2026-10-04")
    expect(saved?.endCompleted).toBe(true)
    const row = usePointsStore.getState().pointsHistory.find((entry) => entry.taskId === "ritual:day:2026-10-04")
    expect(row?.points).toBeGreaterThanOrEqual(30)
  })

  it("lists unfinished work for the ritual day after it has rolled onto today", () => {
    useTaskStore.getState().addTask(
      task({
        id: "rolled",
        description: "Letter still open",
        scheduledDate: new Date(2026, 9, 5, 9, 0, 0),
        schedulePlacements: [{ period: "day", value: "2026-10-04" }],
      }),
    )
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    expect(screen.getByText(/Unfinished, scheduled items \(1\)/)).toBeInTheDocument()
    expect(screen.queryByText(/Nothing left unfinished/)).not.toBeInTheDocument()
  })

  it("persists the Est. flag on an assumed time", () => {
    useTaskStore.getState().addTask(
      task({
        id: "assumed",
        description: "Water",
        completed: true,
        completedDate: new Date(2026, 9, 4, 18, 0, 0),
        actualDuration: 20,
        estimates: [
          {
            field: "actualDuration",
            kind: "anchor",
            basis: "assumed length",
            generatedAt: "2026-10-04T18:00:00.000Z",
          },
        ],
      }),
    )
    const view = render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Assumed times")
    fireEvent.click(screen.getByRole("checkbox", { name: "Est. Water" }))
    expect(useTaskStore.getState().tasks.find((row) => row.id === "assumed")?.timeRough).toBe(true)
    view.unmount()
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    expect(screen.getByRole("checkbox", { name: "Est. Water" })).toBeChecked()
  })

  it("stores Other text and drops a pushed task from the week being reviewed", () => {
    const week = getWeekString(new Date(2026, 8, 28))
    useTaskStore.getState().addTask(
      task({ id: "clothes", description: "sort my clothes", scheduledWeek: week }),
    )
    const view = render(<ReviewDialog open period="week" periodKey={week} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("combobox", { name: "Why blocked? unfinished items" }))
    fireEvent.click(screen.getByRole("option", { name: "Other" }))
    fireEvent.change(screen.getByLabelText("Other reason for unfinished items"), {
      target: { value: "the rain" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Push to next week" }))
    const prompt = screen.getByRole("dialog", { name: "Why push it to next week?" })
    fireEvent.click(within(prompt).getByRole("button", { name: "Save" }))
    expect(screen.queryByText("sort my clothes")).not.toBeInTheDocument()
    const moved = useTaskStore.getState().tasks.find((row) => row.id === "clothes")
    expect(moved?.scheduledWeek).toBe(getWeekString(new Date(2026, 9, 5)))
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    const saved = useReviewsStore.getState().getReview("week", week)
    expect(saved?.blockedReasons?.clothes).toEqual({ reason: "other", note: "the rain" })
    expect(saved?.pushedTaskIds).toContain("clothes")
    expect(saved?.endCompleted).toBe(false)
    expect(usePointsStore.getState().pointsHistory).toEqual([])
    view.unmount()
  })

  it("restores a reflection draft and only counts it when the ritual is submitted", () => {
    const week = getWeekString(new Date(2026, 8, 28))
    const view = render(<ReviewDialog open period="week" periodKey={week} onClose={() => {}} />)
    goTo("This week")
    fireEvent.change(screen.getByLabelText(/best thing that happened this past week/i), {
      target: { value: "the letter" },
    })
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    expect(useReviewsStore.getState().getReview("week", week)?.arc?.wins).toBe("the letter")
    expect(usePointsStore.getState().pointsHistory).toEqual([])
    view.unmount()
    render(<ReviewDialog open period="week" periodKey={week} onClose={() => {}} />)
    expect(screen.getByLabelText(/best thing that happened this past week/i)).toHaveValue("the letter")
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/i }))
    const awarded = usePointsStore.getState().pointsHistory
    expect(awarded).toHaveLength(1)
    expect(awarded[0]?.points).toBeGreaterThanOrEqual(40)
  })
})

describe("ReviewDialog steps", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("walks the night one question at a time and keeps a draft when moving on", () => {
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    expect(screen.getByRole("heading", { name: "Unfinished items" })).toBeInTheDocument()
    expect(screen.queryByRole("textbox", { name: /^Day summary/ })).not.toBeInTheDocument()
    goTo("Day summary")
    fireEvent.change(screen.getByRole("textbox", { name: /^Day summary/ }), { target: { value: "a quiet day" } })
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }))
    expect(screen.getByRole("heading", { name: "Gratitude" })).toBeInTheDocument()
    const saved = useReviewsStore.getState().getReview("day", "2026-10-04")
    expect(saved?.summary).toBe("a quiet day")
    expect(saved?.endCompleted).toBe(false)
    expect(usePointsStore.getState().pointsHistory).toEqual([])
    // Gratitude is step 6 since the Good time step (2026-12-03).
    expect(localStorage.getItem("brain2-ritual-step:end:day:2026-10-04")).toBe(String(6))
  })

  it("Finish on the last step submits the night", () => {
    const onClose = vi.fn()
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={onClose} />)
    goTo("Tomorrow's plan")
    fireEvent.click(screen.getByRole("button", { name: "Finish" }))
    expect(useReviewsStore.getState().getReview("day", "2026-10-04")?.endCompleted).toBe(true)
    expect(onClose).toHaveBeenCalled()
  })

  it("opens the time grid on the ritual day", () => {
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("How the day was spent")
    expect(document.querySelector('[data-ui-name="Night time glance"]')).toBeTruthy()
    expect(document.querySelector('[data-ui-name="Time grid"]')).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Time grid" }))
    const grid = document.querySelector('[data-ui-name="Time grid"]')
    expect(grid).toBeTruthy()
    const label = new Date("2026-10-04T00:00:00").toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    })
    expect(grid).toHaveTextContent(label)
    expect(within(grid as HTMLElement).queryByRole("button", { name: "Previous day" })).not.toBeInTheDocument()
  })
})

describe("ReviewDialog unfinished rows", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const open = (id: string, description: string) =>
    useTaskStore.getState().addTask(
      task({ id, description, schedulePlacements: [{ period: "day", value: "2026-10-04" }], scheduledDate: new Date(2026, 9, 4, 9) }),
    )

  it("Done stamps the reviewed day with an unknown time, sends it to Assumed times, and keeps its own reason", () => {
    open("letter", "Write the letter")
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    fireEvent.click(screen.getByRole("combobox", { name: "Why blocked? Write the letter" }))
    fireEvent.click(screen.getByRole("option", { name: "Other" }))
    fireEvent.change(screen.getByLabelText("Other reason for Write the letter"), { target: { value: "late start" } })
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    const row = useTaskStore.getState().tasks.find((t) => t.id === "letter")!
    expect(row.completed).toBe(true)
    expect(new Date(row.completedDate!).getDate()).toBe(4)
    expect(row.completedCertainty).toBe("estimated")
    expect(row.estimates?.some((e) => e.field === "completedDate" && !e.confirmedAt)).toBe(true)
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    const saved = useReviewsStore.getState().getReview("day", "2026-10-04")
    expect(saved?.blockedReasons?.letter).toEqual({ reason: "other", note: "late start" })
    expect(saved?.resolvedTaskIds).toContain("letter")
  })

  it("Missed marks a missed opportunity and leaves the list", () => {
    open("call", "Call the bank")
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Missed" }))
    expect(screen.queryByText("Call the bank")).not.toBeInTheDocument()
    expect(useTaskStore.getState().tasks.find((t) => t.id === "call")?.status).toBe("missed")
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    expect(useReviewsStore.getState().getReview("day", "2026-10-04")?.missedTaskIds).toEqual(["call"])
  })

  it("Push asks whether you worked on it that day and stores the answer", () => {
    open("read", "Read chapter 3")
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Push to tomorrow" }))
    const prompt = screen.getByRole("dialog", { name: "Why push it to tomorrow?" })
    fireEvent.click(within(prompt).getByRole("button", { name: "A bit" }))
    fireEvent.click(within(prompt).getByRole("button", { name: "Skip" }))
    expect(screen.queryByText("Read chapter 3")).not.toBeInTheDocument()
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    const saved = useReviewsStore.getState().getReview("day", "2026-10-04")
    expect(saved?.pushedTaskIds).toContain("read")
    expect(saved?.workedToday).toEqual({ read: "some" })
  })
})

describe("Assumed times", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const assumed = () =>
    useTaskStore.getState().addTask(
      task({
        id: "walk",
        description: "Walk",
        completed: true,
        completedDate: new Date(2026, 9, 4, 18, 0, 0),
        actualDuration: 20,
        estimates: [{ field: "actualDuration", kind: "anchor", basis: "assumed length", generatedAt: "2026-10-04T18:00:00.000Z" }],
      }),
    )

  it("a duration edit keeps the start and moves the finish", () => {
    assumed()
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Assumed times")
    fireEvent.change(screen.getByLabelText("Minutes Walk"), { target: { value: "60" } })
    fireEvent.click(screen.getByRole("button", { name: "Save correction" }))
    const row = useTaskStore.getState().tasks.find((t) => t.id === "walk")!
    expect(row.actualDuration).toBe(60)
    expect(new Date(row.startedAt!).getHours()).toBe(17)
    expect(new Date(row.startedAt!).getMinutes()).toBe(40)
    expect(new Date(row.completedDate!).getHours()).toBe(18)
    expect(new Date(row.completedDate!).getMinutes()).toBe(40)
  })

  it("Negligible sets no time on purpose and settles the row", () => {
    assumed()
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Assumed times")
    fireEvent.click(screen.getByRole("button", { name: "Negligible" }))
    const row = useTaskStore.getState().tasks.find((t) => t.id === "walk")!
    expect(row.timeNegligible).toBe(true)
    expect(row.actualDuration).toBeUndefined()
    expect(screen.queryByText("Walk")).not.toBeInTheDocument()
  })
})

describe("Look back", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
  })

  it("shows the morning plan, the marked tasks, and keeps the note", () => {
    useTaskStore.getState().addTask(task({ id: "req", description: "Pay rent", completed: true }))
    useReviewsStore.getState().replaceMorningReview("2026-10-04", {
      completed: true,
      dayPlanText: "Rent first, then the garden",
      requiredTaskIds: ["req"],
    })
    const view = render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Look back")
    expect(screen.getByText("Rent first, then the garden")).toBeInTheDocument()
    expect(screen.getByText("Pay rent")).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Looking back"), { target: { value: "the garden waited" } })
    fireEvent.click(within(document.querySelector(".rst-actions")!).getByRole("button", { name: "Close" }))
    expect(useReviewsStore.getState().getReview("day", "2026-10-04")?.lookBack).toBe("the garden waited")
    expect(useReviewsStore.getState().getReview("day", "2026-10-04")?.morning?.dayPlanText).toBe(
      "Rent first, then the garden",
    )
    view.unmount()
  })
})

describe("ReviewDialog Life Design steps", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
    useLifeDesignStore.setState({ goodTime: [], dashboards: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("logs a Good time entry on the night, pinned to that day", () => {
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    goTo("Good time")
    fireEvent.change(screen.getByRole("textbox", { name: "Activity" }), {
      target: { value: "explained the graph to Carl Sagan" },
    })
    fireEvent.click(within(screen.getByRole("group", { name: "Engaged" })).getByRole("button", { name: "4" }))
    fireEvent.click(within(screen.getByRole("group", { name: "Energy" })).getByRole("button", { name: "+2" }))
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }))
    const [row] = useLifeDesignStore.getState().goodTime
    expect(row).toMatchObject({ activity: "explained the graph to Carl Sagan", engagement: 4, energy: 2, source: "ritual" })
    expect(new Date(row!.at).getDate()).toBe(4)
    expect(screen.getByText("explained the graph to Carl Sagan")).toBeInTheDocument()
  })

  it("sets a week gauge and asks design or gravity on a red light", () => {
    const week = getWeekString(new Date(2026, 9, 1))
    render(<ReviewDialog open period="week" periodKey={week} onClose={() => {}} />)
    goTo("How's it going")
    fireEvent.change(screen.getByRole("slider", { name: /^Play gauge/ }), { target: { value: "0.75" } })
    const saved = useLifeDesignStore.getState().dashboards[0]
    expect(saved).toMatchObject({ id: `week:${week}`, gauges: { play: 0.75 } })
    const ask = screen.getByRole("group", { name: "Play: design or gravity" })
    fireEvent.click(within(ask).getByRole("button", { name: "Gravity" }))
    expect(useLifeDesignStore.getState().dashboards[0]?.causes).toEqual({ play: "gravity" })
    expect(screen.getByText(/Accept it and aim around it/)).toBeInTheDocument()
  })
})

describe("ReviewDialog anchor check", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 5, 20, 0, 0))
    resetAllStores()
    localStorage.clear()
    useReframeStore.setState({ reframes: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const open = (id: string, description: string, pushes: number) =>
    useTaskStore.getState().addTask(
      task({
        id,
        description,
        daysPushed: pushes,
        schedulePlacements: [{ period: "day", value: "2026-10-04" }],
        scheduledDate: new Date(2026, 9, 4, 9),
      }),
    )

  it("offers Anchor? only after three pushes and keeps the reframe on the task", () => {
    open("garage", "Build the perfect garage", 3)
    open("letter", "Write the letter", 1)
    render(<ReviewDialog open period="day" periodKey="2026-10-04" onClose={() => {}} />)
    expect(screen.getAllByRole("button", { name: "Anchor?" })).toHaveLength(1)
    expect(screen.getByText("Pushed 3 times.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Anchor?" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Real goal" }), { target: { value: "a calm place to make things" } })
    fireEvent.click(within(screen.getByRole("group", { name: "Design or gravity" })).getByRole("button", { name: "Design" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Other routes" }), {
      target: { value: "share Nikola Tesla's workshop\nclear one corner" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Keep reframe" }))
    const [kept] = useReframeStore.getState().reframes
    expect(kept).toMatchObject({
      taskId: "garage",
      source: "ritual",
      goal: "a calm place to make things",
      kind: "design",
      routes: ["share Nikola Tesla's workshop", "clear one corner"],
    })
    const note = useTaskStore.getState().tasks.find((t) => t.id === "garage")!.noteLog?.at(-1)
    expect(note).toMatchObject({ tag: "notice", pushCount: 3 })
    expect(screen.getByText(/goal: a calm place to make things · design/)).toBeInTheDocument()
  })
})
