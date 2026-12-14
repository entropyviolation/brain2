/**
 * Blind map sheet — lamps per Me and face, gaps in days, and what to ask or feed next. Demo fiction.
 */
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { claimFields } from "@/lib/self-image/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { BlindMapSheet } from "./BlindMapSheet"

const NOW = new Date(2026, 11, 13, 12)

const row = (day: string, source: StreamRow["source"]): StreamRow => ({ id: `${source}-${day}`, address: `message:bim:${day}`, source, order: "said", day, at: `${day}T10:00:00`, text: "line" })

describe("BlindMapSheet", () => {
  it("shows every root Me, the gaps per source, and candidates", () => {
    const f = claimFields({ text: "Saw Ada Lovelace 11 weeks in a row", me: "social:Ada Lovelace", face: "lived", kind: "relation", order: "counted", by: "derived", supportedBy: ["block:b1@2026-12-01", "message:bim:1", "activity:a1"], seenLast: "2026-12-12" })
    const items = [{ id: "c1", title: "Saw Ada", type: CLAIM_TYPE_ID, ...f }]
    const byDay = new Map<string, StreamRow[]>([
      ["2026-12-12", [row("2026-12-12", "chat")]],
      ["2026-12-13", [row("2026-12-13", "chat")]],
    ])
    render(<BlindMapSheet items={items} byDay={byDay} now={NOW} />)
    expect(screen.getByText("Blind map")).toBeInTheDocument()
    expect(screen.getByText("Material")).toBeInTheDocument()
    expect(screen.getByText("Social · Ada Lovelace")).toBeInTheDocument()
    expect(screen.getByText("Spiritual")).toBeInTheDocument()
    expect(screen.getAllByText(/^1 · \.\d\d · 3 src$/).length).toBeGreaterThan(0)
    expect(screen.getByText("Gaps in days")).toBeInTheDocument()
    expect(screen.getByText("What would you say about your money and things?")).toBeInTheDocument()
  })
})
