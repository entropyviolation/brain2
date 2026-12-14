/**
 * components/Lab/SelfImage/SleepSheet.tsx — Sleep: the night's stages, their switches, and the last report
 *
 * M7 of `docs/MODELS_AND_SENSORS_PLAN.md` (§32). Behind one switch (off by default): while on, the night jobs run
 * as stages of one sleep (`lib/sleep/`) and leave one report with model calls and cost per stage. Each stage has its
 * own switch. Run now sleeps the last night on demand and is the only way a stage-only job runs by day.
 */
"use client"

import { useState } from "react"
import { runSleep, runTotals, sleepLine, stageLine } from "@/lib/sleep/run"
import { lastNightSlept, useSleepStore } from "@/lib/sleep/store"
import { SLEEP_STAGES, STAGE_DOES, STAGE_LABEL } from "@/lib/sleep/types"
import { formatLocalDateKey } from "@/lib/date-utils"

export function SleepSheetBody() {
  const enabled = useSleepStore((s) => s.enabled)
  const setEnabled = useSleepStore((s) => s.setEnabled)
  const stages = useSleepStore((s) => s.stages)
  const setStage = useSleepStore((s) => s.setStage)
  const cost = useSleepStore((s) => s.costPerModelCall)
  const setCost = useSleepStore((s) => s.setCostPerModelCall)
  const runs = useSleepStore((s) => s.runs)
  const [busy, setBusy] = useState(false)
  const last = lastNightSlept(runs) ?? runs[runs.length - 1] ?? null

  const runNow = async () => {
    setBusy(true)
    try {
      const now = new Date()
      const [y, m, d] = formatLocalDateKey(now).split("-").map(Number)
      await runSleep(formatLocalDateKey(new Date(y!, m! - 1, d! - 1)), "run-now", now)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="si-garden">
      <div className="lf-row si-readers">
        <label className="lf-switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>
            <b>Sleep</b>
            <span className="lf-dim"> · while you are away, Brain2 settles the day, tidies, fades and dreams in stages. The day stays cheap and the vault stays still.</span>
          </span>
        </label>
        <button type="button" className="lf-key is-small" disabled={!enabled || busy} onClick={() => void runNow()}>
          Run now
        </button>
      </div>

      {last ? (
        <section>
          <h4 className="lf-small">
            {sleepLine(last)} · night of {last.night}
          </h4>
          <ul className="si-claims">
            {last.stages.map((s) => (
              <li key={s.stage} title={s.jobs.join(", ")}>
                <span className="si-text">{stageLine(s)}</span>
                <span className="si-meta">{s.status === "ran" ? `${s.rowsRead} rows · ${s.costEstimate ? s.costEstimate.toFixed(4) : "no"} cost` : s.status}</span>
              </li>
            ))}
          </ul>
          <p className="lf-dim lf-small">{`${runTotals(last).modelCalls} model calls in all${last.by === "run-now" ? " (Run now)" : ""}.`}</p>
        </section>
      ) : (
        <div className="lf-empty">
          <b>No night slept yet.</b>
          {enabled ? " The next sleep runs after 3 in the morning, or when you submit Night, or press Run now." : " Turn Sleep on to run the night as stages."}
        </div>
      )}

      <section>
        <h4 className="lf-small">Stages</h4>
        <table className="lf-table">
          <tbody>
            {SLEEP_STAGES.map((stage) => (
              <tr key={stage}>
                <td>
                  <label className="lf-switch">
                    <input type="checkbox" checked={stages[stage]} onChange={(e) => setStage(stage, e.target.checked)} />
                    <span>{STAGE_LABEL[stage]}</span>
                  </label>
                </td>
                <td className="lf-dim">{STAGE_DOES[stage]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="lf-switch">
          <span>Cost of one model call </span>
          <input
            type="number"
            min={0}
            step={0.0001}
            aria-label="Cost of one model call"
            value={cost}
            onChange={(e) => setCost(Number(e.target.value))}
          />
          <span className="lf-dim"> · 0 while models run locally; set it when a stage uses a rented GPU.</span>
        </label>
      </section>
    </div>
  )
}
