/**
 * components/Lab/SelfImage/SleepSheet.tsx — Sleep: the night's stages, their switches, and the last report
 *
 * M7 of `docs/MODELS_AND_SENSORS_PLAN.md` (§32). Behind one switch (off by default): while on, the night jobs run
 * as stages of one sleep (`lib/sleep/`) and leave one report with model calls and cost per stage. Each stage has its
 * own switch. Pick a night and run it: the stages run on the vault as it is now, and the run does not stand in for that night.
 */
"use client"

import { useState } from "react"
import { runSleep, runTotals, sleepLine, stageLine } from "@/lib/sleep/run"
import { lastNightSlept, useSleepStore } from "@/lib/sleep/store"
import { SLEEP_STAGES, STAGE_DOES, STAGE_LABEL } from "@/lib/sleep/types"
import { formatLocalDateKey } from "@/lib/date-utils"

function yesterdayKey(now = new Date()): string {
  const [y, m, d] = formatLocalDateKey(now).split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! - 1))
}

export function SleepSheetBody() {
  const enabled = useSleepStore((s) => s.enabled)
  const setEnabled = useSleepStore((s) => s.setEnabled)
  const stages = useSleepStore((s) => s.stages)
  const setStage = useSleepStore((s) => s.setStage)
  const cost = useSleepStore((s) => s.costPerModelCall)
  const setCost = useSleepStore((s) => s.setCostPerModelCall)
  const runs = useSleepStore((s) => s.runs)
  const [busy, setBusy] = useState(false)
  const [night, setNight] = useState(yesterdayKey)
  const [picked, setPicked] = useState<string | null>(null)
  const today = formatLocalDateKey(new Date())
  const shownNight = picked ?? night
  const match = [...runs].reverse().find((r) => r.night === shownNight) ?? null
  const shown = match ?? (picked ? null : (lastNightSlept(runs) ?? runs[runs.length - 1] ?? null))
  const recent = [...runs].reverse().map((r) => r.night).filter((n, i, all) => all.indexOf(n) === i).slice(0, 12)

  const runNow = async () => {
    const key = /^\d{4}-\d{2}-\d{2}$/.test(night) && night <= today ? night : yesterdayKey()
    setNight(key)
    setPicked(key)
    setBusy(true)
    try {
      await runSleep(key, "run-now", new Date())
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
        <label className="lf-switch">
          <span>Night </span>
          <input type="date" aria-label="Night to sleep" max={today} value={night} onChange={(e) => { setNight(e.target.value); setPicked(null) }} />
        </label>
        <button type="button" className="lf-key is-small" disabled={!enabled || busy || !night} onClick={() => void runNow()}>
          Run this night
        </button>
      </div>
      <p className="lf-dim lf-small">Runs the stages on the vault as it is now, for the night you pick. It does not stand in for that night.</p>

      {shown ? (
        <section>
          <h4 className="lf-small">
            {sleepLine(shown)} · night of {shown.night}
          </h4>
          <ul className="si-claims">
            {shown.stages.map((s) => (
              <li key={s.stage} title={s.jobs.join(", ")}>
                <span className="si-text">{stageLine(s)}</span>
                <span className="si-meta">{s.status === "ran" ? `${s.rowsRead} rows · ${s.costEstimate ? s.costEstimate.toFixed(4) : "no"} cost` : s.status}</span>
              </li>
            ))}
          </ul>
          <p className="lf-dim lf-small">{`${runTotals(shown).modelCalls} model calls in all${shown.by === "run-now" ? " (Run now)" : ""}.`}</p>
          {recent.length > 1 ? (
            <p className="lf-row">
              {recent.map((n) => (
                <button type="button" key={n} className="lf-key is-small" onClick={() => { setNight(n); setPicked(n) }}>
                  {n}
                </button>
              ))}
            </p>
          ) : null}
        </section>
      ) : (
        <div className="lf-empty">
          <b>No night slept yet.</b>
          {enabled ? " The next sleep runs after 3 in the morning, or when you submit Night, or pick a night and run it." : " Turn Sleep on to run the night as stages."}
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
