/**
 * lib/questions/lenses.ts — Recent answers, Right / Wrong verdicts, misses, and pinned lenses (S5, §13)
 *
 * A **lens** is a pinned answer: the question and its plan line, rerun each night (`rerunLenses` in `live.ts`) with
 * the latest text kept here. Recent answers are kept so a Right, Wrong or Pin key can find what it is about. A
 * question with nothing found is kept as a miss: a candidate for the Ask budget (§9, S10). Verdicts are told rows of
 * their own (law 11): a Right on an answer is never evidence for the claims it read.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { keepPersisted } from "@/lib/persist-keep"

export interface KeptAnswer {
  /** `q-…`, the id the keys carry. */
  id: string
  question: string
  plan: string
  at: string
  claimIds: string[]
  evidence: string[]
  empty: boolean
}

export interface Lens {
  id: string
  question: string
  plan: string
  pinnedAt: string
  /** Local day of the last nightly rerun. */
  ranOn?: string
  lastText?: string
  lastCount?: number
}

export interface AnswerVerdict {
  answerId: string
  question: string
  plan: string
  verdict: "right" | "wrong"
  at: string
}

export interface QuestionMiss {
  question: string
  plan: string
  at: string
  looked: string[]
}

interface LensState {
  recent: KeptAnswer[]
  lenses: Lens[]
  verdicts: AnswerVerdict[]
  misses: QuestionMiss[]
  /** Local day the lenses were last rerun. */
  rerunOn: string
  keep: (a: KeptAnswer) => void
  pin: (answerId: string, now?: Date) => Lens | null
  unpin: (lensId: string) => void
  judge: (answerId: string, verdict: "right" | "wrong", now?: Date) => AnswerVerdict | null
  miss: (m: QuestionMiss) => void
  setRun: (lensId: string, day: string, text: string, count: number) => void
  setRerunOn: (day: string) => void
}

const RECENT_CAP = 30
const LOG_CAP = 200

export const useQuestionLensStore = create<LensState>()(
  persist(
    (set, get) => ({
      recent: [],
      lenses: [],
      verdicts: [],
      misses: [],
      rerunOn: "",
      keep: (a) => set((s) => ({ recent: [a, ...s.recent.filter((r) => r.id !== a.id)].slice(0, RECENT_CAP) })),
      pin: (answerId, now = new Date()) => {
        const a = get().recent.find((r) => r.id === answerId)
        if (!a) return null
        const same = get().lenses.find((l) => l.question.toLowerCase() === a.question.toLowerCase() && l.plan === a.plan)
        if (same) return same
        const lens: Lens = { id: `lens-${now.getTime().toString(36)}`, question: a.question, plan: a.plan, pinnedAt: now.toISOString() }
        set((s) => ({ lenses: [...s.lenses, lens] }))
        return lens
      },
      unpin: (lensId) => set((s) => ({ lenses: s.lenses.filter((l) => l.id !== lensId) })),
      judge: (answerId, verdict, now = new Date()) => {
        const a = get().recent.find((r) => r.id === answerId)
        if (!a) return null
        const v: AnswerVerdict = { answerId, question: a.question, plan: a.plan, verdict, at: now.toISOString() }
        set((s) => ({ verdicts: [...s.verdicts.filter((x) => x.answerId !== answerId), v].slice(-LOG_CAP) }))
        return v
      },
      miss: (m) => set((s) => ({ misses: [...s.misses.filter((x) => x.question.toLowerCase() !== m.question.toLowerCase()), m].slice(-LOG_CAP) })),
      setRun: (lensId, day, text, count) => set((s) => ({ lenses: s.lenses.map((l) => (l.id === lensId ? { ...l, ranOn: day, lastText: text, lastCount: count } : l)) })),
      setRerunOn: (day) => set({ rerunOn: day }),
    }),
    {
      name: persistKey("question-lenses"),
      storage: createCogsJSONStorage(),
      version: 1,
      migrate: keepPersisted,
      partialize: (s) => ({ recent: s.recent, lenses: s.lenses, verdicts: s.verdicts, misses: s.misses, rerunOn: s.rerunOn }),
    },
  ),
)

/** Right of judged, per plan line: how well a plan answers, for the scorecard. */
export function planScores(verdicts: readonly AnswerVerdict[]): { plan: string; right: number; judged: number }[] {
  const by = new Map<string, { right: number; judged: number }>()
  for (const v of verdicts) {
    const s = by.get(v.plan) ?? { right: 0, judged: 0 }
    s.judged += 1
    if (v.verdict === "right") s.right += 1
    by.set(v.plan, s)
  }
  return [...by.entries()].map(([plan, s]) => ({ plan, ...s })).sort((a, b) => b.judged - a.judged)
}
