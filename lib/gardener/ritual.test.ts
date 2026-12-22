// @vitest-environment jsdom
/**
 * lib/gardener/ritual.test.ts — The Gardener tied to Night and Morning: pass on Night submit or the nightly loop,
 * recorded on the night's review, shown as a skippable Morning step in `gm`. Demo fiction.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { resetActionHistory } from "@/lib/action-history"
import { emptyReview, useReviewsStore } from "@/lib/reviews-store"
import { endRitualPhase } from "@/lib/rituals"
import { useTaskStore } from "@/lib/task-store"
import { advanceMorningGm, type MorningGmDraft } from "@/lib/ingest/apply-morning-gm"
import type { List, Task } from "@/lib/types"
import { applyTidyReply, nightsSubmitted, runGardenerNight, tidyPrompt, watchNightRitual } from "./ritual"
import { morningTidyCard, nightDue, useGardenerStore } from "./store"

const MORNING = new Date("2026-12-13T08:00:00")
const OLD = new Date("2026-05-01T09:00:00")
const WEEK_AGO = new Date("2026-12-06T09:00:00")

const item = (id: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, description: title, stage: "list", createdAt: WEEK_AGO, completed: false, lists: [], ...extra }) as Task
const list = (id: string, name: string): List => ({ id, name, color: "#666", createdAt: OLD }) as List
const task = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)
const review = (key: string) => useReviewsStore.getState().getReview("day", key)

function seed(withWork = true) {
  useTaskStore.setState({
    lists: [list("reading", "Reading")],
    tasks: withWork
      ? [item("a", "Ada Lovelace notes", { lists: ["reading"] }), item("b", "Ada Lovelace letters", { lists: ["reading"] }), item("c", "Ada Lovelace biography"), item("d", "Carl Jung Red Book"), item("e", "carl jung red book.")]
      : [item("a", "Marilyn Monroe films", { lists: ["reading"] })],
  })
}

function submitNight(key: string) {
  useReviewsStore.getState().saveReview({ ...emptyReview("day", key), summary: "A good day.", endCompleted: true })
}

beforeEach(() => {
  resetLocalStorage()
  resetActionHistory()
  useReviewsStore.setState({ reviews: [] } as never)
  useGardenerStore.setState({ enabled: true, card: null, dismissed: [], lastRunDay: null, jobs: { merge: true, date: true, project: true, file: true, link: true, retire: true }, auto: { merge: false, date: false, project: false, file: false, link: false, retire: false } })
  seed()
})
afterEach(() => vi.useRealTimers())

describe("Night", () => {
  it("runs the pass when Night is submitted and records it on that night's review", () => {
    vi.useFakeTimers()
    const stop = watchNightRitual()
    submitNight("2026-12-12")
    vi.runAllTimers()
    stop()
    const rec = review("2026-12-12")?.gardener
    expect(rec).toMatchObject({ by: "night-ritual", counts: { merge: 1, file: 1 } })
    expect(rec?.headline).toMatch(/tidy-ups/)
    expect(useGardenerStore.getState().card?.day).toBe("2026-12-12")
    expect(nightDue(useGardenerStore.getState().lastRunDay, MORNING)).toBe(false)
    expect(runGardenerNight(MORNING)).toBeNull()

    // The Night form rebuilds the review on a re-save; the record stays.
    useReviewsStore.getState().saveReview({ ...emptyReview("day", "2026-12-12"), summary: "Edited.", endCompleted: true })
    expect(review("2026-12-12")?.gardener?.by).toBe("night-ritual")
  })

  it("only a turn to submitted counts, not a re-save or a draft", () => {
    const draft = { ...emptyReview("day", "2026-12-12"), endCompleted: false }
    const done = { ...draft, endCompleted: true }
    expect(nightsSubmitted([], [draft])).toEqual([])
    expect(nightsSubmitted([draft], [done])).toEqual(["2026-12-12"])
    expect(nightsSubmitted([done], [done])).toEqual([])
  })

  it("the nightly loop covers a skipped Night once, and the Night stays not done", () => {
    expect(runGardenerNight(new Date("2026-12-13T02:00:00"))).toBeNull()
    const card = runGardenerNight(MORNING)!
    expect(card.day).toBe("2026-12-12")
    expect(review("2026-12-12")?.gardener?.by).toBe("nightly-loop")
    expect(endRitualPhase(review("2026-12-12"))).toBe("none")
    expect(runGardenerNight(MORNING)).toBeNull()
  })

  it("does nothing while the Gardener is off", () => {
    useGardenerStore.setState({ enabled: false })
    vi.useFakeTimers()
    const stop = watchNightRitual()
    submitNight("2026-12-12")
    vi.runAllTimers()
    stop()
    expect(runGardenerNight(MORNING)).toBeNull()
    expect(review("2026-12-12")?.gardener).toBeUndefined()
    expect(morningTidyCard()).toBeNull()
  })
})

const atBestDay = (): MorningGmDraft => ({ flow: "morning", periodKey: "2026-12-13", step: "best-day", draft: {} })
const stepOf = (r: ReturnType<typeof advanceMorningGm>) => (r.status === "needs_clarify" ? r.pending?.ritual?.step : r.status)
const replyOf = (r: ReturnType<typeof advanceMorningGm>) => (r as { reply: string }).reply

describe("Morning (gm)", () => {
  it("an empty pass shows no step: best day goes straight to gratitude", () => {
    seed(false)
    runGardenerNight(MORNING)
    expect(morningTidyCard()).toBeNull()
    expect(tidyPrompt()).toBeNull()
    expect(stepOf(advanceMorningGm(atBestDay(), "sunny", MORNING))).toBe("gratitude")
  })

  it("asks the tidy-ups after best day; numbers accept, no puts away, then gratitude", () => {
    runGardenerNight(MORNING)
    const r = advanceMorningGm(atBestDay(), "sunny", MORNING)
    expect(stepOf(r)).toBe("tidy")
    expect(replyOf(r)).toMatch(/1\. Merge 2 "/)
    const fileAt = useGardenerStore.getState().card!.tidyUps.findIndex((t) => t.job === "file") + 1
    const mergeAt = useGardenerStore.getState().card!.tidyUps.findIndex((t) => t.job === "merge") + 1
    const next = advanceMorningGm({ ...atBestDay(), step: "tidy" }, `${fileAt} no ${mergeAt}`, MORNING)
    expect(stepOf(next)).toBe("gratitude")
    expect(replyOf(next)).toMatch(/^Tidy-ups: 1 applied, 1 put away for good\./)
    expect(task("c")?.lists).toContain("reading")
    expect(task("e")).toBeDefined()
    expect(useGardenerStore.getState().dismissed).toHaveLength(1)
  })

  it("skip leaves the card as it was", () => {
    runGardenerNight(MORNING)
    const before = useGardenerStore.getState().card!.tidyUps.length
    expect(stepOf(advanceMorningGm({ ...atBestDay(), step: "tidy" }, "skip", MORNING))).toBe("gratitude")
    expect(useGardenerStore.getState().card!.tidyUps).toHaveLength(before)
    expect(applyTidyReply("all", MORNING)).toMatch(/applied/)
    expect(morningTidyCard()).toBeNull()
  })
})
