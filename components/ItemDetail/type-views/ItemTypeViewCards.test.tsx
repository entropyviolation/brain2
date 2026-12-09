import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import type { ItemTypeDefinition } from "@/lib/types"
import { ItemTypeViewCards } from "./ItemTypeViewCards"

const opType = { id: "operation", name: "Operation", pluralName: "Operations", itemLabel: "operation" } as ItemTypeDefinition

describe("ItemTypeViewCards door", () => {
  it("opens the operation on a click and edits the type on a double-click", () => {
    vi.useFakeTimers()
    const onOpen = vi.fn()
    const onEdit = vi.fn()
    render(
      <ItemTypeViewCards types={[opType]} activeId="operation" primaryId="operation" onSelect={() => {}} onEdit={onEdit} opensTypeIds={["operation"]} onOpen={onOpen} />,
    )
    const card = screen.getByTestId("type-card-open")
    fireEvent.click(card)
    act(() => void vi.runAllTimers())
    expect(onOpen).toHaveBeenCalledTimes(1)

    fireEvent.click(card)
    fireEvent.click(card)
    fireEvent.doubleClick(card)
    act(() => void vi.runAllTimers())
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledWith(opType)
    vi.useRealTimers()
  })

  it("is a plain nameplate without onOpen", () => {
    render(<ItemTypeViewCards types={[opType]} activeId="operation" primaryId="operation" onSelect={() => {}} onEdit={() => {}} opensTypeIds={["operation"]} />)
    expect(screen.queryByTestId("type-card-open")).toBeNull()
  })
})
