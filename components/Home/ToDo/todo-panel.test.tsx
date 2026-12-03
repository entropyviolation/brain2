import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { getScheduleableCategoryIds, isTaskScheduleable } from "@/components/Scheduler/scheduler-utils"
import { TODO_PREFS_KEY, getTodoPrefs, resetTodoPrefsForTests, setTodoPrefs } from "./todo-prefs"
import { orbFor } from "@/components/Icons"
import { getWeekString } from "@/lib/date-utils"
import { readListsNavigation } from "@/lib/app-navigation"
import { periodTodoListName } from "@/lib/scheduled-lists-sync"
import { TodoPanel } from "./todo-panel"
import { pickOption } from "@/tests/native-select"
import { useReviewsStore } from "@/lib/reviews-store"

vi.mock("@/components/ItemDetail/ItemDetailPopup", () => ({
  TaskDetailPopup: () => null,
}))

describe("TodoPanel", () => {
  const today = new Date("2026-06-20T12:00:00")

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(today)
    resetAllStores()
    resetTodoPrefsForTests()
    useTaskStore.getState().setTasks([
      {
        id: "todo-1",
        description: "Finish slides",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 5,
        importance: 5,
        estimatedDuration: 60,
        cognitiveLoad: 3,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 10,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
  })

  afterEach(() => {
    resetTodoPrefsForTests()
    vi.useRealTimers()
  })

  it("B/G/E mode sections the list by this list's tier and scores the day", () => {
    setTodoPrefs({ bgeTiers: true })
    const { container } = render(<TodoPanel />)
    // No mark reads Goal.
    const goal = container.querySelector(".todo-bge-band.is-goal") as HTMLElement
    expect(within(goal).getByText("Finish slides")).toBeInTheDocument()
    expect(container.querySelector(".todo-band.is-required")).toBeNull()
    expect(container.querySelector(".todo-bge-score-num")).toHaveTextContent("0%")
    // Move it to Bare minimum on this day only.
    fireEvent.click(screen.getByText("Finish slides"))
    fireEvent.click(screen.getByRole("radio", { name: "B" }))
    const min = container.querySelector(".todo-bge-band.is-min") as HTMLElement
    expect(within(min).getByDisplayValue("Finish slides")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks[0].todoMarks).toEqual([{ period: "day", periodKey: "2026-06-20", tier: "min" }])
  })

  it("renders todo panel header and day tab", () => {
    const { container } = render(<TodoPanel />)
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^To do /)
    expect(container.querySelector(".todo95")).toHaveAttribute("data-ui-name", "To Do")
    expect(container.querySelector(".todo-fascia")).toHaveAttribute("data-ui-name", "To Do fascia")
    expect(container.querySelector(".todo-period")).toHaveAttribute("data-ui-name", "Period nameplate")
    expect(container.querySelector(".todo-view-keys")).toHaveAttribute("data-ui-name", "Period keys")
    expect(container.querySelector(".todo-filters")).toHaveAttribute("data-ui-name", "Show / Sort / Pace")
    expect(container.querySelector(".todo-sheet")).toHaveAttribute("data-ui-name", "Period sheet")
    // The load instrument waits behind the ▾ on the header glass; the glass shows one line.
    expect(container.querySelector(".todo-load")).toBeNull()
    expect(screen.getByRole("button", { name: /^Load: .+ left · .+ est · / })).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("button", { name: "To Do settings" }).querySelector("img")).toHaveAttribute("src", "/todo/settings-globe.jpg")
    for (const word of ["Day", "Week", "Month", "Season", "Other"]) expect(screen.getByRole("tab", { name: word })).toBeInTheDocument()
    // One task list; nothing done or missed yet, so those wells are not drawn.
    expect(container.querySelector(".todo-band.is-required")).toBeNull()
    expect(container.querySelector(".todo-band.is-all")).toHaveAttribute("data-ui-name", "Tasks")
    expect(container.querySelector(".todo-composer")).toHaveAttribute("data-ui-name", "Assigned composer")
    expect(container.querySelector(".todo-section.is-done")).toBeNull()
    expect(container.querySelector(".todo-section.is-missed")).toBeNull()
    expect(container.querySelector(".todo-status")).toHaveAttribute("data-ui-name", "Status bar")
    expect(container.querySelector(".todo-desk-plate")).toHaveAttribute("data-ui-name", "To Do plate")
    const plate = container.querySelector("[data-desk-plate='todo'] img")
    expect(plate).toHaveAttribute("src", orbFor("home-todo"))
    expect(screen.getByText("Today's Tasks")).toBeInTheDocument()
    expect(screen.getByText("Finish slides")).toBeInTheDocument()
    expect(screen.getByLabelText("Sort")).toBeInTheDocument()
    expect(screen.getByLabelText("Sort")).toHaveTextContent("Priority")
    expect(screen.getByLabelText("Sort descending")).toBeInTheDocument()
    expect(screen.getByLabelText("Available now")).not.toBeChecked()
    expect(screen.queryByText("Undone")).not.toBeInTheDocument()
  })

  it("keeps a past day on Undone after Push schedules today", () => {
    const yesterday = new Date(2026, 5, 19, 12, 0, 0)
    useTaskStore.getState().setTasks([
      {
        id: "slid",
        description: "Leftover draft",
        stage: "scheduled",
        createdAt: yesterday,
        completed: false,
        scheduledWeek: getWeekString(yesterday),
        schedulePlacements: [{ period: "day", value: "2026-06-19" }],
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }))
    expect(screen.getByText("Undone")).toBeInTheDocument()
    expect(screen.getByText("Leftover draft")).toBeInTheDocument()
    expect(screen.getByText("Now on this week")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Push" }))
    fireEvent.click(screen.getByRole("button", { name: "Skip" }))
    expect(screen.getByText("Leftover draft")).toBeInTheDocument()
    const kept = useTaskStore.getState().tasks.find((t) => t.id === "slid")
    expect(kept?.schedulePlacements).toEqual([{ period: "day", value: "2026-06-19", resolved: "pushed" }])
    expect(kept?.daysPushed).toBe(1)
    expect(kept?.scheduledWeek).toBeUndefined()
  })

  it("defaults to priority order so higher-scoring tasks appear first", () => {
    useTaskStore.getState().setTasks([
      {
        id: "low",
        description: "Low tier task",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 1,
        importance: 1,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
      {
        id: "high",
        description: "High tier task",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 5,
        importance: 5,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    const high = screen.getByText("High tier task")
    const low = screen.getByText("Low tier task")
    expect(high.compareDocumentPosition(low) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("can sort by name and toggle ascending or descending", () => {
    useTaskStore.getState().setTasks([
      {
        id: "z",
        description: "Zebra",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
      {
        id: "a",
        description: "Apple",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    pickOption(screen.getByLabelText("Sort"), "name")
    // Name mode defaults to ascending.
    const apple = screen.getByText("Apple")
    const zebra = screen.getByText("Zebra")
    expect(apple.compareDocumentPosition(zebra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(screen.getByLabelText("Sort ascending"))
    expect(screen.getByLabelText("Sort descending")).toBeInTheDocument()
    expect(zebra.compareDocumentPosition(apple) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("pins prioritized assigned tasks above the selected sort", () => {
    useTaskStore.getState().setTasks([
      {
        id: "alpha",
        description: "Alpha ordinary",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
      {
        id: "zeta",
        description: "Zeta prioritized",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 1,
        importance: 1,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
        todoMarks: [{ period: "day", periodKey: "2026-06-20", prioritized: true }],
      },
    ])
    render(<TodoPanel />)
    pickOption(screen.getByLabelText("Sort"), "name")
    const zeta = screen.getByText("Zeta prioritized")
    const alpha = screen.getByText("Alpha ordinary")
    expect(zeta.compareDocumentPosition(alpha) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("keeps only Card and the clock key on a closed row; the other verbs live in the drawer", () => {
    render(<TodoPanel />)
    const row = screen.getByText("Finish slides").closest(".todo-row") as HTMLElement
    expect(within(row).getByRole("button", { name: "Open task card for Finish slides" })).toBeInTheDocument()
    for (const verb of ["Mark complete", "Push to next day"]) expect(within(row).queryByTitle(verb)).toBeNull()
    expect(within(row).queryByRole("button", { name: "Delete" })).toBeNull()
    fireEvent.click(within(row).getByRole("button", { name: "Finish slides" }))
    const actions = within(row).getByRole("toolbar", { name: "Drawer actions" })
    for (const name of ["Done", "Start", "Just 25 on Finish slides", "Push", "Missed", "View", "Delete"]) {
      expect(within(actions).getByRole("button", { name })).toBeInTheDocument()
    }
  })

  it("still completes a closed, selected row with the D key", () => {
    render(<TodoPanel />)
    const row = screen.getByText("Finish slides").closest(".todo-row") as HTMLElement
    fireEvent.keyDown(row, { key: "d" })
    vi.advanceTimersByTime(500)
    expect(useTaskStore.getState().tasks[0].completed).toBe(true)
  })

  it("marks a task complete when the complete action is clicked", () => {
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    screen.getByTitle("Mark complete").click()
    vi.advanceTimersByTime(500)
    const updated = useTaskStore.getState().tasks[0]
    expect(updated.completed).toBe(true)
    expect(updated.completedDate).toBeTruthy()
  })

  it("offers Done at Bare minimum once that level is reached, and records it", () => {
    const [t] = useTaskStore.getState().tasks
    useTaskStore.getState().updateTask({
      ...t,
      subtasks: [
        { id: "a", description: "a", completed: true, tier: "min" },
        { id: "b", description: "b", completed: false, tier: "goal" },
      ],
    })
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    expect(screen.queryByRole("button", { name: "Done at Goal" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Done at Bare minimum" }))
    vi.advanceTimersByTime(500)
    const updated = useTaskStore.getState().tasks[0]
    expect(updated.completed).toBe(true)
    expect(updated.tierReached).toBe("min")
  })

  it("files a task as a missed opportunity instead of completing it", () => {
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    fireEvent.click(screen.getByTitle("Missed opportunity — the window for it passed"))
    fireEvent.click(screen.getByRole("button", { name: "Skip" }))
    const updated = useTaskStore.getState().tasks[0]
    expect(updated.completed).toBe(false)
    expect(updated.status).toBe("missed")
    expect(updated.missedAt).toBeTruthy()
    expect(screen.getByText("Missed opportunities today")).toBeInTheDocument()
  })

  it("shows a collapsible done section for the active period", () => {
    useTaskStore.getState().setTasks([
      {
        id: "done-1",
        description: "Shipped hotfix",
        type: "task",
        stage: "completed",
        createdAt: today,
        completed: true,
        status: "done",
        scheduledDate: today,
        completedDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 5,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    expect(screen.getByText("Done Today")).toBeInTheDocument()
    expect(screen.getByText("(1)")).toBeInTheDocument()
  })

  it("hides empty Done and Missed wells but keeps Log done on the composer", () => {
    render(<TodoPanel />)
    expect(screen.queryByText("Done Today")).not.toBeInTheDocument()
    expect(screen.queryByText("Missed opportunities today")).not.toBeInTheDocument()
    const composer = screen.getByLabelText("Add a task").closest(".todo-composer") as HTMLElement
    expect(within(composer).getByRole("button", { name: "Log done" })).toBeInTheDocument()
  })

  it("counts active filters on the Show key and keeps the tray open across renders", () => {
    render(<TodoPanel />)
    const show = screen.getByRole("button", { name: /^Show filters/ })
    expect(show).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(show)
    fireEvent.click(screen.getByLabelText("Available now"))
    fireEvent.click(screen.getByLabelText("Hide locked"))
    expect(screen.getByRole("button", { name: "Show filters, 2 on" })).toHaveAttribute("aria-expanded", "true")
  })

  it("schedules an existing task here from Add task → From lists", () => {
    const [t] = useTaskStore.getState().tasks
    useTaskStore.getState().addTask({ ...t, id: "elsewhere", description: "Water the ferns", scheduledDate: undefined, scheduledWeek: undefined, scheduledMonth: undefined })
    render(<TodoPanel />)
    expect(screen.queryByText("Water the ferns")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "+ Add task ▾" }))
    fireEvent.change(screen.getByLabelText("From lists (optional)"), { target: { value: "ferns" } })
    fireEvent.click(within(screen.getByRole("list", { name: "Matching tasks" })).getByRole("button", { name: /Water the ferns/ }))
    expect(screen.getByText("Water the ferns")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks.find((task) => task.id === "elsewhere")?.scheduledDate).toBeTruthy()
  })

  it("creates To-Do tasks that are scheduleable so they surface in the Scheduler", () => {
    useTaskStore.getState().setTasks([])
    render(<TodoPanel />)

    fireEvent.click(screen.getByRole("button", { name: /add task/i }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "Draft proposal" },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: /add task/i }))

    const created = useTaskStore.getState().tasks.find((t) => t.description === "Draft proposal")
    expect(created).toBeTruthy()
    expect(created?.scheduleable).toBe(true)
    // The Scheduler gate now lets this task through even though it has no list.
    expect(isTaskScheduleable(created!, getScheduleableCategoryIds([]))).toBe(true)
  })

  it("hides tasks with unmet dependencies when Available now is on", () => {
    useTaskStore.getState().setTasks([
      {
        id: "ready",
        description: "Ready to start",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
      {
        id: "blocked",
        description: "Waiting on dep",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: ["dep"],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
      {
        id: "dep",
        description: "The blocker",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    expect(screen.getByText("Ready to start")).toBeInTheDocument()
    expect(screen.getByText("Waiting on dep")).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText("Available now"))
    expect(screen.getByText("Ready to start")).toBeInTheDocument()
    expect(screen.queryByText("Waiting on dep")).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(TODO_PREFS_KEY) ?? "{}").availableNow).toBe(true)
  })

  it("hides the in-progress cap warning and still stores the cap", () => {
    useTaskStore.getState().setTasks(
      ["one", "two", "three", "four"].map((id, index) => ({
        id,
        description: `WIP ${id}`,
        stage: "scheduled",
        createdAt: today,
        completed: false,
        status: "partial" as const,
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
        daysPushed: index,
      })),
    )
    render(<TodoPanel />)
    expect(screen.queryByText(/warning only, not a block/)).not.toBeInTheDocument()
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(screen.getByText("WIP one")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "To Do settings" }))
    fireEvent.change(screen.getByLabelText("In progress cap"), { target: { value: "5" } })
    expect(screen.queryByText(/warning only, not a block/)).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(TODO_PREFS_KEY) ?? "{}").wipLimit).toBe(5)
  })

  it("the Done cell is the glass tube at σ, the card's average, not B/G/E", () => {
    const base = useTaskStore.getState().tasks[0]
    useTaskStore.getState().setTasks([
      {
        ...base,
        id: "uneven",
        description: "Uneven",
        subtasks: [
          {
            id: "a",
            description: "a",
            completed: false,
            tier: "min",
            subtasks: [
              { id: "a1", description: "a1", completed: true },
              {
                id: "a2",
                description: "a2",
                completed: false,
                subtasks: [
                  { id: "a2a", description: "a2a", completed: false },
                  { id: "a2b", description: "a2b", completed: false },
                  { id: "a2c", description: "a2c", completed: false },
                ],
              },
            ],
          },
          { id: "b", description: "b", completed: true, tier: "goal" },
        ],
      },
    ])
    render(<TodoPanel />)
    // σ = (1/4 + 1/1) / 2 = 62.5% → 63. Weighted step percent would be 75; ρ is 40.
    const row = screen.getByText("Uneven").closest(".todo-row") as HTMLElement
    expect(within(row).getByRole("meter", { name: "Complete 63%" })).toHaveAttribute("aria-valuenow", "63")
    expect(row.querySelector(".level-gauge")).toBeNull()

    fireEvent.click(screen.getByText("Uneven"))
    const lid = document.querySelector(".todo-lid") as HTMLElement
    expect(within(lid).getByRole("button", { name: "Done" })).toBeInTheDocument()
    expect(lid.querySelector(".level-gauge")).not.toBeNull()
  })

  it("opens the focused period's To do list in Lists", () => {
    render(<TodoPanel />)
    expect(screen.queryByRole("button", { name: "Open To do 6/20 in Lists" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /^Show filters/ }))
    expect(screen.getByRole("button", { name: "Open To do 6/20 in Lists" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Open To do 6/20 in Lists" }))
    const list = useTaskStore.getState().lists.find((item) => item.name === "To do 6/20")
    expect(list).toBeTruthy()
    expect(readListsNavigation().openTarget).toEqual({ type: "category", id: list!.id })
    expect(periodTodoListName("week", getWeekString(today))).toMatch(/^To do \d+\/\d+-\d+\/\d+$/)
  })

  it("marks required tasks in the one list and shows the period load", () => {
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: /^Load: / }))
    const load = screen.getByLabelText("Period load")
    expect(within(load).queryByText("Days left")).not.toBeInTheDocument()
    expect(within(load).getByText("Est hours of work remaining")).toBeInTheDocument()
    expect(within(load).getByText(/11h/)).toBeInTheDocument()
    expect(within(load).getByTitle(/Clock hours left \(not used by comfort\): 12h/)).toBeInTheDocument()
    expect(within(load).getAllByText(/manageable/).length).toBeGreaterThan(0)
    expect(within(load).getByRole("button", { name: "All assigned" })).toBeInTheDocument()
    expect(within(load).getByRole("button", { name: "Required + prioritized" })).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Required" })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Assigned" })).not.toBeInTheDocument()
    const list = screen.getByRole("region", { name: "Tasks" })
    expect(within(list).getByText("Finish slides")).toBeInTheDocument()
    expect(within(list).queryByAltText("Required")).not.toBeInTheDocument()

    fireEvent.click(within(list).getByRole("button", { name: "Finish slides" }))
    fireEvent.click(within(list).getByRole("button", { name: "Required" }))
    // One list: the row stays put, marked Required, and still no second band.
    expect(screen.queryByRole("region", { name: "Required" })).not.toBeInTheDocument()
    const required = screen.getByRole("region", { name: "Tasks" })
    expect(within(required).getByDisplayValue("Finish slides")).toBeInTheDocument()
    expect(required.querySelector(".todo-row.is-required")).not.toBeNull()
    expect(within(required).getByText("1 required")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks[0]?.todoMarks?.[0]).toMatchObject({
      period: "day",
      required: true,
    })

    if (!within(required).queryByRole("button", { name: "Prioritized" })) {
      fireEvent.click(within(required).getByRole("button", { name: "Finish slides" }))
    }
    fireEvent.click(within(required).getByRole("button", { name: "Prioritized" }))
    expect(within(required).getByRole("button", { name: "Prioritized" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    fireEvent.click(within(load).getByRole("button", { name: "Required" }))
    expect(load.querySelector(".todo-load-estimate")).toHaveTextContent(/^1h/)
  })

  it("searches all tasks, adds a step, and deletes from the row", () => {
    render(<TodoPanel />)
    const assigned = screen.getByRole("region", { name: "Tasks" })
    fireEvent.change(within(assigned).getByLabelText("Search all tasks"), { target: { value: "nope" } })
    expect(within(assigned).queryByText("Finish slides")).not.toBeInTheDocument()
    expect(within(assigned).getByText("Nothing matches.")).toBeInTheDocument()
    fireEvent.change(within(assigned).getByLabelText("Search all tasks"), { target: { value: "slides" } })
    expect(within(assigned).getByText("Finish slides")).toBeInTheDocument()

    fireEvent.click(within(assigned).getByRole("button", { name: "Finish slides" }))
    // No blank line waits unasked: the empty tree offers one quiet key.
    expect(within(assigned).queryByLabelText("Add step")).toBeNull()
    fireEvent.click(within(assigned).getByRole("button", { name: "Add the first step" }))
    const stepName = within(assigned).getByLabelText("Add step")
    fireEvent.change(stepName, { target: { value: "Outline" } })
    fireEvent.change(within(assigned).getByLabelText("Minutes for the new step"), { target: { value: "45" } })
    fireEvent.keyDown(stepName, { key: "Enter" })
    expect(within(assigned).getByText("Outline")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks[0]?.subtasks?.[0]?.description).toBe("Outline")
    expect(useTaskStore.getState().tasks[0]?.subtasks?.[0]?.estimatedDuration).toBe(45)

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true)
    fireEvent.click(within(assigned).getByRole("button", { name: "Delete" }))
    expect(confirm).toHaveBeenCalled()
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    confirm.mockRestore()
  })

  it("hides days left on the day lens and names the remaining-work estimate", () => {
    render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: /^Load: / }))
    expect(screen.queryByText("Days left")).not.toBeInTheDocument()
    expect(screen.getByText("Est hours of work remaining")).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Week" }))
    expect(screen.getByText("Days left")).toBeInTheDocument()
    expect(screen.getByText("Est hours of work remaining")).toBeInTheDocument()
  })

  it("shows 0% complete for an unfinished task, not a fraction of the day", () => {
    useTaskStore.getState().setTasks([
      {
        id: "cds",
        description: "Finish CDs",
        stage: "scheduled",
        createdAt: today,
        completed: false,
        status: "active",
        scheduledDate: today,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    render(<TodoPanel />)
    const row = screen.getByText("Finish CDs").closest(".todo-row")
    expect(row).toBeTruthy()
    const meter = within(row as HTMLElement).getByRole("meter")
    expect(meter).toHaveAttribute("aria-valuenow", "0")
    expect(within(meter).getByText("0%")).toBeInTheDocument()
  })

  it("keeps the row when the active lamp is toggled twice", () => {
    render(<TodoPanel />)
    const lamp = () => screen.getByRole("button", { name: "Active" })
    fireEvent.click(lamp())
    expect(screen.getByText("Finish slides")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks.find((task) => task.id === "todo-1")?.status).toBe("partial")
    fireEvent.click(lamp())
    expect(screen.getByText("Finish slides")).toBeInTheDocument()
    expect(useTaskStore.getState().tasks.find((task) => task.id === "todo-1")?.status).toBe("active")
  })

  it("shows time spent beside the minutes that count, on the row and in the lid", () => {
    const task = useTaskStore.getState().tasks[0]
    useTaskStore.getState().updateTask({ ...task, timeLogs: [{ id: "log-1", date: "2026-10-01", durationMinutes: 25 }] })
    render(<TodoPanel />)
    const row = screen.getByRole("button", { name: "Finish slides" }).closest(".todo-row") as HTMLElement
    expect(row.querySelector(".todo-cell-time")).toHaveTextContent("0h25/1h00")
    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    expect(screen.getByLabelText("Estimate, parts and time spent")).toHaveTextContent("25m · est 60")
  })

  it("picks a tier from a menu and folds the open card without a second title", () => {
    render(<TodoPanel />)
    pickOption(screen.getByLabelText("Tier"), "B")
    const updated = useTaskStore.getState().tasks.find((task) => task.id === "todo-1")
    expect(updated?.urgency).toBe(2)
    expect(updated?.importance).toBe(2)

    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    const row = screen.getByLabelText("Task name").closest(".todo-row") as HTMLElement
    expect(within(row).getByLabelText("Task name")).toHaveValue("Finish slides")
    expect(within(row).queryByText("Rename")).not.toBeInTheDocument()
    const estimate = within(row).getByRole("group", { name: "Estimate" })
    expect(estimate).not.toHaveTextContent("counts")
    expect(within(row).getByRole("group", { name: "Flags" })).toBeInTheDocument()
    expect(within(row).getByText("counts 60m")).toBeInTheDocument()

    fireEvent.click(within(row).getByRole("button", { name: "Flags" }))
    expect(within(row).queryByRole("button", { name: "Required" })).not.toBeInTheDocument()
    expect(getTodoPrefs().lidCollapsed.flags).toBe(true)
  })

  it("shows a controlled non-today day on the open list without paging", () => {
    const monday = new Date(2026, 5, 22, 12, 0, 0)
    useTaskStore.getState().setTasks([
      {
        id: "later",
        description: "Monday errand",
        stage: "scheduled",
        createdAt: monday,
        completed: false,
        scheduledDate: monday,
        lists: [],
        urgency: 3,
        importance: 3,
        estimatedDuration: 30,
        cognitiveLoad: 2,
        dependencies: [],
        context: "@work",
        entropy: 0.5,
        rewardValue: 1,
        allowPartialCompletion: false,
        minimumChunkSize: 15,
      },
    ])
    const setCurrentDate = vi.fn()
    render(<TodoPanel currentDate={monday} setCurrentDate={setCurrentDate} />)
    expect(screen.getByText("Monday errand")).toBeInTheDocument()
    expect(screen.getByText("Jun 22's Tasks")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Monday, Jun 22, 2026" })).toBeInTheDocument()
    expect(screen.queryByText("Undone")).not.toBeInTheDocument()
    expect(setCurrentDate).not.toHaveBeenCalled()
  })

  it("calls setCurrentDate with the previous calendar day", () => {
    const setCurrentDate = vi.fn()
    render(
      <TodoPanel currentDate={new Date(2026, 5, 20, 12, 0, 0)} setCurrentDate={setCurrentDate} />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }))
    expect(setCurrentDate).toHaveBeenCalledTimes(1)
    const next = setCurrentDate.mock.calls[0][0] as Date
    expect(next.getFullYear()).toBe(2026)
    expect(next.getMonth()).toBe(5)
    expect(next.getDate()).toBe(19)
  })

  it("pages week, month, and season without calling setCurrentDate", () => {
    const setCurrentDate = vi.fn()
    render(
      <TodoPanel currentDate={new Date(2026, 5, 20, 12, 0, 0)} setCurrentDate={setCurrentDate} />,
    )

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Week" }))
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("Jun 15–21")
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }))
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("Jun 8–14")

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Month" }))
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("June 2026")
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }))
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("May 2026")

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Season" }))
    expect(document.querySelector(".todo-period-nav span")).toHaveTextContent("Quarter 2026 Q2 (Summer)")
    fireEvent.click(screen.getByRole("button", { name: "Previous season" }))
    expect(document.querySelector(".todo-period-nav span")).toHaveTextContent("Quarter 2026 Q1 (Spring)")
    expect(setCurrentDate).not.toHaveBeenCalled()
  })

  it("sends Today on the day lens to the shared date and keeps Today on week local", () => {
    const setCurrentDate = vi.fn()
    render(
      <TodoPanel currentDate={new Date(2026, 5, 10, 12, 0, 0)} setCurrentDate={setCurrentDate} />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Today" }))
    expect(setCurrentDate).toHaveBeenCalledTimes(1)
    const next = setCurrentDate.mock.calls[0][0] as Date
    expect(next.getFullYear()).toBe(2026)
    expect(next.getMonth()).toBe(5)
    expect(next.getDate()).toBe(20)

    setCurrentDate.mockClear()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Week" }))
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("Jun 8–14")
    fireEvent.click(screen.getByRole("button", { name: "Today" }))
    expect(setCurrentDate).not.toHaveBeenCalled()
    expect(document.querySelector(".todo-period h3")).toHaveTextContent("Jun 15–21")
  })

  it("moves the day sheet when the shared date changes", () => {
    const setCurrentDate = vi.fn()
    const { rerender } = render(
      <TodoPanel currentDate={new Date(2026, 5, 18, 12, 0, 0)} setCurrentDate={setCurrentDate} />,
    )
    expect(screen.getByText("Jun 18's Tasks")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Thursday, Jun 18, 2026" })).toBeInTheDocument()
    rerender(<TodoPanel currentDate={new Date(2026, 5, 12, 12, 0, 0)} setCurrentDate={setCurrentDate} />)
    expect(screen.getByText("Jun 12's Tasks")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Friday, Jun 12, 2026" })).toBeInTheDocument()
  })

  it("keeps a paged season when the shared day moves, and a fresh mount follows it", () => {
    const setCurrentDate = vi.fn()
    const later = new Date(2026, 8, 15, 12, 0, 0)
    const { rerender, unmount } = render(
      <TodoPanel currentDate={new Date(2026, 5, 20, 12, 0, 0)} setCurrentDate={setCurrentDate} />,
    )
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Season" }))
    fireEvent.click(screen.getByRole("button", { name: "Previous season" }))
    expect(document.querySelector(".todo-period-nav span")).toHaveTextContent("Quarter 2026 Q1 (Spring)")

    rerender(<TodoPanel currentDate={later} setCurrentDate={setCurrentDate} />)
    expect(document.querySelector(".todo-period-nav span")).toHaveTextContent("Quarter 2026 Q1 (Spring)")
    expect(screen.queryByText("Quarter 2026 Q3 (Fall)")).not.toBeInTheDocument()
    expect(setCurrentDate).not.toHaveBeenCalled()

    unmount()
    render(<TodoPanel currentDate={later} setCurrentDate={setCurrentDate} />)
    const seasonTab = screen.getByRole("tab", { name: "Season" })
    if (seasonTab.getAttribute("data-state") !== "active") {
      fireEvent.mouseDown(seasonTab)
    }
    expect(document.querySelector(".todo-period-nav span")).toHaveTextContent("Quarter 2026 Q3 (Fall)")
  })

  it("shows the week's rites on Sunday and Monday, and the month's rites on the first and last day", () => {
    const sunday = new Date(2026, 9, 11, 12, 0, 0)
    const { rerender } = render(<TodoPanel currentDate={sunday} setCurrentDate={vi.fn()} />)
    const assigned = () => screen.getByRole("region", { name: "Tasks" })
    expect(within(assigned()).getByText("End of week ritual")).toBeInTheDocument()
    expect(within(assigned()).queryByText("Start of week ritual")).not.toBeInTheDocument()
    expect(within(assigned()).getByText("Morning ritual")).toBeInTheDocument()
    expect(within(assigned()).getByText("Night ritual")).toBeInTheDocument()

    const monday = new Date(2026, 9, 12, 12, 0, 0)
    rerender(<TodoPanel currentDate={monday} setCurrentDate={vi.fn()} />)
    expect(within(assigned()).getByText("Start of week ritual")).toBeInTheDocument()
    expect(within(assigned()).queryByText("End of week ritual")).not.toBeInTheDocument()

    rerender(<TodoPanel currentDate={new Date(2026, 9, 1, 12)} setCurrentDate={vi.fn()} />)
    expect(within(assigned()).getByText("Start of month ritual")).toBeInTheDocument()
    expect(within(assigned()).getByText("Start of season ritual")).toBeInTheDocument()
    expect(within(assigned()).queryByText("End of month ritual")).not.toBeInTheDocument()

    rerender(<TodoPanel currentDate={new Date(2026, 9, 31, 12)} setCurrentDate={vi.fn()} />)
    expect(within(assigned()).getByText("End of month ritual")).toBeInTheDocument()
    expect(within(assigned()).queryByText("Start of month ritual")).not.toBeInTheDocument()

    rerender(<TodoPanel currentDate={new Date(2026, 9, 10, 12)} setCurrentDate={vi.fn()} />)
    expect(within(assigned()).getByText("Star Lord ritual · New moon")).toBeInTheDocument()
    expect(within(assigned()).queryByText("End of week ritual")).not.toBeInTheDocument()

    const row = screen.getByText("Star Lord ritual · New moon").closest(".todo-row") as HTMLElement
    fireEvent.click(within(row).getByRole("button", { name: "Open" }))
    expect(screen.getByRole("dialog")).toHaveAttribute("data-ui-name", "Star Lord Report")
  })

  it("adds a season task on this month while the season is current", () => {
    render(<TodoPanel />)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Season" }))
    fireEvent.click(screen.getByRole("button", { name: "+ Add task ▾" }))
    fireEvent.change(screen.getByPlaceholderText("Task description"), { target: { value: "Season goal" } })
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add Task" }))
    const added = useTaskStore.getState().tasks.find((t) => t.description === "Season goal")
    expect(added?.scheduledMonth).toBe("2026-06")
  })

  it("drops a deleted morning priority instead of showing its id", () => {
    useReviewsStore.getState().saveMorningReview("2026-06-20", { priorityTaskIds: ["gone-id", "todo-1"] })
    render(<TodoPanel />)
    const strip = document.querySelector(".todo-morning-priorities") as HTMLElement
    expect(within(strip).getByRole("button", { name: "Finish slides" })).toBeInTheDocument()
    expect(within(strip).queryByText("gone-id")).not.toBeInTheDocument()
  })

  it("clears the task search when the lens changes", () => {
    render(<TodoPanel />)
    fireEvent.change(screen.getByLabelText("Search all tasks"), { target: { value: "nope" } })
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Week" }))
    expect(screen.getByLabelText("Search all tasks")).toHaveValue("")
  })

  it("still completes a task when the panel unmounts mid-flock", () => {
    const { unmount } = render(<TodoPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Finish slides" }))
    screen.getByTitle("Mark complete").click()
    expect(useTaskStore.getState().tasks.find((t) => t.id === "todo-1")?.completed).toBe(false)
    unmount()
    expect(useTaskStore.getState().tasks.find((t) => t.id === "todo-1")?.completed).toBe(true)
  })
})
