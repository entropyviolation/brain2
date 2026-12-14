/**
 * Charge sheet — off by default, then the charged Thread with its counts and sentence. Demo fiction.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useChargeStore } from "@/lib/charge/store"
import type { StreamChatLine, StreamRow } from "@/lib/stream/stream"
import { ChargeSheet } from "./ChargeSheet"

let n = 0
const said = (day: string, text: string): StreamRow => ({ id: `c${++n}`, address: `message:bim:c${n}`, source: "chat", order: "said", day, at: `${day}T10:00:00`, text })
const edit = (day: string, itemId: string): StreamRow => ({ id: `a${++n}`, address: `activity:a${n}`, source: "activity", order: "recorded", day, at: `${day}T12:00:00`, text: "Due date — Dec 1 → Dec 8", kind: "edited", itemIds: [itemId] })

const items = [
  { id: "t-passport", title: "Renew the passport", type: "task" },
  { id: "t-dentist", title: "Book dentist visit", type: "task" },
  { id: "t-bike", title: "Fix bike chain", type: "task" },
  { id: "t-ferns", title: "Water the ferns", type: "task" },
  { id: "t-library", title: "Return library books", type: "task" },
]

function byDay(): Map<string, StreamRow[]> {
  const rows = [
    said("2026-11-02", "need to renew the passport"),
    said("2026-11-09", "need to renew the passport"),
    ...["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"].map((d) => edit(d, "t-passport")),
    edit("2026-11-05", "t-dentist"),
    edit("2026-11-20", "t-bike"),
    edit("2026-11-25", "t-ferns"),
    edit("2026-12-02", "t-library"),
  ]
  const out = new Map<string, StreamRow[]>()
  for (const r of rows) out.set(r.day, [...(out.get(r.day) ?? []), r])
  return out
}

const chat: StreamChatLine[] = [{ id: "q1", at: "2026-11-10T09:00:00", who: "bim", text: "Did you renew the passport yet?" }]

describe("ChargeSheet", () => {
  beforeEach(() => useChargeStore.setState({ on: false }))

  it("counts nothing while off", () => {
    render(<ChargeSheet items={items} byDay={byDay()} loops={[]} side={{ chat }} />)
    expect(screen.getByText(/Off\. Nothing is counted/)).toBeInTheDocument()
  })

  it("lists the charged Thread with its counts and counted sentence when on", () => {
    render(<ChargeSheet items={items} byDay={byDay()} loops={[]} side={{ chat }} />)
    act(() => useChargeStore.setState({ on: true }))
    expect(screen.getByText("1 charged of 5 Threads")).toBeInTheDocument()
    expect(screen.getByText("Renew the passport")).toBeInTheDocument()
    expect(screen.getByText(/^Came up on 5 days since Nov 2, done 0; skipped 1 question about it/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Your word" })).toBeInTheDocument()
  })

  it("shows a Thread's charge term by term from its Math key", () => {
    render(<ChargeSheet items={items} byDay={byDay()} loops={[]} side={{ chat }} />)
    act(() => useChargeStore.setState({ on: true }))
    fireEvent.click(screen.getAllByRole("button", { name: "Math" })[0]!)
    expect(screen.getByLabelText("Charge math")).toBeInTheDocument()
    expect(screen.getByText(/charge = Σ term/)).toBeInTheDocument()
    expect(screen.getByText("Charged")).toBeInTheDocument()
  })
})
