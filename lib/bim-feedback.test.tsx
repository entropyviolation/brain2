import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { addComment, dropComment, toggleMark } from "./bim-feedback"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import type { BimLine } from "@/lib/ingest/bim-chat-line"
import { FeedbackBelow, FeedbackIcons } from "@/components/Bim/feedback-keys"

const T = new Date("2026-12-05T10:00:00Z")

describe("bim feedback (pure)", () => {
  it("sets a thumb, swaps it, and clears it on the same thumb", () => {
    const up = toggleMark(undefined, "up", T)
    expect(up).toEqual({ mark: "up", markedAt: T.toISOString() })
    expect(toggleMark(up, "down", T)?.mark).toBe("down")
    expect(toggleMark(up, "up", T)).toBeUndefined()
  })
  it("adds comments in order, ignores blanks, and drops one", () => {
    const a = addComment(undefined, "  getting confused by the word yesterday ", T)
    expect(a?.comments).toEqual([{ at: T.toISOString(), text: "getting confused by the word yesterday" }])
    expect(addComment(a, "   ", T)).toBe(a)
    expect(dropComment(a, T.toISOString())).toBeUndefined()
    const both = toggleMark(a, "down", T)
    expect(dropComment(both, T.toISOString())).toEqual({ mark: "down", markedAt: T.toISOString() })
  })
})

describe("feedback on a BIM chat reply", () => {
  const you: BimLine = { id: "y1", at: T.toISOString(), who: "you", text: "what did i do yesterday" }
  const bim: BimLine = { id: "b1", at: T.toISOString(), who: "bim", text: "Today you logged a walk.", status: "ok" }
  beforeEach(() => useBimChatStore.setState({ lines: [you, bim], past: [] }))
  const reply = () => useBimChatStore.getState().lines.find((l) => l.id === "b1")!

  it("marks only BIM's finished replies, and the mark is independent of any card decision", () => {
    useBimChatStore.getState().markLine("b1", "down")
    expect(reply().feedback?.mark).toBe("down")
    useBimChatStore.getState().markLine("y1", "up")
    expect(useBimChatStore.getState().lines[0]!.feedback).toBeUndefined()
    useBimChatStore.getState().markLine("b1", "down")
    expect(reply().feedback).toBeUndefined()
  })

  it("draws three icons on a reply and none on your line; a comment lands in a closed fold", () => {
    const { rerender } = render(<FeedbackIcons line={you} />)
    expect(screen.queryByRole("group", { name: "Rate this reply" })).toBeNull()
    rerender(
      <>
        <FeedbackIcons line={reply()} />
        <FeedbackBelow line={reply()} />
      </>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Good output" }))
    expect(reply().feedback?.mark).toBe("up")
    fireEvent.click(screen.getByRole("button", { name: "Add a feedback comment" }))
    rerender(
      <>
        <FeedbackIcons line={reply()} />
        <FeedbackBelow line={reply()} />
      </>,
    )
    fireEvent.change(screen.getByLabelText("Feedback comment"), { target: { value: "should say which day" } })
    fireEvent.click(screen.getByRole("button", { name: "save" }))
    expect(reply().feedback?.comments?.map((c) => c.text)).toEqual(["should say which day"])
    rerender(
      <>
        <FeedbackIcons line={reply()} />
        <FeedbackBelow line={reply()} />
      </>,
    )
    expect(screen.getByText("feedback comment (1)")).toBeTruthy()
    expect(reply().feedback?.mark).toBe("up")
  })
})
