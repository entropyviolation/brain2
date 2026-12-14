/**
 * components/Home/Tracking/entry-dialog/call-block-note.test.tsx — A call block opens its transcript
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { readCallFocus } from "@/lib/ambient/transcript-nav"
import { APP_NAV_KEYS } from "@/lib/app-navigation"
import type { TimeEntry } from "@/lib/time-entries"
import { CallBlockNote } from "./call-block-note"

const block: TimeEntry = {
  id: "ps-calls-a-b-act-600",
  date: "2026-12-13",
  scopeId: "activity",
  penId: "act-phone-call",
  startMin: 600,
  endMin: 630,
  generatedBy: { kind: "phone-sync", id: "calls:A:activity" },
}

describe("CallBlockNote", () => {
  it("shows nothing on a block that is not a call", () => {
    const { container } = render(<CallBlockNote entry={{ ...block, generatedBy: undefined }} />)
    expect(container.textContent).toBe("")
  })

  it("closes the dialog and opens Data → Transcripts → Phone calls on this call", () => {
    const onOpen = vi.fn()
    render(<CallBlockNote entry={block} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole("button", { name: "Open transcript" }))
    expect(onOpen).toHaveBeenCalled()
    const day = new Date(2026, 11, 13).getTime()
    expect(readCallFocus()).toEqual({ from: day + 600 * 60_000, to: day + 630 * 60_000 })
    expect(window.localStorage.getItem(APP_NAV_KEYS.analyticsTab) ?? "").toContain("call-transcripts")
  })
})
