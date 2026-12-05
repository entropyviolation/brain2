/**
 * Inbox helper: a card is a door, and its keys stay its own.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { resetAllStores } from "@/tests/test-utils"
import { useInboxHelperStore } from "@/lib/inbox-bimby/store"
import type { HelperSuggestion } from "@/lib/inbox-bimby/types"
import type { List, Task } from "@/lib/types"
import { InboxHelperDialog } from "./inbox-helper-dialog"

// The item detail is a separate room; the helper only has to hand it the id.
vi.mock("@/components/Home/use-item-detail-popup", () => ({
  useItemDetailPopup: () =>
    function OpenedItem({ taskId, open }: { taskId: string | null; open: boolean }) {
      return open && taskId ? <div data-testid="opened-item">{taskId}</div> : null
    },
}))

const idea = (id: string, title: string): Task =>
  ({
    id,
    title,
    description: title,
    stage: "inbox",
    createdAt: new Date("2026-12-04T12:00:00Z"),
    estimatedDuration: 1,
    cognitiveLoad: 1,
    urgency: 3,
    importance: 3,
    dependencies: [],
    context: "@inbox",
    entropy: 0.5,
    rewardValue: 5,
    completed: false,
    lists: [],
    allowPartialCompletion: false,
    minimumChunkSize: 15,
  }) as Task

const list: List = { id: "list-work", name: "Work", color: "#3366ff", description: "", createdAt: new Date() }

const suggestion = (taskId: string, title: string): HelperSuggestion => ({
  taskId,
  title,
  at: new Date().toISOString(),
  files: [{ listId: list.id, name: list.name, why: "Shares work.", sure: 0.9 }],
  matches: [],
  questions: [],
  by: "rules",
})

function renderDialog(overrides: Partial<Parameters<typeof InboxHelperDialog>[0]> = {}) {
  const a = {
    onFile: vi.fn(),
    onMerge: vi.fn(),
    onClarify: vi.fn(),
    onSplit: vi.fn(),
    onDone: vi.fn(),
  }
  const props = {
    open: true,
    onClose: vi.fn(),
    onMinimize: vi.fn(),
    targets: [idea("i1", "call the dentist")],
    tasks: [idea("i1", "call the dentist")],
    world: () => ({ tasks: [], lists: [list], types: [] }),
    onCommand: () => null,
    ...a,
    ...overrides,
  }
  render(<InboxHelperDialog {...props} />)
  return props
}

describe("Inbox helper card as a door", () => {
  beforeEach(() => {
    resetAllStores()
    const task = idea("i1", "call the dentist")
    useInboxHelperStore.setState({ suggestions: { i1: suggestion(task.id, task.title!) }, run: null })
  })

  it("opens the item detail from the card title", () => {
    renderDialog()
    fireEvent.click(screen.getByRole("button", { name: "Open call the dentist" }))
    expect(screen.getByTestId("opened-item")).toHaveTextContent("i1")
  })

  it("opens the item detail from the card's face", () => {
    renderDialog()
    fireEvent.click(document.querySelector(".ih-idea")!)
    expect(screen.getByTestId("opened-item")).toHaveTextContent("i1")
  })

  it("Enter opens the focused card from the glass", () => {
    renderDialog()
    fireEvent.keyDown(document.querySelector(".hh-log")!, { key: "Enter" })
    expect(screen.getByTestId("opened-item")).toHaveTextContent("i1")
  })

  it("Enter on Clarify is the Clarify key, not the item door", () => {
    renderDialog()
    fireEvent.keyDown(screen.getByRole("button", { name: /Clarify/ }), { key: "Enter" })
    expect(screen.queryByTestId("opened-item")).toBeNull()
  })

  it("the primary pick files and does not open the item", () => {
    const { onFile } = renderDialog()
    fireEvent.click(screen.getByRole("button", { name: /File to Work/ }))
    expect(onFile).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId("opened-item")).toBeNull()
  })

  it("Clarify is its own key and does not open the item", () => {
    const { onClarify } = renderDialog()
    fireEvent.click(screen.getByRole("button", { name: /Clarify/ }))
    expect(onClarify).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId("opened-item")).toBeNull()
  })

  it("the top corner is three icon keys", () => {
    const { onMinimize, onClose } = renderDialog()
    expect(screen.getByRole("button", { name: "Clear" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Minimize" }))
    expect(onMinimize).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Close Inbox helper" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
