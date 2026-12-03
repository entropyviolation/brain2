/**
 * QuickAdd — fast inbox capture dialog.
 */
import { type ReactElement } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { putAttachment } from "@/lib/attachments"
import { PHOTO_ATTR } from "@/lib/photo-types"

vi.mock("@/lib/attachments", async () => {
  const actual = await vi.importActual<typeof import("@/lib/attachments")>("@/lib/attachments")
  return {
    ...actual,
    putAttachment: vi.fn(async (id: string) => `idb:${id}`),
  }
})
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import * as quickAddLog from "@/lib/quick-add-log"
import {
  QUICK_ADD_WROTE_MS,
  QuickAdd,
  QuickAddWroteHost,
  dismissQuickAddWrote,
} from "./quick-add"

function renderQuickAdd(ui: ReactElement = <QuickAdd />, wroteMs?: number) {
  return render(
    <>
      {ui}
      <QuickAddWroteHost wroteMs={wroteMs} />
    </>,
  )
}

describe("QuickAdd", () => {
  beforeEach(() => {
    resetLocalStorage()
    useTaskStore.getState().clearAllData()
    dismissQuickAddWrote()
  })

  it("renders the Quick Add trigger", () => {
    renderQuickAdd()
    expect(screen.getByRole("button", { name: /Quick Add/i })).toBeInTheDocument()
  })

  it("keeps the added confirmation at one minute by default", () => {
    expect(QUICK_ADD_WROTE_MS).toBe(60_000)
  })

  it("adds a captured idea to the inbox store", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "Buy more coffee filters")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const tasks = useTaskStore.getState().tasks
    expect(tasks).toHaveLength(1)
    expect(tasks[0].description).toBe("Buy more coffee filters")
    expect(tasks[0].stage).toBe("inbox")
    expect(tasks[0].captureOrigin).toEqual({ kind: "quick-add", detail: "Buy more coffee filters" })
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Inbox from Quick Add")
  })

  it("keeps the added confirmation after the dialog closes", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <>
        <QuickAdd open onOpenChange={onOpenChange} />
        <QuickAddWroteHost />
      </>,
    )
    await user.type(screen.getByLabelText("Idea"), "Survive close probe")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    rerender(
      <>
        <QuickAdd open={false} onOpenChange={onOpenChange} />
        <QuickAddWroteHost />
      </>,
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Inbox from Quick Add")
    expect(screen.getByRole("status")).toHaveClass("qa-wrote")
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument()
  })

  it("files a path capture onto a folder list when inbox is skipped", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    const idea = screen.getByLabelText("Idea")
    await user.type(
      idea,
      "next actions: eventually: go through and edit old three pages into a memoir or essay narrative; mine essays",
    )
    expect(screen.getByText(/eventually \(new list\)/i)).toBeInTheDocument()
    expect(screen.getByText(/next actions \(new folder\)/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add item/i }))

    const { tasks, lists, folders } = useTaskStore.getState()
    expect(tasks).toHaveLength(1)
    expect(tasks[0].stage).not.toBe("inbox")
    expect(tasks[0].description).toMatch(/go through and edit old three pages/)
    const list = lists.find((l) => l.id === tasks[0].lists?.[0])
    expect(list?.name.toLowerCase()).toBe("eventually")
    const folder = folders.find((f) => f.listIds.includes(list!.id))
    expect(folder?.name.toLowerCase()).toBe("next actions")
    expect(screen.getByRole("status")).toHaveTextContent(`Item added to ${list!.name} from Quick Add`)
  })

  it("files folder: all: item on the folder All Items chip, not a new list named all", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "next actions: all: buy milk")
    expect(screen.getByText("All Items")).toBeInTheDocument()
    expect(screen.queryByText(/all \(new list\)/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const { tasks, folders, lists } = useTaskStore.getState()
    const folder = folders.find((row) => row.name.toLowerCase() === "next actions")
    expect(tasks[0].description).toBe("buy milk")
    expect(tasks[0].lists).toEqual([`__all-items__${folder!.id}`])
    expect(lists.some((list) => list.name.toLowerCase() === "all" && !list.id.startsWith("__all-items__"))).toBe(false)
  })

  it("writes bulk lines through the same capture path when Bulk is on", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    const dialog = screen.getByRole("dialog", { name: /Add Idea/i })
    expect(screen.getByLabelText("Idea")).toBeInTheDocument()
    expect(dialog).not.toHaveTextContent("before 9/12")

    await user.click(screen.getByLabelText("Bulk"))
    expect(screen.getByLabelText("Tasks and Lists")).toHaveClass("hpp-bulk-box")
    expect(dialog).toHaveTextContent("before 9/12")
    expect(dialog).toHaveTextContent("folder: list:")

    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Tasks and Lists"), "Next Actions: Eventually:\nGo through old pages")
    await user.click(screen.getByRole("button", { name: /Add Tasks/i }))

    const { lists, folders, tasks } = useTaskStore.getState()
    const list = lists.find((l) => l.name.toLowerCase() === "eventually")
    expect(list).toBeTruthy()
    const folder = folders.find((f) => f.listIds.includes(list!.id))
    expect(folder?.name.toLowerCase()).toBe("next actions")
    expect(tasks[0].description).toBe("Go through old pages")
    expect(tasks[0].stage).not.toBe("inbox")
    expect(screen.getByRole("status")).toHaveTextContent(`Item added to ${list!.name} from Quick Add`)
  })

  it("prefills a multiline selection in Bulk", () => {
    renderQuickAdd(<QuickAdd open seed={"Groceries:\nMilk"} />)
    expect(screen.getByLabelText("Bulk")).toBeChecked()
    expect(screen.getByLabelText("Tasks and Lists")).toHaveValue("Groceries:\nMilk")
  })

  it("shows a brain2 chip and files the idea onto that list", async () => {
    useTaskStore.getState().addList({
      id: "list-brain2",
      name: "brain2",
      color: "#111",
      createdAt: new Date(),
    })
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "brain2: finish the report")
    expect(screen.getByText("brain2")).toBeInTheDocument()
    expect(screen.queryByText(/\(new list\)/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const task = useTaskStore.getState().tasks[0]
    expect(task.description).toBe("finish the report")
    expect(task.lists).toEqual(["list-brain2"])
    expect(task.stage).toBe("inbox")
  })

  it("keeps a detected day and clock in the title", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "go home tomorrow at 3pm")
    expect(screen.getByText("15:00")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const task = useTaskStore.getState().tasks[0]
    expect(task.description).toBe("go home tomorrow at 3pm")
    expect(task.scheduledTime).toBe("15:00")
    // A bare date is attached, not scheduled (lib/smart-parse.ts, 2026-10-20).
    expect(task.attachedDate).toBeInstanceOf(Date)
    expect(task.scheduledDate).toBeUndefined()
    expect(task.stage).toBe("inbox")
  })

  it("logs log: as a tracking log with a LOG mark, not a list or the inbox", async () => {
    useTimeTrackingStore.setState({ entries: [] })
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "log: left room")
    const logMark = screen.getByText("LOG", { selector: "[data-log-flag]" })
    expect(logMark.className).toMatch(/12315c/)
    expect(screen.queryByText(/log \(new list\)/i)).not.toBeInTheDocument()
    expect(screen.queryByText("left room")).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Send to Inbox for clarification/i)).toBeDisabled()
    expect(screen.getByText(/does not go to Inbox/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Log" }))

    const filed = useTaskStore.getState().tasks
    expect(filed).toHaveLength(1)
    expect(filed[0]?.type).toBe("log")
    expect(filed[0]?.lists).toContain("list-tracking-log")
    expect(filed[0]?.stage).not.toBe("inbox")
    expect(useTaskStore.getState().folders.some((folder) => folder.name === "Tracking")).toBe(true)
    const entry = useTimeTrackingStore.getState().entries.find((row) => row.title === "left room")
    expect(entry?.kind).toBe("instant")
    expect(entry?.scopeId).toBe("activity")
    expect(screen.getByRole("status")).toHaveTextContent("Item added to the tracking log from Quick Add")
  })

  it("stores a -p line as written and does not create a list", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "-p next actions: wash the dog at 3pm")
    expect(screen.getAllByText("Plain").length).toBeGreaterThan(1)
    expect(screen.queryByText(/\(new list\)/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/\(new folder\)/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const { tasks, lists } = useTaskStore.getState()
    expect(tasks).toHaveLength(1)
    expect(tasks[0].description).toBe("next actions: wash the dog at 3pm")
    expect(tasks[0].scheduledTime).toBeUndefined()
    expect(tasks[0].lists ?? []).toHaveLength(0)
    expect(lists.some((list) => list.name.toLowerCase() === "next actions")).toBe(false)
  })

  it("stores bulk lines as written when Plain is checked", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText("Bulk"))
    await user.click(screen.getByLabelText("Plain"))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Tasks and Lists"), "Next Actions: Eventually:\nGo through old pages at 3pm")
    await user.click(screen.getByRole("button", { name: /Add Tasks/i }))

    const { tasks, lists } = useTaskStore.getState()
    const titles = tasks.map((task) => task.description).sort()
    expect(titles).toEqual(["Go through old pages at 3pm", "Next Actions: Eventually:"])
    expect(tasks.every((task) => (task.lists ?? []).length === 0)).toBe(true)
    expect(tasks.every((task) => task.scheduledTime == null)).toBe(true)
    expect(lists.some((list) => list.name.toLowerCase() === "eventually")).toBe(false)
  })

  it("stores the line as written when Plain is checked", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText("Plain"))
    await user.type(screen.getByLabelText("Idea"), "next actions: wash the dog at 3pm")
    expect(screen.getByText(/Plain is on/i)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))

    const task = useTaskStore.getState().tasks[0]
    expect(task.description).toBe("next actions: wash the dog at 3pm")
    expect(task.scheduledTime).toBeUndefined()
    expect(task.lists ?? []).toHaveLength(0)
  })

  it("names All Items, with the folder, when the write skips Inbox", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Idea"), "next actions: all: buy milk")
    await user.click(screen.getByRole("button", { name: /Add item/i }))

    const folder = useTaskStore.getState().folders.find((row) => row.name.toLowerCase() === "next actions")
    expect(screen.getByRole("status")).toHaveTextContent(`Item added to ${folder!.name} All Items from Quick Add`)
    expect(screen.getByRole("status")).toHaveClass("qa-wrote")
  })

  it("names Monkey brain when the line is a monkey-brain dump", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "wash the dog -mb")
    await user.click(screen.getByRole("button", { name: /Add to Monkey brain/i }))

    expect(useTaskStore.getState().tasks[0].monkeyBrain).toBe(true)
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Monkey brain from Quick Add")
  })

  it("counts a bulk write that shares one destination", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText("Bulk"))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Tasks and Lists"), "Errands:\nBuy stamps\nMail the letter")
    await user.click(screen.getByRole("button", { name: /Add Tasks/i }))

    expect(useTaskStore.getState().tasks).toHaveLength(2)
    expect(screen.getByRole("status")).toHaveTextContent("2 items added to Errands from Quick Add")
  })

  it("counts a bulk write that lands in more than one place", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText("Bulk"))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Tasks and Lists"), "Groceries:\nMilk\nErrands:\nWalk")
    await user.click(screen.getByRole("button", { name: /Add Tasks/i }))

    expect(screen.getByRole("status")).toHaveTextContent("2 items added from Quick Add")
  })

  it("does not confirm an empty submit or a bulk write of nothing", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    expect(screen.queryByRole("status")).not.toBeInTheDocument()

    await user.click(screen.getByLabelText("Bulk"))
    await user.type(screen.getByLabelText("Tasks and Lists"), "Groceries:")
    await user.click(screen.getByRole("button", { name: /Add Tasks/i }))
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("keeps the dialog open and stays quiet when the log write errors", async () => {
    useTimeTrackingStore.setState({ entries: [] })
    const spy = vi.spyOn(quickAddLog, "applyQuickAddLog").mockReturnValue({
      status: "error",
      kind: "event-log",
      reply: "Log what?",
    })
    const user = userEvent.setup()
    try {
      renderQuickAdd()
      await user.click(screen.getByRole("button", { name: /Quick Add/i }))
      await user.type(screen.getByLabelText("Idea"), "log: left room")
      await user.click(screen.getByRole("button", { name: "Log" }))

      expect(screen.getByRole("dialog", { name: /Add Idea/i })).toBeInTheDocument()
      expect(screen.queryByRole("status")).not.toBeInTheDocument()
      expect(useTimeTrackingStore.getState().entries).toHaveLength(0)
    } finally {
      spy.mockRestore()
    }
  })

  it("dismisses the confirmation from the flag and from its close control", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "Buy more coffee filters")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    await user.click(screen.getByRole("status"))
    expect(screen.queryByRole("status")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "Buy filters again")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("replaces the previous confirmation when another write succeeds", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "Buy more coffee filters")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Inbox from Quick Add")

    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.click(screen.getByLabelText(/Send to Inbox for clarification/i))
    await user.type(screen.getByLabelText("Idea"), "errands: mail the letter")
    await user.click(screen.getByRole("button", { name: /Add item/i }))

    expect(screen.getAllByRole("status")).toHaveLength(1)
    expect(screen.getByRole("status")).toHaveTextContent("Item added to errands from Quick Add")
  })

  it("hides the confirmation after the configured wait (default one minute)", async () => {
    const user = userEvent.setup()
    renderQuickAdd(<QuickAdd />, 30)
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    await user.type(screen.getByLabelText("Idea"), "Probe flag")
    await user.click(screen.getByRole("button", { name: /Add to Inbox/i }))
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Inbox from Quick Add")
    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument()
    })
  })

  function dropOnDialog(list: File[]) {
    const dialog = screen.getByRole("dialog", { name: /Add Idea/i })
    fireEvent.dragOver(dialog, { dataTransfer: { types: ["Files"], files: list } })
    fireEvent.drop(dialog, { dataTransfer: { types: ["Files"], files: list } })
  }

  it("drops a photo onto Add Idea and stores the name, note, and Photo type", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    const dialog = screen.getByRole("dialog", { name: /Add Idea/i })
    fireEvent.dragOver(dialog, { dataTransfer: { types: ["Files"], files: [] } })
    expect(screen.getByText("Drop to add")).toBeInTheDocument()

    dropOnDialog([new File(["img"], "evening_shore.jpg", { type: "image/jpeg" })])
    expect(screen.queryByText("Drop to add")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Name")).toHaveValue("evening shore")
    expect(screen.getByLabelText("Type")).toHaveValue("photo")
    expect(screen.getByRole("button", { name: "Add Photo to Inbox" })).toBeInTheDocument()

    await user.clear(screen.getByLabelText("Name"))
    await user.type(screen.getByLabelText("Name"), "The shore")
    await user.type(screen.getByLabelText("Note"), "evening")
    await user.click(screen.getByRole("button", { name: "Add Photo to Inbox" }))

    const tasks = useTaskStore.getState().tasks
    expect(tasks).toHaveLength(1)
    expect(tasks[0].description).toBe("The shore")
    expect(tasks[0].notes).toBe("evening")
    expect(tasks[0].type).toBe("photo")
    expect(tasks[0].stage).toBe("inbox")
    expect(String(tasks[0].attributes?.[PHOTO_ATTR.image])).toMatch(/^idb:/)
    expect(screen.getByRole("status")).toHaveTextContent("Item added to Inbox from Quick Add")
  })

  it("stores a PDF as a Document and any other file as a File, and keeps a typed idea too", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    dropOnDialog([
      new File(["%PDF"], "paper.pdf", { type: "application/pdf" }),
      new File(["z"], "tape.zip", { type: "application/zip" }),
    ])
    const types = screen.getAllByLabelText("Type")
    expect(types[0]).toHaveValue("pdf")
    expect(types[1]).toHaveValue("file")
    expect(screen.getByRole("button", { name: "Add 2 to Inbox" })).toBeInTheDocument()

    await user.selectOptions(types[0], "file")
    await user.type(screen.getByLabelText("Idea"), "errands: mail the letter")
    await user.click(screen.getByRole("button", { name: "Add to Inbox" }))

    const { tasks, lists } = useTaskStore.getState()
    expect(tasks).toHaveLength(3)
    const letter = tasks.find((task) => task.description === "mail the letter")
    const paper = tasks.find((task) => task.description === "paper")
    const tape = tasks.find((task) => task.description === "tape")
    expect(paper?.type).toBe("item")
    expect(paper?.resources?.[0].name).toBe("paper.pdf")
    expect(tape?.type).toBe("item")
    expect(tape?.resources?.[0].name).toBe("tape.zip")
    const list = lists.find((row) => row.name.toLowerCase() === "errands")
    expect(letter?.lists).toEqual([list!.id])
    expect(paper?.lists).toEqual([list!.id])
    expect(tape?.lists).toEqual([list!.id])
  })

  it("removes a staged file and can choose one from the file key", async () => {
    const user = userEvent.setup()
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    dropOnDialog([new File(["img"], "shore.jpg", { type: "image/jpeg" })])
    await user.click(screen.getByRole("button", { name: "Remove" }))
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument()

    const chosen = new File(["# hi"], "notes.md", { type: "text/markdown" })
    await user.upload(screen.getByLabelText("Choose file"), chosen)
    expect(screen.getByLabelText("Type")).toHaveValue("document")
    await user.click(screen.getByRole("button", { name: "Add Document to Inbox" }))
    expect(useTaskStore.getState().tasks[0].type).toBe("document")
  })

  it("keeps the window open when the file cannot be stored", async () => {
    const user = userEvent.setup()
    vi.mocked(putAttachment).mockRejectedValueOnce(new Error("full"))
    renderQuickAdd()
    await user.click(screen.getByRole("button", { name: /Quick Add/i }))
    dropOnDialog([new File(["z"], "tape.zip", { type: "application/zip" })])
    await user.click(screen.getByRole("button", { name: "Add File to Inbox" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not store that file. Nothing was added.")
    expect(screen.getByRole("dialog", { name: /Add Idea/i })).toBeInTheDocument()
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
})
