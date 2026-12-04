/**
 * components/Reviews/StartRitualDialog.test.tsx — the start rite walks one step at a time.
 */
import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useReviewsStore } from "@/lib/reviews-store"
import { useTaskStore } from "@/lib/task-store"
import { getWeekString } from "@/lib/date-utils"
import { MorningReviewDialog } from "./MorningReview"
import { StartRitualDialog } from "./StartRitualDialog"
import { OPEN_ITEM_POPUP_EVENT } from "@/lib/points-ledger-nav"

describe("StartRitualDialog steps", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
  })

  it("opens on the undone step and saves progress when moving on", () => {
    render(<StartRitualDialog open period="month" periodKey="2026-10" onClose={() => {}} />)
    expect(screen.getByRole("heading", { name: "Undone from last month" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /^Go to Priorities/ }))
    expect(screen.getByRole("heading", { name: "Priorities" })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText(/What matters most/), { target: { value: "the book" } })
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }))
    const saved = useReviewsStore.getState().getStartRitual("month", "2026-10")
    expect(saved?.priorities).toBe("the book")
    expect(saved?.completed).toBe(false)
  })

  it("Finish on the last step submits the start ritual", () => {
    const onClose = vi.fn()
    render(<StartRitualDialog open period="week" periodKey="2026-10-12_2026-10-18" onClose={onClose} />)
    fireEvent.click(screen.getByRole("button", { name: /^Go to Gratitude/ }))
    fireEvent.change(screen.getByPlaceholderText("I'm grateful for…"), { target: { value: "rain" } })
    fireEvent.click(screen.getByRole("button", { name: "Finish" }))
    expect(useReviewsStore.getState().getStartRitual("week", "2026-10-12_2026-10-18")?.completed).toBe(true)
    expect(onClose).toHaveBeenCalled()
  })
})

describe("StartRitualDialog undone rows", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
  })

  it("a row opens item detail over the ritual; Bring only pulls the task in", () => {
    useTaskStore.getState().addTask({
      id: "u",
      description: "Ship the zine",
      stage: "scheduled",
      scheduledMonth: "2026-09",
      createdAt: new Date(2026, 8, 2),
      completed: false,
      lists: [],
    } as never)
    const opened: string[] = []
    const onOpen = (e: Event) => opened.push((e as CustomEvent<{ id: string }>).detail.id)
    window.addEventListener(OPEN_ITEM_POPUP_EVENT, onOpen)
    const onClose = vi.fn()
    render(<StartRitualDialog open period="month" periodKey="2026-10" onClose={onClose} />)
    fireEvent.click(screen.getByText("Ship the zine"))
    expect(opened).toEqual(["u"])
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Bring Ship the zine into this month" }))
    expect(opened).toEqual(["u"])
    expect(useTaskStore.getState().tasks.find((t) => t.id === "u")?.scheduledMonth).toBe("2026-10")
    window.removeEventListener(OPEN_ITEM_POPUP_EVENT, onOpen)
  })
})

describe("StartRitualDialog look ahead", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
  })

  it("week start pulls month work onto the week and lists overdue work", () => {
    const now = new Date()
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
    const week = getWeekString(now)
    const add = (extra: Record<string, unknown>) =>
      useTaskStore.getState().addTask({ stage: "scheduled", createdAt: now, completed: false, lists: [], ...extra } as never)
    add({ id: "m", description: "Plan the trip", scheduledMonth: month, importance: 4 })
    add({ id: "o", description: "Renew passport", deadline: new Date(now.getTime() - 3 * 86_400_000) })
    render(<StartRitualDialog open period="week" periodKey={week} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /^Go to This month/ }))
    const row = screen.getByText("Plan the trip").closest("li")!
    fireEvent.click(within(row).getByRole("button", { name: "Do this week" }))
    expect(useTaskStore.getState().tasks.find((t) => t.id === "m")?.scheduledWeek).toBe(week)
    fireEvent.click(screen.getByRole("button", { name: /^Go to Overdue/ }))
    expect(screen.getByText("Renew passport")).toBeInTheDocument()
  })

  it("lists a month task once when Do today moves it onto the day", () => {
    const day = new Date(2026, 8, 17, 9, 0, 0)
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(day)
    try {
      useTaskStore.getState().addTask({
        id: "taxes",
        description: "File taxes",
        stage: "scheduled",
        createdAt: day,
        completed: false,
        lists: [],
        scheduledMonth: "2026-09",
        importance: 5,
      } as never)
      render(<MorningReviewDialog open onClose={() => {}} date={day} />)
      fireEvent.click(screen.getByRole("button", { name: /^Go to Week and month/ }))
      expect(screen.getAllByText("File taxes")).toHaveLength(1)
      expect(screen.getByText("This week (1)")).toBeInTheDocument()
      expect(screen.getByText("This month (0)")).toBeInTheDocument()
      // A row tap opens item detail over the ritual; its Do today key does not.
      const opened: string[] = []
      const onOpen = (e: Event) => opened.push((e as CustomEvent<{ id: string }>).detail.id)
      window.addEventListener(OPEN_ITEM_POPUP_EVENT, onOpen)
      fireEvent.click(screen.getByText("File taxes").closest("li")!)
      fireEvent.click(screen.getByRole("button", { name: "Do today" }))
      window.removeEventListener(OPEN_ITEM_POPUP_EVENT, onOpen)
      expect(opened).toEqual(["taxes"])
      expect(screen.getAllByText("File taxes")).toHaveLength(1)
      expect(screen.getByText("On today")).toBeInTheDocument()
      expect(useTaskStore.getState().tasks.filter((task) => task.id === "taxes")).toHaveLength(1)
      fireEvent.click(screen.getByRole("button", { name: /^Go to Due within a week/ }))
      expect(screen.queryByText("File taxes")).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: /^Go to Week and month/ }))
      expect(screen.queryByText("File taxes")).not.toBeInTheDocument()
      expect(useTaskStore.getState().tasks.filter((task) => task.id === "taxes")).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
