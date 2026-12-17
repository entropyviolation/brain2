/**
 * components/Lab/SelfImage/WritersSheet.tsx — Each writer's track record, the tripwire, and undo a run
 *
 * Graph integrity G5, G6 and G7 (`docs/GRAPH_INTEGRITY_PLAN.md`). The table is one row per writer (a BIMBY, the
 * Gardener) per week: written, accepted, No, reverted, kept. A writer the tripwire put on hold shows its reason and a
 * key to turn auto-apply back on. The floor, spike and cap are the person's own numbers. Recent runs open as one
 * card: what undoing it would do, what stays because you changed it after, and what built on it goes to recheck.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { allItemActivity, type ItemActivityEntry } from "@/lib/item-activity"
import { fetchLedgerRows } from "@/lib/ledger-sync"
import { useGraphIntegrityStore } from "@/lib/graph-integrity/settings"
import type { ReversalRow } from "@/lib/graph-integrity/reversal"
import { keptRate } from "@/lib/graph-integrity/track-record"
import { trackRecordJoined, type TrackVault } from "@/lib/graph-integrity/tripwire"
import { previewUndo, undoRun } from "@/lib/graph-integrity/undo-apply"
import { runsOf } from "@/lib/graph-integrity/undo-run"

const RUN_DAYS = 14

function NumberField({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (n: number) => void }) {
  return (
    <label className="lf-switch">
      <span>{label} </span>
      <input type="number" min={0} step={step} aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function WritersSheetBody() {
  const paused = useGraphIntegrityStore((s) => s.paused)
  const resume = useGraphIntegrityStore((s) => s.resume)
  const t = useGraphIntegrityStore((s) => s.tripwire)
  const setTripwire = useGraphIntegrityStore((s) => s.setTripwire)
  const probationDays = useGraphIntegrityStore((s) => s.probationDays)
  const setProbationDays = useGraphIntegrityStore((s) => s.setProbationDays)
  const [, redraw] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // G2b: the vault keeps rows this device's cache dropped. Both, once each.
  const [vault, setVault] = useState<TrackVault>({})
  useEffect(() => {
    let live = true
    void Promise.all([
      fetchLedgerRows<ItemActivityEntry>("item-activity"),
      fetchLedgerRows<ReversalRow>("writer-verdicts"),
      fetchLedgerRows<GardenerVerdictRow & { id: string }>("gardener-verdicts"),
    ]).then(([activity, reversals, verdicts]) => live && setVault({ activity, reversals, verdicts }))
    return () => {
      live = false
    }
  }, [redraw])

  // Read on each draw: `redraw` after an undo fetches again, and the cache is read inside the join.
  const table = trackRecordJoined(vault).slice(-40)
  const runs = runsOf(allItemActivity(), new Date(Date.now() - RUN_DAYS * 86_400_000).toISOString()).slice(0, 20)
  const openWriter = runs.find((r) => r.runId === open)?.writer
  const preview = useMemo(() => (open ? previewUndo({ runId: open, writer: openWriter }) : null), [open, openWriter])

  const undo = (runId: string, writer: string) => {
    const done = undoRun({ runId, writer })
    setNote(`${done.line} Undo puts it back.`)
    setOpen(null)
    redraw((x) => x + 1)
  }

  return (
    <div className="si-garden">
      {Object.values(paused).length ? (
        <section>
          <h4 className="lf-small">On hold</h4>
          <ul className="si-claims">
            {Object.values(paused).map((trip) => (
              <li key={trip.writer}>
                <span className="si-text">{trip.line}</span>
                <button type="button" className="lf-key is-small" onClick={() => resume(trip.writer)}>
                  Turn back on
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h4 className="lf-small">Track record, by week</h4>
        {table.length ? (
          <table className="lf-table">
            <thead>
              <tr>
                <th>Writer</th>
                <th>Week of</th>
                <th>Written</th>
                <th>Accepted</th>
                <th>No</th>
                <th>Reverted</th>
                <th>Kept</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => {
                const rate = keptRate([r])
                return (
                  <tr key={`${r.writer}|${r.week}`}>
                    <td>{r.writer}</td>
                    <td className="lf-dim">{r.week}</td>
                    <td>{r.written}</td>
                    <td>{r.accepted}</td>
                    <td>{r.no}</td>
                    <td>{r.reverted}</td>
                    <td>{rate === null ? r.kept : `${r.kept} · ${Math.round(rate * 100)}%`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <div className="lf-empty">No machine writes yet.</div>
        )}
      </section>

      <section>
        <h4 className="lf-small">Tripwire</h4>
        <p className="lf-dim lf-small">{"A writer that applies by itself stops when what you keep falls under the floor, when a week's undos spike, or when one night passes its cap. It then proposes on the card until you turn it back on."}</p>
        <div className="lf-row">
          <NumberField label="Floor (kept share)" step={0.05} value={t.floor} onChange={(v) => setTripwire({ floor: Math.min(1, Math.max(0, v)) })} />
          <NumberField label="Weeks read" value={t.floorWeeks} onChange={(v) => setTripwire({ floorWeeks: Math.max(1, v) })} />
          <NumberField label="Fewest to judge" value={t.minWritten} onChange={(v) => setTripwire({ minWritten: v })} />
        </div>
        <div className="lf-row">
          <NumberField label="Spike: at least" value={t.spikeMin} onChange={(v) => setTripwire({ spikeMin: v })} />
          <NumberField label="times usual" step={0.5} value={t.spikeFactor} onChange={(v) => setTripwire({ spikeFactor: v })} />
          <NumberField label="Night cap" value={t.nightCap} onChange={(v) => setTripwire({ nightCap: v })} />
        </div>
        <NumberField label="Live days before a machine filing counts as confirmed" value={probationDays} onChange={setProbationDays} />
      </section>

      <section>
        <h4 className="lf-small">Runs, last {RUN_DAYS} days</h4>
        {runs.length ? (
          <ul className="si-claims">
            {runs.map((r) => (
              <li key={r.runId}>
                <button type="button" className="si-text text-left" aria-expanded={open === r.runId} onClick={() => setOpen((o) => (o === r.runId ? null : r.runId))}>
                  {r.writer} · {r.rows} rows on {r.items} items · {r.first.slice(0, 10)}
                  {r.last.slice(0, 10) !== r.first.slice(0, 10) ? ` to ${r.last.slice(0, 10)}` : ""}
                </button>
                {open === r.runId && preview ? (
                  <span className="grid gap-1">
                    <span className="lf-dim lf-small">{preview.line}</span>
                    {preview.plan.kept.map((k) => (
                      <span key={`${k.itemId}|${k.what}`} className="lf-dim lf-small">
                        Kept: {k.what} on {k.itemId} ({k.why})
                      </span>
                    ))}
                    {preview.recheck.map((c) => (
                      <span key={c.id} className="lf-dim lf-small">
                        To recheck: {c.title}
                      </span>
                    ))}
                    <span>
                      <button type="button" className="lf-key is-small" disabled={!preview.plan.steps.length && !preview.recheck.length} onClick={() => undo(r.runId, r.writer)}>
                        Undo this run
                      </button>
                    </span>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <div className="lf-empty">No machine runs in the last {RUN_DAYS} days.</div>
        )}
        {note ? <p className="lf-dim lf-small">{note}</p> : null}
      </section>
    </div>
  )
}
