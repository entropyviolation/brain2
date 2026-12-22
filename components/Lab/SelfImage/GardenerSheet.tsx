/**
 * components/Lab/SelfImage/GardenerSheet.tsx — The Gardener's one morning card
 *
 * S8 of `docs/BRAIN_MODEL_PLAN.md` (§12). Behind its own switch (off by default). The card shows the night's
 * headline ("6 tidy-ups: 3 merges, 2 filings, 1 archive"), Accept all, and every tidy-up; open one to read its
 * reason, then Accept or No. Accepting writes through `lib/gardener/apply.ts` as one Undo step. Under the card:
 * which jobs run, which apply by themselves, and each job's accept rate (`lib/bim-scorecard/gardener.ts`).
 */
"use client"

import { useEffect, useState } from "react"
import { gardenerRates, gardenerVerdictLedgerRow, loadGardenerVerdicts, type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { fetchLedgerRows, mergeLedgerRows } from "@/lib/ledger-sync"
import { acceptTidyUps, dismissTidyUps, runGardenerNow, useGardenerStore } from "@/lib/gardener/store"
import { GARDENER_JOBS, type GardenerJob } from "@/lib/gardener/types"

const JOB_LABEL: Record<GardenerJob, string> = { merge: "Merge", date: "Dates and events", project: "Projects", file: "File", link: "Link", retire: "Retire" }

function doneLine(applied: number, skipped: number): string {
  const parts: string[] = []
  if (applied) parts.push(`${applied} applied. Undo puts them back.`)
  if (skipped) parts.push(`${skipped} stayed on the card.`)
  return parts.join(" ")
}

export function GardenerSheetBody() {
  const enabled = useGardenerStore((s) => s.enabled)
  const setEnabled = useGardenerStore((s) => s.setEnabled)
  const card = useGardenerStore((s) => s.card)
  const jobs = useGardenerStore((s) => s.jobs)
  const auto = useGardenerStore((s) => s.auto)
  const setJob = useGardenerStore((s) => s.setJob)
  const setAuto = useGardenerStore((s) => s.setAuto)
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [, redraw] = useState(0)
  // G2b: the vault's verdicts too, not only this device's capped cache.
  const [vault, setVault] = useState<GardenerVerdictRow[]>([])
  useEffect(() => {
    let live = true
    void fetchLedgerRows<GardenerVerdictRow & { id: string }>("gardener-verdicts").then((rows) => live && setVault(rows))
    return () => {
      live = false
    }
  }, [])
  const rates = gardenerRates(mergeLedgerRows(loadGardenerVerdicts().map(gardenerVerdictLedgerRow), vault.map(gardenerVerdictLedgerRow)))

  const accept = (ids: string[]) => {
    const done = acceptTidyUps(ids)
    setNote(doneLine(done.applied.length, done.skipped.length))
    redraw((n) => n + 1)
  }
  const dismiss = (id: string) => {
    dismissTidyUps([id])
    redraw((n) => n + 1)
  }
  const runNow = () => {
    runGardenerNow()
    setNote(null)
    redraw((n) => n + 1)
  }

  return (
    <div className="si-garden">
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>
            <b>Gardener</b>
            <span className="lf-dim"> · each night, merges, filings, links and archives code finds land on one card. Nothing is written until you accept.</span>
          </span>
        </label>
        <button type="button" className="lf-key is-small" disabled={!enabled} onClick={runNow}>
          Run now
        </button>
      </div>

      {card && card.tidyUps.length ? (
        <section>
          <div className="lf-row">
            <h4 className="lf-small">
              {card.headline} · {card.day}
            </h4>
            <button type="button" className="lf-key is-small" onClick={() => accept(card.tidyUps.map((t) => t.id))}>
              Accept all
            </button>
          </div>
          <ul className="si-claims">
            {card.tidyUps.map((t) => (
              <li key={t.id} title={t.reason}>
                <button type="button" className="si-text si-open" aria-expanded={open === t.id} onClick={() => setOpen((o) => (o === t.id ? null : t.id))}>
                  {t.line}
                </button>
                <span className="si-meta">{open === t.id ? t.reason : JOB_LABEL[t.job]}</span>
                <span className="lf-row si-keys">
                  <button type="button" className="lf-key is-small" onClick={() => accept([t.id])}>
                    Accept
                  </button>
                  <button type="button" className="lf-key is-small" onClick={() => dismiss(t.id)}>
                    No
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="lf-empty">
          <b>{card ? "Nothing to tidy." : "No card yet."}</b>
          {enabled ? " The next pass runs after 3 in the morning, or press Run now." : " Turn the Gardener on to get a card each morning."}
        </div>
      )}
      {note ? <p className="lf-dim lf-small">{note}</p> : null}

      <section>
        <h4 className="lf-small">Jobs · accept rate</h4>
        <table className="lf-table">
          <tbody>
            {GARDENER_JOBS.map((job) => {
              const r = rates.find((x) => x.job === job)!
              return (
                <tr key={job}>
                  <td>
                    <label className="lf-switch">
                      <input type="checkbox" checked={jobs[job]} onChange={(e) => setJob(job, e.target.checked)} />
                      <span>{JOB_LABEL[job]}</span>
                    </label>
                  </td>
                  <td>
                    <label className="lf-switch">
                      <input type="checkbox" checked={auto[job]} disabled={!jobs[job]} onChange={(e) => setAuto(job, e.target.checked)} />
                      <span className="lf-dim">apply by itself</span>
                    </label>
                  </td>
                  <td className="lf-dim lf-small">
                    {r.rate === null ? "none decided" : `${Math.round(r.rate * 100)}% of ${r.accepted + r.dismissed + r.reverted}`}
                    {r.auto ? ` · ${r.auto} auto` : ""}
                    {r.reverted ? ` · ${r.reverted} reverted` : ""}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </div>
  )
}
