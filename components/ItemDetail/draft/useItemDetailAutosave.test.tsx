/**
 * Autosave: a draft edit reaches the task store after the idle timer, keeps
 * undo, and waits while the unsaved prompt is open.
 */
import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { resetItemActivity } from "@/lib/item-activity"
import { useTaskStore } from "@/lib/task-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useItemDetailDraft, type ItemDetailDraft } from "@/components/ItemDetail/draft/useItemDetailDraft"
import { ITEM_DETAIL_AUTOSAVE_MS, useItemDetailAutosave } from "@/components/ItemDetail/draft/useItemDetailAutosave"

let api: ItemDetailDraft | null = null

function Harness({ paused = false }: { paused?: boolean }) {
  const draft = useItemDetailDraft("task-a")
  api = draft
  useItemDetailAutosave(draft, { enabled: Boolean(draft.task), paused })
  return null
}

const stored = () => useTaskStore.getState().tasks.find((t) => t.id === "task-a")

describe("useItemDetailAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetLocalStorage()
    resetItemActivity()
    useItemTypeStore.getState().resetTypes()
    useTaskStore.getState().clearAllData()
    useTaskStore.getState().addTask({
      id: "task-a",
      description: "Old title",
      type: "task",
      stage: "list",
      createdAt: new Date(),
      completed: false,
      lists: [],
      dependencies: [],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    api = null
  })

  it("saves an edit after the idle timer and keeps undo", () => {
    render(<Harness />)
    act(() => api!.setTask((prev) => (prev ? { ...prev, description: "New title" } : prev)))
    expect(stored()?.description).toBe("Old title")
    act(() => vi.advanceTimersByTime(ITEM_DETAIL_AUTOSAVE_MS))
    expect(stored()?.description).toBe("New title")
    expect(api!.isDraftDirty()).toBe(false)

    act(() => {
      api!.undo()
    })
    act(() => vi.advanceTimersByTime(ITEM_DETAIL_AUTOSAVE_MS))
    expect(stored()?.description).toBe("Old title")
  })

  it("saves keystrokes written through touchDraft", () => {
    render(<Harness />)
    act(() => api!.touchDraft({ description: "Typed" }))
    act(() => vi.advanceTimersByTime(ITEM_DETAIL_AUTOSAVE_MS))
    expect(stored()?.description).toBe("Typed")
  })

  it("waits while paused, then saves", () => {
    const view = render(<Harness paused />)
    act(() => api!.touchDraft({ description: "Held" }))
    act(() => vi.advanceTimersByTime(ITEM_DETAIL_AUTOSAVE_MS * 3))
    expect(stored()?.description).toBe("Old title")
    view.rerender(<Harness paused={false} />)
    act(() => vi.advanceTimersByTime(ITEM_DETAIL_AUTOSAVE_MS))
    expect(stored()?.description).toBe("Held")
  })
})
