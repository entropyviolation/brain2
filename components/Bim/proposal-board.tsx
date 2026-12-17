/**
 * components/Bim/proposal-board.tsx — The TIDY UP and APPROVE boards in BIM chat, and their keys
 *
 * Both are drawn inside the chat glass in place of the log, like the chats list. Each change is the same block
 * the chat card draws (`report-card.tsx`, `EffectBlock`): why, evidence, editable fields, Accept / Reject, plus
 * a comment box.
 *
 * - **Tidy up**: old plan steps nobody followed up on, one batch per night (`lib/follow-through/tidy.ts`).
 *   Nights left unread stack up as their own batches, newest first.
 * - **Approve**: every change BIM proposed in any chat that is still waiting, newest message first.
 *
 * A change decided while the board is open stays in view (SAVED, REJECTED) until the board is closed, so a
 * click never makes the row under the pointer jump away.
 */
"use client"

import { useMemo, useRef } from "react"
import { acceptEffect, rejectEffect } from "@/lib/report-bimby/decide"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { useTidySweep, waitingCounts } from "@/lib/follow-through/tidy"
import { hasSecretSpans } from "@/lib/secrets"
import { maskSecrets, useSecretsShown } from "@/lib/secrets-store"
import { EffectBlock } from "./report-card"
import "./report-card.css"

export type BoardKind = "tidy" | "approve"

const WORDS: Record<BoardKind, { title: string; empty: string; reject: string }> = {
  tidy: { title: "Tidy up", empty: "Nothing to tidy. Plans still open two days after you said them gather here, one batch a night.", reject: "Keep all open" },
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
  return useMemo(() => waitingCounts(plans), [plans])
}

/** TIDY UP and APPROVE keys for the quick row. Each lights while its board is open and carries its waiting count. */
export function BoardKeys({ open, setOpen }: { open: BoardKind | null; setOpen: (b: BoardKind | null) => void }) {
  useTidySweep()
  const counts = useWaitingCounts()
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
      {key("tidy", "tidy up", "Old plans nobody followed up on, one batch a night. Say what happened, or keep them open.")}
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
  return (
    <div className="bim-board" role="region" aria-label={words.title}>
      <div className="bim-board-top">
        <p className="bim-legend">
          {words.title.toUpperCase()} · {waiting} WAITING{kind === "tidy" && groups.length > 1 ? ` · ${groups.length} NIGHTS` : ""}
        </p>
        <button data-no95 type="button" className="bim-board-back" title="Back to the chat" onClick={onDone}>
          back to chat
        </button>
      </div>
      {groups.length ? groups.map((g) => <PlanGroup key={g.plan.id} plan={g.plan} written={g.written} ids={seen.current} kind={kind} />) : <p className="bim-dim">{words.empty}</p>}
    </div>
  )
}
