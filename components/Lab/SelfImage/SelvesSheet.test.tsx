// @vitest-environment jsdom
/**
 * Selves and Mirror sheets — the Mirror is off by default and reads nothing until turned on. Demo fiction.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { claimFields } from "@/lib/self-image/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { useSelvesStore } from "@/lib/selves/store"
import { SelvesSheet } from "./SelvesSheet"

const NOW = new Date(2026, 11, 13, 12)

const told = claimFields({ text: "I want to make music every week", me: "spiritual", face: "told", kind: "wants", order: "said", by: "told", supportedBy: ["message:bim:m1"], seenFirst: "2026-11-01", seenLast: "2026-11-01" })
const items = [{ id: "music", title: "Music", type: CLAIM_TYPE_ID, ...told }]

function byDay(): Map<string, StreamRow[]> {
  const out = new Map<string, StreamRow[]>()
  for (let i = 0; i < 30; i++) {
    const d = new Date(2026, 11, 13 - i)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    out.set(day, [{ id: `b${i}`, address: `block:b${i}@${day}`, source: "block", order: "recorded", day, at: `${day}T09:00:00`, startMin: 540, endMin: 1080, text: "Work" }])
  }
  return out
}

beforeEach(() => useSelvesStore.setState(useSelvesStore.getInitialState(), true))

describe("SelvesSheet", () => {
  it("the Mirror is off by default: a switch, no lines, no weekly option", () => {
    render(<SelvesSheet items={items} byDay={byDay()} now={NOW} />)
    expect(screen.getByText("Selves")).toBeInTheDocument()
    expect(screen.getByLabelText("Mirror")).not.toBeChecked()
    expect(screen.queryByLabelText("Weekly")).toBeNull()
    expect(screen.queryByText(/Told, not lived/)).toBeNull()
    expect(screen.queryByText("Revise the aim")).toBeNull()
  })

  it("on, it shows each line with quotes and the three keys", () => {
    render(<SelvesSheet items={items} byDay={byDay()} now={NOW} />)
    fireEvent.click(screen.getByLabelText("Mirror"))
    expect(screen.getByLabelText("Weekly")).not.toBeChecked()
    expect(screen.getByText("Told, not lived")).toBeInTheDocument()
    expect(screen.getByText(/Lived: 0 days of 30 live days touch it/)).toBeInTheDocument()
    // The told want, and the lean of 30 days of one block label: one key row each.
    expect(screen.getByText("One-sided lean")).toBeInTheDocument()
    expect(screen.getAllByText("Revise the aim")).toHaveLength(2)
    expect(screen.getAllByText("Back the aim")).toHaveLength(2)
    fireEvent.click(screen.getAllByText("Not now")[0]!)
    expect(screen.queryByText("Told, not lived")).toBeNull()
  })
})
