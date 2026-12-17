/**
 * lib/reviewer-bimby/store.ts — Reviews, hunches, questions and answers
 *
 * `brain2-reviews`. One run per reviewed (or skipped) day and week, every hunch with its rows, every question and
 * your answer. Settings: `auto` (off until you turn it on: each run costs Claude API tokens) and `minUseRows`
 * (how many rows you wrote yourself make a day count as used).
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { MIN_USE_ROWS } from "./used"
import type { Hunch, ReviewQuestion, ReviewRun } from "./types"

export const REVIEWS_KEY = persistKey("reviews")

interface ReviewerState {
  auto: boolean
  minUseRows: number
  runs: ReviewRun[]
  hunches: Hunch[]
  questions: ReviewQuestion[]
  /** The day BIM chat last nudged about waiting questions. */
  nudgedOn?: string
  /** The question BIM chat asked last; the next line answers it while BIM's last line still shows it. */
  asking?: string
  setAuto: (on: boolean) => void
  setMinUseRows: (n: number) => void
  putRun: (run: ReviewRun) => void
  setHunches: (hunches: Hunch[]) => void
  addQuestions: (qs: ReviewQuestion[]) => void
  patchQuestion: (id: string, patch: Partial<ReviewQuestion>) => void
  patchHunch: (id: string, patch: Partial<Hunch>) => void
  setNudgedOn: (day: string) => void
  setAsking: (id: string | undefined) => void
}

export const useReviewerStore = create<ReviewerState>()(
  persist(
    (set) => ({
      auto: false,
      minUseRows: MIN_USE_ROWS,
      runs: [],
      hunches: [],
      questions: [],
      setAuto: (auto) => set({ auto }),
      setMinUseRows: (n) => set({ minUseRows: Math.max(1, Math.round(n)) }),
      putRun: (run) => set((s) => ({ runs: [...s.runs.filter((r) => r.id !== run.id), run].sort((a, b) => a.id.localeCompare(b.id)) })),
      setHunches: (hunches) => set({ hunches }),
      addQuestions: (qs) => set((s) => ({ questions: [...s.questions.filter((q) => !qs.some((n) => n.id === q.id)), ...qs] })),
      patchQuestion: (id, patch) => set((s) => ({ questions: s.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) })),
      patchHunch: (id, patch) => set((s) => ({ hunches: s.hunches.map((h) => (h.id === id ? { ...h, ...patch } : h)) })),
      setNudgedOn: (nudgedOn) => set({ nudgedOn }),
      setAsking: (asking) => set({ asking }),
    }),
    {
      name: REVIEWS_KEY,
      version: 1,
      storage: createCogsJSONStorage(),
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<ReviewerState>
        return {
          auto: p.auto === true,
          minUseRows: typeof p.minUseRows === "number" ? p.minUseRows : MIN_USE_ROWS,
          runs: Array.isArray(p.runs) ? p.runs : [],
          hunches: Array.isArray(p.hunches) ? p.hunches : [],
          questions: Array.isArray(p.questions) ? p.questions : [],
          ...(typeof p.nudgedOn === "string" ? { nudgedOn: p.nudgedOn } : {}),
        } as ReviewerState
      },
    },
  ),
)

export const reviewRun = (id: string): ReviewRun | undefined => useReviewerStore.getState().runs.find((r) => r.id === id)

/** Questions still waiting for you, newest period first. */
export const openQuestions = (qs: readonly ReviewQuestion[]): ReviewQuestion[] =>
  qs.filter((q) => !q.answer && !q.dismissed).sort((a, b) => b.period.localeCompare(a.period) || a.id.localeCompare(b.id))
