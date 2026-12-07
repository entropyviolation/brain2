/**
 * lib/ingest/apply-quicklists.test.ts — /quicklists menu and numbered pulls
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const mem = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { TaskType, type Folder, type List, type Task, type WeeklyTask } from "@/lib/types"
import { useIngestStore } from "./ingest-store"
import { applyQuicklists } from "./apply-quicklists"

const NOW = new Date(2026, 9, 14, 10, 0, 0) // Wednesday
const KEY = formatLocalDateKey(NOW)

const list = (id: string, name: string): List => ({ id, name, color: "#888", createdAt: new Date(2026, 0, 1) }) as List
const folder = (id: string, name: string, listIds: string[]): Folder => ({ id, name, listIds, createdAt: new Date(2026, 0, 1) }) as Folder
function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return { id, title, description: title, type: "task", stage: "clarified", createdAt: new Date(2026, 0, 1), completed: false, lists: [], ...over } as Task
}
const replyOf = (r: { status: string }) => (r as unknown as { reply: string }).reply
const menuLine = (n: number) => replyOf(applyQuicklists("", NOW)).split("\n")[n]

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  useIngestStore.setState({ groceryListId: null })
})

describe("applyQuicklists input", () => {
  it("empty shows the eight-slot menu", () => {
    const r = applyQuicklists("  ", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "quicklists", summary: "Quick lists" })
    expect(replyOf(r)).toBe(
      [
        "Quick lists",
        "1. To do today (0)",
        "2. To do this week (0)",
        "3. To do this month (0)",
        "4. Next actions (0)",
        "5. Grocery list (0)",
        "6. Shopping list (0)",
        "7. ISO (0)",
        "8. Undone habits (0)",
        "Send a number to open one.",
      ].join("\n"),
    )
  })

  it.each(["grocery list", "5a", "-1", "1.5"])("%s is not a slot", (raw) => {
    expect(applyQuicklists(raw, NOW)).toMatchObject({ status: "error", reply: "Send /quicklists, or a number from that menu." })
  })

  it.each(["0", "9", "100"])("%s is out of range", (raw) => {
    expect(applyQuicklists(raw, NOW)).toMatchObject({ status: "error", reply: "Quick lists are 1–8. Send /quicklists for the menu." })
  })

  it("leading zeros still read as the number", () => {
    expect(applyQuicklists("01", NOW)).toMatchObject({ status: "ok", summary: "To do today" })
  })
})

describe("task slots", () => {
  beforeEach(() => {
    useTaskStore.setState({
      tasks: [
        task("today", "Call Ada Lovelace", { scheduledDate: new Date(2026, 9, 14) }),
        task("due", "Return book", { deadline: new Date(2026, 9, 14, 17) } as never),
        task("later-week", "Water plants", { scheduledDate: new Date(2026, 9, 16) }),
        task("later-month", "Pay rent", { scheduledDate: new Date(2026, 9, 30) }),
        task("next-month", "Dentist", { scheduledDate: new Date(2026, 10, 3) }),
        task("done", "Done today", { scheduledDate: new Date(2026, 9, 14), completed: true }),
        task("hidden", "Hidden today", { scheduledDate: new Date(2026, 9, 14), hiddenFromTodo: true }),
      ],
    } as never)
  })

  it("counts today, week, and month", () => {
    expect(menuLine(1)).toBe("1. To do today (2)")
    expect(menuLine(2)).toBe("2. To do this week (3)")
    expect(menuLine(3)).toBe("3. To do this month (4)")
  })

  it("slot 1 dumps today's open items numbered", () => {
    const r = applyQuicklists("1", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "quicklists", summary: "To do today" })
    expect(replyOf(r)).toBe("To do today\n1. Call Ada Lovelace\n2. Return book")
  })

  it("an empty slot says Nothing open", () => {
    useTaskStore.setState({ tasks: [] })
    expect(replyOf(applyQuicklists("2", NOW))).toBe("To do this week\nNothing open.")
  })
})

describe("next actions slot", () => {
  it("counts open items on a Next Actions list", () => {
    useTaskStore.setState({
      lists: [list("na", "General")],
      folders: [folder("f-na", "Next Actions", ["na"])],
      tasks: [task("a", "Sharpen pencils", { lists: ["na"] }), task("b", "Old", { lists: ["na"], completed: true })],
    } as never)
    expect(menuLine(4)).toBe("4. Next actions (1)")
    expect(replyOf(applyQuicklists("4", NOW))).toBe("Next actions\n1. Sharpen pencils")
  })
})

describe("list slots", () => {
  it("5 dumps the live grocery list", () => {
    useTaskStore.setState({
      lists: [list("g", "Groceries")],
      tasks: [task("m", "milk", { lists: ["g"] })],
    } as never)
    expect(menuLine(5)).toBe("5. Grocery · Groceries (1)")
    const r = applyQuicklists("5", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "quicklists", summary: "Grocery · Groceries" })
    expect(replyOf(r)).toBe("Groceries (1 open, 0 done)\n1. milk")
  })

  it("5 with no grocery list says how to start one", () => {
    expect(replyOf(applyQuicklists("5", NOW))).toBe("No grocery list yet. Text groc milk to start one.")
  })

  it("6 picks a shopping list that is not the grocery list", () => {
    useTaskStore.setState({ lists: [list("g", "Grocery list"), list("s", "Holiday shopping")] } as never)
    expect(menuLine(6)).toBe("6. Shopping · Holiday shopping (0)")
  })

  it("6 falls back to another grocery-scored list when shopping is the live list", () => {
    useTaskStore.setState({ lists: [list("s", "Shopping"), list("c", "Costco groceries"), list("b", "Books")] } as never)
    useIngestStore.setState({ groceryListId: "s" })
    expect(menuLine(6)).toBe("6. Costco groceries (shopping list is the live grocery list) (0)")
  })

  it("6 falls back to the list named needed, then any other list", () => {
    useTaskStore.setState({ lists: [list("g", "Grocery list"), list("b", "Books"), list("n", "Needed")] } as never)
    expect(menuLine(6)).toBe("6. Needed (shopping list is the live grocery list) (0)")
    useTaskStore.setState({ lists: [list("g", "Grocery list"), list("b", "Books")] } as never)
    expect(menuLine(6)).toBe("6. Books (shopping list is the live grocery list) (0)")
  })

  it("6 with only the grocery list says so", () => {
    useTaskStore.setState({ lists: [list("g", "Grocery list")] } as never)
    expect(menuLine(6)).toBe("6. Shopping list (0)")
    expect(replyOf(applyQuicklists("6", NOW))).toBe("No other list to show beside the live grocery list.")
  })

  it("7 reads the list named ISO, case-insensitive", () => {
    useTaskStore.setState({ lists: [list("i", " iso ")], tasks: [task("x", "vintage lamp", { lists: ["i"] })] } as never)
    expect(menuLine(7)).toBe("7. ISO ·  iso  (1)")
    expect(replyOf(applyQuicklists("7", NOW))).toContain("1. vintage lamp")
  })

  it("7 with no ISO list", () => {
    expect(replyOf(applyQuicklists("7", NOW))).toBe("No list named ISO.")
  })
})

describe("habits slot", () => {
  const h = (id: string, name: string, over: Partial<WeeklyTask> = {}): WeeklyTask =>
    ({ id, name, type: TaskType.BOOLEAN, rewardValue: 1, ...over }) as WeeklyTask

  it("lists daily habits not yet met", () => {
    useHabitsStore.setState({
      tasks: [h("a", "Floss"), h("b", "Stretch"), h("c", "Weekly review", { frequency: "weekly" })],
      weeklyData: { [KEY]: { b: { completed: true } } },
    })
    expect(menuLine(8)).toBe("8. Undone habits (1)")
    expect(replyOf(applyQuicklists("8", NOW))).toBe("Undone habits\n1. Floss")
  })

  it("all done says Nothing undone", () => {
    expect(replyOf(applyQuicklists("8", NOW))).toBe("Undone habits\nNothing undone.")
  })
})
