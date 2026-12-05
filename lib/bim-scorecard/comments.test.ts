import { describe, expect, it } from "vitest"
import { commentCounts, commentsFor, isComment, newComment } from "./comments"

const line = { text: "add miso to the grocery list", file: "bim-test-sets/a.jsonl" }

describe("test line comments", () => {
  it("makes a comment on a part of the line, and none from an empty body", () => {
    const c = newComment(line, "expected", "  lane should be kitchen ", "2026-12-05T10:00:00.000Z")
    expect(c).toMatchObject({ line: line.text, file: line.file, on: "expected", body: "lane should be kitchen" })
    expect(isComment(c)).toBe(true)
    expect(newComment(line, "reply", "   ", "2026-12-05T10:00:00.000Z")).toBeNull()
  })
  it("finds a line's comments oldest first and counts them per line", () => {
    const a = newComment(line, "general", "second", "2026-12-05T11:00:00.000Z")!
    const b = newComment(line, "line", "first", "2026-12-05T10:00:00.000Z")!
    const other = newComment({ text: "g milk", file: "x" }, "reply", "x", "2026-12-05T09:00:00.000Z")!
    expect(commentsFor([a, b, other], line.text).map((c) => c.body)).toEqual(["first", "second"])
    expect(commentCounts([a, b, other]).get(line.text)).toBe(2)
  })
  it("refuses a row with an unknown part", () => {
    expect(isComment({ id: "c", line: "x", body: "y", on: "vibes", at: "t" })).toBe(false)
  })
})
