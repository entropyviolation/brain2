/**
 * components/Reviews/morning/QuestionsStep.tsx — The Reviewer BIMBY's questions as a morning step.
 *
 * Shown only when the review left questions waiting (`lib/reviewer-bimby/`, `MorningReviewDialog` filters it out
 * otherwise). One question at a time: its reason, its tap keys, a box for your own words, and Not now. A key that
 * confirms writes a told claim; one that denies retires the hunch. Next leaves the rest waiting for BIM chat.
 */
"use client"

import { useState } from "react"
import { answerQuestion, dismissQuestion } from "@/lib/reviewer-bimby/answer"
import { openQuestions, useReviewerStore } from "@/lib/reviewer-bimby/store"

export function QuestionsStep() {
  const questions = useReviewerStore((s) => s.questions)
  const waiting = openQuestions(questions)
  const [words, setWords] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const q = waiting[0]

  if (!q)
    return (
      <>
        <p className="mr-lede">No questions left. Thank you.</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </>
    )
  const when = q.scope === "week" ? `the week of ${q.period}` : q.period
  return (
    <>
      <p className="mr-lede">{q.text}</p>
      {q.why ? <p className="text-xs text-muted-foreground">{q.why}</p> : null}
      <p className="text-xs text-muted-foreground">
        From the review of {when}
        {waiting.length > 1 ? ` · ${waiting.length - 1} more after this` : ""}
      </p>
      <span className="flex flex-wrap gap-2">
        {q.keys.map((k) => (
          <button
            key={k.label}
            type="button"
            className="rk-cap"
            onClick={() => {
              setNote(answerQuestion(q.id, k.effect, words).message)
              setWords("")
            }}
          >
            {k.label}
          </button>
        ))}
        <button
          type="button"
          className="rk-cap"
          onClick={() => {
            dismissQuestion(q.id)
            setWords("")
            setNote("Set aside.")
          }}
        >
          Not now
        </button>
      </span>
      <input
        className="mr-input"
        value={words}
        placeholder="Or say it in your words, then tap a key"
        aria-label="Your answer in your words"
        onChange={(e) => setWords(e.target.value)}
      />
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </>
  )
}
