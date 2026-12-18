import { describe, expect, it, beforeEach } from "vitest"
import { useReviewerStore } from "@/lib/reviewer-bimby/store"
import type { ReviewQuestion } from "@/lib/reviewer-bimby/types"
import { isTapAnswerTurn, tapAnswerLine } from "./bim-tap-answer"

const mk = (id: string, text: string): ReviewQuestion => ({
  id,
  scope: "day",
  period: "2026-12-13",
  text,
  why: "",
  hunchIds: [],
  refs: [],
  keys: [
    { label: "Yes, it helps", effect: "confirms" },
    { label: "No, it's just work", effect: "denies" },
  ],
  claim: { text: "Brain2 helps on heavy days.", root: "self", kind: "preference" },
})

describe("bim tap answers", () => {
  beforeEach(() => {
    useReviewerStore.setState({ questions: [], asking: undefined })
  })

  it("detects a review key and files the next question in code", () => {
    const q1 = mk("q1", "When a day gets heavy, does working on Brain2 help you settle?")
    const q2 = mk("q2", "Second question?")
    const asked = `When a day gets heavy, does working on Brain2 help you settle?\nFrom the review of 2026-12-13 · 1 more after this. Tap a key or answer in your words.`
    useReviewerStore.setState({ questions: [q1, q2], asking: "q1" })
    const now = new Date(2026, 11, 17, 9)
    expect(isTapAnswerTurn("Yes, it helps", now, asked)).toBe(true)
    const line = tapAnswerLine("Yes, it helps", now, asked)!
    expect(line.route).toMatch(/^REVIEW ·/)
    expect(line.text).toContain("Second question?")
    expect(useReviewerStore.getState().questions[0]!.answer?.effect).toBe("confirms")
  })

  it("detects follow-through tap text without a model", () => {
    expect(isTapAnswerTurn("pull 3: call the bank", new Date())).toBe(true)
    expect(isTapAnswerTurn("coffee", new Date())).toBe(false)
  })
})