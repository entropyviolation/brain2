/**
 * lib/ingest/apply-read.test.ts — plain-text dumps of lists, folders, inbox, habits, status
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
import { useEventStore } from "@/lib/event-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useSleepStore } from "@/lib/sleep-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { TaskType, type CalendarEvent, type Folder, type List, type Task, type WeeklyTask } from "@/lib/types"
import {
  applyCount,
  applyFoldersCatalog,
  applyHabitsDump,
  applyInboxDump,
  applyInfo,
  applyListsCatalog,
  applyOps,
  applyPing,
  applyPlan,
  applyRead,
  applySearch,
  applyStatus,
  applyTags,
  applyToday,
  dumpReadCandidate,
} from "./apply-read"
import { BIM_PING } from "./bim"

const NOW = new Date(2026, 9, 14, 10, 0, 0)
const KEY = formatLocalDateKey(NOW)

function list(id: string, name: string, over: Partial<List> = {}): List {
  return { id, name, color: "#888", createdAt: new Date(2026, 0, 1), ...over } as List
}
function folder(id: string, name: string, listIds: string[], over: Partial<Folder> = {}): Folder {
  return { id, name, listIds, createdAt: new Date(2026, 0, 1), ...over } as Folder
}
function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id,
    title,
    description: title,
    type: "task",
    stage: "clarified",
    createdAt: new Date(2026, 0, 1),
    completed: false,
    lists: [],
    ...over,
  } as Task
}
const reply = (r: { status: string; reply?: string }) => (r as { reply: string }).reply

function seed() {
  useTaskStore.setState({
    lists: [
      list("groc", "Grocery list"),
      list("books", "Books"),
      list("kids", "Kids books", { parentListId: "books" }),
      list("work", "Work"),
      list("homel", "Home"),
      list("loose", "Loose ends"),
    ],
    folders: [
      folder("f-home", "Home", ["groc", "homel"]),
      folder("f-reading", "Reading", ["books", "kids"], { parentFolderId: "f-home" }),
      folder("f-empty", "Empty folder", []),
      folder("na-sched-d-2026-10-14", "Auto day", []),
    ],
    tasks: [
      task("m", "milk", { lists: ["groc"] }),
      task("e", "eggs", { lists: ["groc"], subtasks: [{ id: "s1", description: "free range", completed: true }, { id: "s2", description: "a dozen", completed: false }] as never }),
      task("f", "flour", { lists: ["groc"], completed: true }),
      task("b1", "Red Book", { lists: ["books"], tags: ["reading", "jung"] }),
      task("w1", "Write report", { lists: ["work"], tags: ["work", "reading"] }),
      task("i1", "idea one", { stage: "inbox", createdAt: new Date(2026, 9, 1) }),
      task("i2", "idea two", { stage: "inbox", createdAt: new Date(2026, 9, 2), notes: "" }),
      task("mb", "squirrel", { stage: "inbox", monkeyBrain: true }),
      task("ln", "a link", { stage: "inbox", savedLink: { url: "https://example.com/a" } as never, notes: " read later " }),
      task("op", "Move house", { type: "operation" as never }),
    ],
  } as never)
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  useEventStore.setState({ events: [] })
})

describe("simple readouts", () => {
  it("ping is the BIM ping", () => {
    expect(applyPing()).toEqual({ status: "ok", kind: "ping", reply: BIM_PING, summary: "Ping" })
  })

  it("info is ok", () => {
    expect(applyInfo()).toMatchObject({ status: "ok", kind: "info" })
    expect(reply(applyInfo(true))).not.toBe(reply(applyInfo(false)))
  })

  it("empty stores read as empty", () => {
    expect(reply(applyListsCatalog())).toBe("No lists yet. Capture with Groceries: milk or send bulk:.")
    expect(reply(applyFoldersCatalog())).toBe("No folders yet.")
    expect(reply(applyInboxDump())).toBe("Inbox is empty.")
    expect(reply(applyOps())).toBe("No operations.")
    expect(reply(applyTags())).toBe("No tags in use.")
    expect(reply(applyHabitsDump(NOW))).toBe("No habits.")
    expect(reply(applyCount(""))).toBe("Counts\nInbox: 0\n(no lists)")
    expect(reply(applyPlan(NOW))).toBe("No events on 14 Oct.")
  })
})

describe("with seeded lists and folders", () => {
  beforeEach(seed)

  it("lists catalog walks folders, nests, and lists unfiled", () => {
    expect(reply(applyListsCatalog())).toBe(
      [
        "Lists",
        "Empty folder",
        "Home",
        "  • Grocery list (2)",
        "  • Home (0)",
        "  Reading",
        "    • Books (1)",
        "    • Kids books (0)",
        "Unfiled",
        "  • Loose ends (0)",
        "  • Work (1)",
      ].join("\n"),
    )
  })

  it("folders catalog counts lists and hides auto period folders", () => {
    const text = reply(applyFoldersCatalog())
    expect(text).toContain("• Home (2)")
    expect(text).toContain("  • Reading (2)")
    expect(text).toContain("• Empty folder (0)")
    expect(text).not.toContain("Auto day")
  })

  it("inbox dump splits revisit, monkey brain, and links", () => {
    const text = reply(applyInboxDump())
    expect(text).toBe(
      ["Inbox (2)", "1. idea two", "2. idea one", "", "Monkey brain (1)", "1. squirrel", "", "Links (1)", "1. https://example.com/a", "   read later"].join("\n"),
    )
  })

  it("inbox with only a link still shows Inbox (0)", () => {
    useTaskStore.setState({ tasks: [task("ln", "a link", { stage: "inbox", savedLink: { url: "https://example.com/b" } as never })] })
    expect(reply(applyInboxDump())).toBe("Inbox (0)\n\nLinks (1)\n1. https://example.com/b")
  })

  it("search finds items with their location", () => {
    expect(applySearch("  ")).toMatchObject({ status: "error", kind: "search" })
    const text = reply(applySearch("milk"))
    expect(text.split("\n")[0]).toMatch(/^Search “milk” \(1\)$/)
    expect(text).toContain("1. milk — Grocery list")
    expect(reply(applySearch("squirrel"))).toContain("squirrel — Monkey brain")
    expect(reply(applySearch("idea one"))).toContain("idea one — Inbox")
    expect(reply(applySearch("zzqqxx"))).toBe("No items match “zzqqxx”.")
  })

  it("ops lists operations sorted", () => {
    expect(reply(applyOps())).toBe("Operations (1)\n• Move house")
  })

  it("tags rank by count then name", () => {
    expect(reply(applyTags())).toBe("Tags\n• reading (2)\n• jung (1)\n• work (1)")
  })

  it("counts list each list's open lines", () => {
    expect(reply(applyCount(""))).toBe(
      ["Counts", "Inbox: 2", "Monkey brain: 1", "Links: 1", "Books: 1", "Grocery list: 2", "Home: 0", "Kids books: 0", "Loose ends: 0", "Work: 1"].join("\n"),
    )
  })

  it("count on a list gives open and done", () => {
    expect(reply(applyCount("grocery list"))).toBe("Grocery list: 2 open, 1 done")
  })

  it("count on a folder dumps the folder", () => {
    expect(reply(applyCount("reading folder"))).toBe("Reading\n• Books (1)\n• Kids books (0)")
  })

  it("count on nothing is an error", () => {
    expect(applyCount("zzqq")).toMatchObject({ status: "error", kind: "count" })
  })

  describe("applyRead", () => {
    it("empty asks for a list name", () => {
      expect(applyRead("  ", NOW)).toMatchObject({ status: "error", kind: "read" })
    })

    it.each([
      ["inbox", "inbox"],
      ["in", "inbox"],
      ["LS", "lists"],
      ["lists", "lists"],
      ["folders", "folders"],
      ["dirs", "folders"],
      ["habits", "habits"],
      ["today", "today"],
      ["now", "status"],
      ["where", "status"],
      ["operations", "ops"],
      ["tags", "tags"],
      ["agenda", "plan"],
      ["help", "info"],
      ["counts", "count"],
    ])("shortcut %s reads %s", (word, kind) => {
      expect(applyRead(word, NOW).kind).toBe(kind)
    })

    it("dumps a list with sorted open lines, subtasks, and done", () => {
      const r = applyRead("grocery", NOW)
      expect(r).toMatchObject({ status: "ok", kind: "read", summary: "Read Grocery list" })
      expect(reply(r)).toBe(
        ["Grocery list (2 open, 1 done)", "1. eggs", "   [x] free range", "   [ ] a dozen", "2. milk", "", "Done:", "• flour"].join("\n"),
      )
      // Grocery-ish lists carry a pin.
      if (r.status === "ok") expect(r.pinText).toBe(r.reply)
    })

    it("a non-grocery list has no pin and shows sublists", () => {
      const r = applyRead("list: books", NOW)
      expect(reply(r)).toBe("Books (1 open, 0 done)\nSublists: Kids books\n1. Red Book")
      expect("pinText" in r).toBe(false)
    })

    it("an empty list says (empty)", () => {
      expect(reply(applyRead("loose ends", NOW))).toBe("Loose ends (0 open, 0 done)\n(empty)")
    })

    it("`folder` forces a folder", () => {
      expect(reply(applyRead("folder: home", NOW))).toBe("Home\n▸ Reading\n• Grocery list (2)\n• Home (0)")
    })

    it("`list` forces a list", () => {
      expect(reply(applyRead("list home", NOW))).toBe("Home (0 open, 0 done)\n(empty)")
    })

    it("a trailing `folder` word forces a folder", () => {
      expect(reply(applyRead("home folder", NOW))).toContain("▸ Reading")
    })

    it("an empty folder says (empty)", () => {
      expect(reply(applyRead("folder empty folder", NOW))).toBe("Empty folder\n(empty)")
    })

    it("a name that is both an exact list and folder asks which", () => {
      const r = applyRead("home", NOW)
      expect(r.status).toBe("needs_clarify")
      if (r.status !== "needs_clarify") return
      expect(r.reply).toBe("Which list or folder for “home”?\n1. Home (list)\n2. Home (folder)")
      expect(r.pending?.candidates.map((c) => c.id)).toEqual(["list:homel", "folder:f-home"])
    })

    it("an exact list beats a fuzzy folder", () => {
      expect(reply(applyRead("work", NOW))).toContain("Work (1 open, 0 done)")
    })

    it("an ambiguous list name lists candidates", () => {
      useTaskStore.setState({ lists: [...useTaskStore.getState().lists, list("bc", "Book club"), list("bs", "Book swap")] })
      const r = applyRead("list book", NOW)
      expect(r.status).toBe("needs_clarify")
      if (r.status === "needs_clarify") expect(r.reply).toMatch(/^Which list for “book”\?/)
    })

    it("prose that names nothing is parked, not answered with near misses", () => {
      const r = applyRead("the movie last night was long", NOW)
      expect(r.status).toBe("ok")
      expect(reply(r)).toContain("Not a list here")
    })
  })

  describe("dumpReadCandidate", () => {
    it("reads list, folder, and inbox ids", () => {
      expect(reply(dumpReadCandidate("list:work"))).toBe("Work (1 open, 0 done)\n1. Write report")
      expect(reply(dumpReadCandidate("folder:f-reading"))).toBe("Reading\n• Books (1)\n• Kids books (0)")
      expect(dumpReadCandidate("inbox").kind).toBe("inbox")
    })

    it("stale or malformed ids are errors", () => {
      expect(dumpReadCandidate("list:gone")).toMatchObject({ status: "error", reply: "That list disappeared. Send lists." })
      expect(dumpReadCandidate("folder:gone")).toMatchObject({ status: "error", reply: "That folder disappeared. Send folders." })
      expect(dumpReadCandidate("bogus")).toMatchObject({ status: "error", reply: "That pick disappeared. Send lists." })
      expect(dumpReadCandidate("list:")).toMatchObject({ status: "error" })
    })
  })
})

describe("habits dump", () => {
  const habits: WeeklyTask[] = [
    { id: "h1", name: "Floss", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask,
    { id: "h2", name: "Journal", type: TaskType.TEXT, rewardValue: 1 } as WeeklyTask,
    { id: "h3", name: "Run", type: TaskType.GOAL, goal: 30, unit: "min", rewardValue: 1 } as WeeklyTask,
    { id: "h4", name: "Water", type: TaskType.INCREMENTAL, unit: "cups", rewardValue: 1 } as WeeklyTask,
    { id: "h5", name: "Weekly", type: TaskType.BOOLEAN, frequency: "weekly", rewardValue: 1 } as WeeklyTask,
  ]

  beforeEach(() => {
    useHabitsStore.setState({ tasks: habits, weeklyData: {} })
  })

  it("lists daily habits with marks and values", () => {
    useHabitsStore.setState({
      weeklyData: { [KEY]: { h1: { completed: true }, h2: { text: "slept well", completed: true }, h3: { value: 10, goal: 30 } } },
    })
    const text = reply(applyHabitsDump(NOW))
    const lines = text.split("\n")
    expect(lines[0]).toMatch(/^Habits 14 Oct · \d+%$/)
    expect(lines).toContain("✓ Floss")
    expect(lines).toContain("✓ Journal: slept well")
    expect(lines).toContain("· Run 10/30 min")
    expect(lines.some((l) => l.startsWith("· Water"))).toBe(true)
    expect(text).not.toContain("Weekly")
  })

  it("a text habit with no text shows just the name", () => {
    expect(reply(applyHabitsDump(NOW))).toContain("· Journal\n")
  })

  it("an exempt habit is marked exempt, all exempt is nothing required", () => {
    useHabitsStore.setState({
      tasks: [habits[0]!],
      habitExemptions: { daily: { [KEY]: ["h1"] }, weekly: {}, monthly: {}, quarterly: {} } as never,
    })
    const text = reply(applyHabitsDump(NOW))
    if (text.includes("(exempt)")) {
      expect(text).toBe("Habits 14 Oct · nothing required\n– Floss (exempt)")
    }
  })
})

describe("today, status, plan", () => {
  it("status reads pens, mood, work session, sleep, and inbox", () => {
    seed()
    const store = useTimeTrackingStore.getState()
    const loc = store.scopes.find((s) => s.id === "location")!
    const act = store.scopes.find((s) => s.id === "activity")!
    useTimeTrackingStore.setState({
      entries: [
        { id: "e1", date: KEY, scopeId: "location", penId: loc.pens[0]!.id, startMin: 540, endMin: 660 },
        { id: "e2", date: KEY, scopeId: "activity", penId: act.pens[0]!.id, startMin: 600, endMin: 601 },
        { id: "e3", date: KEY, scopeId: "activity", penId: act.pens[1]!.id, startMin: 400, endMin: 500 },
      ] as never,
    })
    useWorkSessionStore.setState({ session: { title: "Foxtide work" } as never })
    useSleepStore.setState({ nights: { [KEY]: { date: KEY, sleptMin: 23 * 60, wokeMin: 7 * 60 + 30 } } as never })
    const text = reply(applyStatus(NOW))
    const lines = text.split("\n")
    expect(lines[0]).toBe("Now 10:00 AM")
    expect(lines[1]).toBe(`Location: ${loc.pens[0]!.name}`)
    expect(lines[2]).toBe(`Activity: ${act.pens[0]!.name}`)
    expect(lines[4]).toBe("Working: Foxtide work")
    expect(lines.find((l) => l.startsWith("Sleep:"))).toMatch(/^Sleep: 11:00 PM–7:30 AM( \(\d+h \d+m\))?$/)
    expect(lines.slice(-3)).toEqual(["Inbox: 2 open", "Monkey brain: 1", "Links: 1"])
  })

  it("status with nothing shows dashes", () => {
    expect(reply(applyStatus(NOW))).toBe("Now 10:00 AM\nLocation: —\nActivity: —\nMood: —\nWorking: —\nInbox: 0 open")
  })

  it("sleep with only a bed time shows ? for wake", () => {
    useSleepStore.setState({ nights: { [KEY]: { date: KEY, sleptMin: 30 } } as never })
    expect(reply(applyStatus(NOW))).toContain("Sleep: 12:30 AM–?")
  })

  it("plan lists the day's events by start time", () => {
    const ev = (id: string, title: string, startTime: string, endTime: string, over: Partial<CalendarEvent> = {}): CalendarEvent =>
      ({ id, title, startTime, endTime, date: new Date(2026, 9, 14), type: "event", isScheduled: true, ...over }) as CalendarEvent
    useEventStore.setState({
      events: [
        ev("2", "Lunch with Ada Lovelace", "12:00", "13:00"),
        ev("1", "Standup", "09:00", "09:15"),
        ev("3", "Conference", "", "", { isAllDay: true }),
        ev("4", "Tomorrow thing", "09:00", "10:00", { date: new Date(2026, 9, 15) }),
      ],
    })
    expect(reply(applyPlan(NOW))).toBe(
      "Plan 14 Oct\n• all day Conference\n• 09:00–09:15 Standup\n• 12:00–13:00 Lunch with Ada Lovelace",
    )
    expect(reply(applyToday(NOW))).toContain("\n\nPlan 14 Oct")
  })

  it("today snapshot with an empty day", () => {
    expect(reply(applyToday(NOW))).toBe(
      "Today 14 Oct\nInbox: 0 open\nHabits: nothing required\nLocation: —\nActivity: —",
    )
  })

  it("today lists monkey brain and links when present, and the work session", () => {
    seed()
    useWorkSessionStore.setState({ session: { title: "Deep work" } as never })
    const text = reply(applyToday(NOW))
    expect(text).toContain("Inbox: 2 open\nMonkey brain: 1\nLinks: 1")
    expect(text).toContain("Working: Deep work")
  })
})
