/**
 * components/Lab/SelfImage/CorrectionsSheet.tsx — What you corrected, what closed, what is off limits
 *
 * S4 of `docs/BRAIN_MODEL_PLAN.md` (§11). Three short lists, read from self-claim items:
 * - Off limits: topics readers no longer read, each with Read again (the correction becomes a tombstone; one undo).
 * - Corrections: the lines you said, with their kind and how many claims each changed.
 * - Closed: claims a **changed** correction closed. They stay in history and feed no present answer.
 */
"use client"

import { useMemo } from "react"
import type { Task } from "@/lib/types"
import { claimHolds, dayOf, readClaim, type SelfClaim } from "@/lib/self-image/claim"
import { offLimitTopics } from "@/lib/correct/plan"
import { liftOffLimits } from "@/lib/correct/apply"

export function CorrectionsSheetBody({ items }: { items: readonly Task[] }) {
  const claims = useMemo(() => items.map(readClaim).filter((c): c is SelfClaim => !!c), [items])
  const today = dayOf(new Date())
  const off = offLimitTopics(claims)
  const said = claims.filter((c) => c.correction && c.status !== "rejected").sort((a, b) => (b.seenLast ?? "").localeCompare(a.seenLast ?? ""))
  const closed = claims.filter((c) => !c.correction && c.status !== "rejected" && !claimHolds(c, today))
  if (!off.length && !said.length && !closed.length)
    return (
      <div className="lf-empty">
        <b>No corrections yet.</b>
        Tell BIM in plain words: “I don't drink coffee anymore”, “stop assuming I like hoodies”, “I only drink coffee on
        weekends”, “stop tracking my drinking”. A card shows every claim it changes before anything is saved. Wrong on
        any claim above does the same in one tap.
      </div>
    )
  return (
    <div className="si-loops">
      <section>
        <h4 className="lf-small">Off limits · {off.length}</h4>
        {off.length ? (
          <ul className="si-claims">
            {off.map((t) => (
              <li key={t.id}>
                <span className="si-text">{t.topic}</span>
                <span className="lf-row si-keys">
                  <button type="button" className="lf-key is-small" onClick={() => liftOffLimits(t.id)}>
                    Read again
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="si-none">·</span>
        )}
      </section>
      <section>
        <h4 className="lf-small">Corrections · {said.length}</h4>
        {said.length ? (
          <ul className="si-claims">
            {said.map((c) => (
              <li key={c.id} title={c.text}>
                <span className="si-text">“{c.text}”</span>
                <span className="si-meta">
                  {c.correction} · {c.seenLast ?? ""} · changed {c.corrects.length}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="si-none">·</span>
        )}
      </section>
      <section>
        <h4 className="lf-small">Closed · {closed.length}</h4>
        {closed.length ? (
          <ul className="si-claims">
            {closed.map((c) => (
              <li key={c.id} title={c.text}>
                <span className="si-text">{c.title}</span>
                <span className="si-meta">
                  {c.kind} · {c.seenFirst ?? "?"} to {c.until}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="si-none">·</span>
        )}
      </section>
    </div>
  )
}
