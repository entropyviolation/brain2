/**
 * components/Bim/proposal-board.tsx — The TIDY UP and APPROVE boards in BIM chat, and their keys
 *
 * Both are drawn inside the chat glass in place of the log, like the chats list. Each change is the same block
 * the chat card draws (`report-card.tsx`, `EffectBlock`): why, evidence, editable fields, Accept / Reject, plus
 * a comment box.
 *
 * - **Tidy up**: first the Gardener's card (`gardener-cards.tsx`: merges, dates, projects, filings), then a few old plan steps nobody followed up on, one batch per night (`lib/follow-through/tidy.ts`).
 *   Nights left unread stack up as their own batches, newest first.
 * - **Approve**: every change BIM proposed in any chat that is still waiting, newest message first.
 *
 * A change decided while the board is open stays in view (SAVED, REJECTED) until the board is closed, so a
 * click never makes the row under the pointer jump away.
 */
"use client"

import { useMemo, useRef } from "react"
import { acceptEffect, rejectEffect } from "@/lib/report-bimby/decide"
import { triageApproveBoard } from "@/lib/report-bimby/backlog-triage"
import { useGardenerStore } from "@/lib/gardener/store"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { useTidySweep, waitingCounts } from "@/lib/follow-through/tidy"
import { openQuestions, useReviewerStore } from "@/lib/reviewer-bimby/store"
import { hasSecretSpans } from "@/lib/secrets"
import { maskSecrets, useSecretsShown } from "@/lib/secrets-store"
import { GardenerCards, useGardenerWaiting } from "./gardener-cards"
import { EffectBlock } from "./report-card"
import "./report-card.css"

export type BoardKind = "tidy" | "approve"

const WORDS: Record<BoardKind, { title: string; empty: string; reject: string }> = {
  tidy: { title: "Tidy up", empty: "Nothing to tidy. Open plans past their window (1–7 days by how you said them) gather here, one batch a night.", reject: "Keep all open" },
  approve: { title: "Approve", empty: "Nothing waiting. Every change BIM proposes in any chat waits here until you accept or reject it.", reject: "Reject all" },
}

const live = (e: Effect) => e.status === "pending" || e.status === "failed" || e.status === "working"

function when(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
}

/** The counts on the keys. */
export function useWaitingCounts(): { tidy: number; approve: number } {
  const plans = useReportStore((s) => s.plans)
  const garden = useGardenerWaiting()
  return useMemo(() => {
    const n = waitingCounts(plans)
    return { ...n, tidy: n.tidy + garden }
  }, [plans, garden])
}

/**
 * REVIEW, TIDY UP and APPROVE keys for the quick row. Each carries its waiting count. TIDY UP and APPROVE light
 * while their board is open. REVIEW starts the Reviewer BIMBY's questions in chat, one at a time with tap answers
 * (`lib/reviewer-bimby/chat.ts`). Why (2026-12-18): the "last review left N questions" line rode on ordinary
 * replies and read as part of them; the count belongs on a key, like the other two.
 */
export function BoardKeys({ open, setOpen, onReview, busy }: { open: BoardKind | null; setOpen: (b: BoardKind | null) => void; onReview?: () => void; busy?: boolean }) {
  useTidySweep()
  const counts = useWaitingCounts()
  const questions = useReviewerStore((s) => s.questions)
  const reviewCount = useMemo(() => openQuestions(questions).length, [questions])
  const key = (kind: BoardKind, label: string, tip: string) => (
    <button
      data-no95
      type="button"
      className={`bim-board-key${open === kind ? " is-on" : ""}`}
      aria-pressed={open === kind}
      aria-label={`${label}${counts[kind] ? `, ${counts[kind]} waiting` : ""}`}
      title={tip}
      onClick={() => setOpen(open === kind ? null : kind)}
    >
      {label}
      {counts[kind] ? <span className="bim-board-count" aria-hidden="true">{counts[kind] > 99 ? "99+" : counts[kind]}</span> : null}
    </button>
  )
  return (
    <>
      {onReview ? (
        <button
          data-no95
          type="button"
          className="bim-board-key"
          disabled={busy || !reviewCount}
          aria-label={`review${reviewCount ? `, ${reviewCount} questions waiting` : ", nothing waiting"}`}
          title={reviewCount ? "Questions the last review left for you, one at a time. Tap an answer, say your own, or “not now”." : "No review questions waiting."}
          onClick={() => {
            setOpen(null)
            onReview()
          }}
        >
          review
          {reviewCount ? <span className="bim-board-count" aria-hidden="true">{reviewCount > 99 ? "99+" : reviewCount}</span> : null}
        </button>
      ) : null}
      {key("tidy", "tidy up", "Things to merge, date, file and link, then a few old plans to settle.")}
      {key("approve", "approve", "Every change BIM proposed in any chat that you have not accepted or rejected yet. Edit, comment, accept or reject.")}
    </>
  )
}

function PlanGroup({ plan, written, ids, kind }: { plan: ReportPlan; written: ReportPlan; ids: Set<string>; kind: BoardKind }) {
  const shown = useSecretsShown("chat")
  const effects = plan.effects.filter((e) => ids.has(e.id))
  const waiting = effects.filter((e) => e.status === "pending")
  return (
    <section className="bim-board-group" aria-label={plan.text}>
      <header className="bim-board-group-head">
        <b>{kind === "tidy" ? plan.text.replace(/^Tidy up · /, "Night of ") : `“${plan.text.length > 140 ? `${plan.text.slice(0, 140)}…` : plan.text}”`}</b>
        <span>{kind === "tidy" ? `${waiting.length} waiting` : when(plan.at)}</span>
      </header>
      <div className="rc">
        {effects.map((e) => {
          const raw = written.effects.find((x) => x.id === e.id)
          return <EffectBlock key={e.id} planId={plan.id} effect={e} commentable sealed={!shown && !!raw?.fields.some((f) => typeof f.value === "string" && hasSecretSpans(f.value))} />
        })}
        {waiting.length > 1 ? (
          <div className="rc-actions rc-all">
            <button type="button" data-no95 className="rc-accept" onClick={() => waiting.forEach((e) => void acceptEffect(plan.id, e.id))}>Accept all {waiting.length}</button>
            <button type="button" data-no95 onClick={() => waiting.forEach((e) => rejectEffect(plan.id, e.id))}>{WORDS[kind].reject}</button>
          </div>
        ) : null}
      </div>
    </section>
  )
}

/** The board, in the chat glass. `onDone` goes back to the chat. */
export function ProposalBoard({ kind, onDone }: { kind: BoardKind; onDone: () => void }) {
  const plans = useReportStore((s) => s.plans)
  const shown = useSecretsShown("chat")
  // Every change that was waiting while the board is open stays listed, decided or not, until it closes.
  const seen = useRef(new Set<string>())
  const groups = useMemo(() => {
    const out: { plan: ReportPlan; written: ReportPlan }[] = []
    for (const written of Object.values(plans)) {
      if (!!written.tidy !== (kind === "tidy")) continue
      for (const e of written.effects) if (live(e)) seen.current.add(e.id)
      if (!written.effects.some((e) => seen.current.has(e.id))) continue
      out.push({ plan: maskSecrets(written, shown), written })
    }
    return out.sort((a, b) => (kind === "tidy" ? b.plan.id.localeCompare(a.plan.id) : b.plan.at.localeCompare(a.plan.at)))
  }, [plans, kind, shown])
  const waiting = groups.reduce((n, g) => n + g.plan.effects.filter((e) => e.status === "pending").length, 0)
  const words = WORDS[kind]
  const garden = useGardenerWaiting()
  const gardening = useGardenerStore((s) => s.enabled) && kind === "tidy"
  const suggested = useMemo(() => (kind === "approve" && waiting > 0 ? triageApproveBoard(plans) : null), [kind, waiting, plans])
  const applySuggested = () => {
    if (!suggested) return
    for (const { planId, effectId } of suggested.reject) rejectEffect(planId, effectId)
    void (async () => {
      for (const { planId, effectId } of suggested.accept) await acceptEffect(planId, effectId)
    })()
  }
  return (
    <div className="bim-board" role="region" aria-label={words.title}>
      <div className="bim-board-top">
        <p className="bim-legend">
          {words.title.toUpperCase()} · {kind === "tidy" ? waiting + garden : waiting} WAITING{kind === "tidy" && groups.length > 1 ? ` · ${groups.length} NIGHTS` : ""}
        </p>
        {suggested && (suggested.accept.length > 0 || suggested.reject.length > 0) ? (
          <button
            data-no95
            type="button"
            className="rc-accept"
            title="Accept and reject pending changes that match safe heuristics; skipped rows stay for you."
            onClick={applySuggested}
          >
            Apply suggested ({suggested.accept.length} accept · {suggested.reject.length} reject · {suggested.skip} skip)
          </button>
        ) : null}
        <button data-no95 type="button" className="bim-board-back" title="Back to the chat" onClick={onDone}>
          back to chat
        </button>
      </div>
      {gardening ? <GardenerCards /> : null}
      {groups.length ? groups.map((g) => <PlanGroup key={g.plan.id} plan={g.plan} written={g.written} ids={seen.current} kind={kind} />) : gardening ? null : <p className="bim-dim">{words.empty}</p>}
    </div>
  )
}
