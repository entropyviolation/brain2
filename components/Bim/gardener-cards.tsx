/**
 * components/Bim/gardener-cards.tsx — The Gardener's card on the TIDY UP board in BIM chat
 *
 * The same card the morning shows (`lib/gardener/store.ts`): merges, dates, project gatherings, filings and links,
 * each with what it rests on, Accept and No. They come before the "did you drop this?" cards. Look again runs a fresh
 * pass; while the local model is still reading pairs of to-dos the head says so. Drawn with the report card's parts.
 */
"use client"

import { useState } from "react"
import { acceptTidyUps, dismissTidyUps, runGardenerNow, useGardenerJudging, useGardenerStore } from "@/lib/gardener/store"
import type { GardenerJob } from "@/lib/gardener/types"

const JOB: Record<GardenerJob, string> = { merge: "MERGE", date: "DATE", project: "PROJECT", file: "FILE", link: "LINK", retire: "ARCHIVE" }

/** Tidy-ups waiting on the Gardener's card, for the TIDY UP key's count. */
export function useGardenerWaiting(): number {
  return useGardenerStore((s) => (s.enabled ? (s.card?.tidyUps.length ?? 0) : 0))
}

export function GardenerCards() {
  const enabled = useGardenerStore((s) => s.enabled)
  const card = useGardenerStore((s) => s.card)
  const looking = useGardenerJudging((s) => s.on)
  const [note, setNote] = useState<string | null>(null)
  if (!enabled) return null
  const ups = card?.tidyUps ?? []
  const accept = (ids: string[]) => {
    const done = acceptTidyUps(ids)
    setNote([done.applied.length ? `${done.applied.length} saved. Undo puts them back.` : "", done.skipped.length ? `${done.skipped.length} changed since and stayed here.` : ""].filter(Boolean).join(" "))
  }
  return (
    <section className="bim-board-group" aria-label="Gardener">
      <header className="bim-board-group-head">
        <b>{ups.length ? card!.headline : "Nothing to bring together."}</b>
        <span>{looking ? "still reading your to-dos" : `${ups.length} waiting`}</span>
      </header>
      <div className="rc">
        {ups.map((t) => (
          <article key={t.id} className="rc-effect is-pending" data-kind={`gardener-${t.job}`}>
            <header className="rc-head">
              <span className="rc-kind">{JOB[t.job]}</span>
              <b>{t.line}</b>
            </header>
            <ul className="rc-why">
              <li>{t.reason}</li>
            </ul>
            <div className="rc-actions">
              <button type="button" data-no95 className="rc-accept" onClick={() => accept([t.id])}>Accept</button>
              <button type="button" data-no95 onClick={() => dismissTidyUps([t.id])}>No</button>
            </div>
          </article>
        ))}
        {note ? <p className="rc-result" role="status">{note}</p> : null}
        <div className="rc-actions rc-all">
          {ups.length > 1 ? <button type="button" data-no95 className="rc-accept" onClick={() => accept(ups.map((t) => t.id))}>Accept all {ups.length}</button> : null}
          <button
            type="button"
            data-no95
            disabled={looking}
            onClick={() => {
              runGardenerNow()
              setNote(null)
            }}
          >
            Look again
          </button>
        </div>
      </div>
    </section>
  )
}
