/**
 * components/Lab/SelfImage/SensorsSheet.tsx — Sensors: every detector, its switch, its weights, its counts and math
 *
 * M4 of `docs/MODELS_AND_SENSORS_PLAN.md` (law 10: see and switch off every reader). Each sensor shows what it reads
 * for, its family, the sources it reads, who made it and its version. Each target (a moda it votes for) shows the
 * weight a person set, the counts at this version (`lib/modas/sensors/counters.ts`), and the update rule with those
 * numbers. The nightly weight step (M6) moves weights a person has not set by hand.
 *
 * The activation switch (M5) sits on top: Off, Shadow (activation runs on each line you send and writes only its
 * trace), On (behaves as Shadow until placement through activation is wired).
 *
 * Under it, last night's calls (M6, `lib/modas/learning/review-run.ts`): proposed sensors whose backtest passed the
 * bar, and live ones gone quiet or weak. Accept switches the sensor on or off (one undo step); No is not asked again
 * until the sensor changes. A proposed sensor shows its backtest line.
 */
"use client"

import { useMemo, useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import { Sheet } from "@/components/Lab/LabFrame"
import { listModas, selfModa, SELF, type Moda, type ModaItemLike } from "@/lib/modas/moda-type"
import { formatLocalDateKey } from "@/lib/date-utils"
import { countsOf, MIN_TRIALS, targetMath, useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { listSensors, type Sensor, type SensorItemLike, type SensorTarget } from "@/lib/modas/sensors/sensor-type"
import { setSensorOn, setTargetWeight } from "@/lib/modas/sensors/sensor-run"
import { ACTIVATION_DEFAULTS, useActivationSettingsStore } from "@/lib/modas/activation/settings"
import { useActivationTraceStore } from "@/lib/modas/activation/trace"
import type { ActivationMode } from "@/lib/modas/activation/types"
import { acceptSensorCall, dismissSensorCall, useSensorReviewStore } from "@/lib/modas/learning/review-run"
import { reviewHeadline } from "@/lib/modas/learning/review"
import { recallCard, useSensorLearnStore } from "@/lib/modas/learning/learn-run"
import { scoreLine } from "@/lib/modas/learning/scorecard"
import { STOP_LINE } from "@/lib/modas/learning/stop"

const BY_LABEL: Record<Sensor["by"], string> = { seed: "seed", told: "made by you", proposed: "proposed by a model", learned: "learned" }

const MODES: { id: ActivationMode; label: string; says: string }[] = [
  { id: "off", label: "Off", says: "Activation does not run." },
  { id: "shadow", label: "Shadow", says: "Runs on each line you send and writes only its trace. Nothing is placed." },
  { id: "on", label: "On", says: "Behaves as Shadow until placement through activation is built." },
]

/** The M5 switch: one person's setting, never a block on a save. */
export function ActivationSwitch() {
  const mode = useActivationSettingsStore((s) => s.overrides.mode ?? ACTIVATION_DEFAULTS.mode)
  const setMode = useActivationSettingsStore((s) => s.setMode)
  const days = useActivationTraceStore((s) => new Set(s.entries.filter((e) => e.mode !== "off").map((e) => e.day)).size)
  const says = MODES.find((m) => m.id === mode)?.says ?? ""
  return (
    <div className="lf-row">
      <span>Activation</span>
      <div className="lf-tabs" role="group" aria-label="Activation">
        {MODES.map((m) => (
          <button data-no95 key={m.id} type="button" aria-pressed={mode === m.id} className={mode === m.id ? "is-on" : undefined} onClick={() => setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <span className="lf-dim lf-small">{`${says} Days traced: ${days} (the report wants 14).`}</span>
    </div>
  )
}

/** Tonight's score, and the pause when neither precision nor recall improved. */
export function SensorScoreLine({ onEdit }: { onEdit: (fn: () => boolean) => void }) {
  const score = useSensorLearnStore((s) => s.lastScore)
  const paused = useSensorLearnStore((s) => s.paused)
  const resume = useSensorLearnStore((s) => s.resume)
  if (!score && !paused) return null
  return (
    <div className="lf-row">
      {score ? <span className="lf-dim lf-small">{scoreLine(score)}</span> : null}
      {paused ? (
        <span className="lf-small">
          {STOP_LINE}{" "}
          <button type="button" className="rk-cap" onClick={() => onEdit(() => (resume(formatLocalDateKey(new Date())), true))}>
            Restart
          </button>
        </span>
      ) : null}
    </div>
  )
}

/** Three silent rows. Nothing, or one subject. A confirmed label is the recall set. */
export function RecallAsk({ modas, onEdit }: { modas: readonly Moda[]; onEdit: (fn: () => boolean) => void }) {
  const sample = useSensorLearnStore((s) => s.sample)
  const confirmed = useSensorLearnStore((s) => s.confirmed)
  const confirm = useSensorLearnStore((s) => s.confirm)
  const rows = recallCard({ sample, confirmed })
  if (!rows.length) return null
  const subjects = [{ id: SELF, title: "You" }, ...modas.filter((m) => m.kind !== "self").slice(0, 4)]
  return (
    <div className="lf-row" role="group" aria-label="Recall">
      <span>Should anything have been noticed in these?</span>
      <ul className="si-claims">
        {rows.map((r) => (
          <li key={r.address}>
            <div>{r.text}</div>
            <div className="lf-row">
              <button type="button" className="rk-cap" onClick={() => onEdit(() => (confirm(r.address, []), true))}>
                Nothing
              </button>
              {subjects.map((m) => (
                <button key={m.id} type="button" className="rk-cap" onClick={() => onEdit(() => (confirm(r.address, [m.id]), true))}>
                  {m.title}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Last night's promote and retire calls. Nothing here is written until Accept. */
export function SensorCalls({ onEdit }: { onEdit: (fn: () => boolean) => void }) {
  const calls = useSensorReviewStore((s) => s.calls)
  const night = useSensorReviewStore((s) => s.night)
  if (!calls.length) return null
  return (
    <div className="lf-row" role="group" aria-label="Last night's sensor calls">
      <span>{`Night of ${night}: ${reviewHeadline(calls)}`}</span>
      <ul className="si-claims">
        {calls.map((c) => (
          <li key={c.id}>
            <div className="lf-row">
              <b>{c.line}</b>
              <button type="button" className="rk-cap" onClick={() => onEdit(() => acceptSensorCall(c.id))}>
                Accept
              </button>
              <button type="button" className="rk-cap" onClick={() => onEdit(() => (dismissSensorCall(c.id), true))}>
                No
              </button>
            </div>
            <div className="lf-dim lf-small">{c.reason}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function modaName(modaId: string, modas: readonly Moda[]): string {
  const me = selfModa(modas)
  if (modaId === SELF || (me && me.id === modaId)) return "You"
  return modas.find((m) => m.id === modaId)?.title ?? modaId
}

function WeightInput({ sensor, target, onSet }: { sensor: Sensor; target: SensorTarget; onSet: (w: number) => void }) {
  const [draft, setDraft] = useState(String(target.weight))
  const commit = () => {
    const n = Number(draft)
    if (Number.isFinite(n) && n !== target.weight) onSet(n)
    else setDraft(String(target.weight))
  }
  return (
    <input
      type="number"
      min={0}
      max={1}
      step={0.05}
      aria-label={`Weight of ${sensor.title} for ${target.modaId}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit()
      }}
    />
  )
}

function SensorRow({ sensor, modas, onEdit }: { sensor: Sensor; modas: readonly Moda[]; onEdit: (fn: () => boolean) => void }) {
  const counts = useSensorCountsStore((s) => s.counts)
  const pinned = useSensorCountsStore((s) => s.pinned)
  const unpin = useSensorCountsStore((s) => s.unpin)
  const backtest = useSensorReviewStore((s) => (sensor.status === "proposed" ? s.backtests[sensor.id] : undefined))
  const on = sensor.status === "live"
  return (
    <li>
      <div className="lf-row">
        <label className="lf-switch">
          <input type="checkbox" checked={on} aria-label={sensor.title} onChange={(e) => onEdit(() => setSensorOn(sensor.id, e.target.checked))} />
          <span>
            <b>{sensor.title}</b>
            <span className="lf-dim">{` · ${sensor.kind}${sensor.polarity === "inhibit" ? " · lowers" : ""}${sensor.family ? ` · family ${sensor.family}` : ""}`}</span>
          </span>
        </label>
        <span className="si-meta">{`${sensor.status} · ${BY_LABEL[sensor.by]} · v${sensor.version}`}</span>
      </div>
      <div className="lf-dim lf-small">
        {`Reads ${sensor.scope.length ? sensor.scope.join(", ") : "every source"} for `}
        <code>{sensor.spec || "nothing yet"}</code>
      </div>
      {backtest && backtest.version === sensor.version ? <div className="lf-dim lf-small">{`Last backtest: ${backtest.line}`}</div> : null}
      {sensor.targets.length ? (
        <table className="lf-table">
          <thead>
            <tr>
              <th>Votes for</th>
              <th>Weight</th>
              <th>Fired</th>
              <th>Hits</th>
              <th>Misses</th>
              <th>Kept</th>
              <th>Dropped</th>
              <th>Counted weight</th>
            </tr>
          </thead>
          <tbody>
            {sensor.targets.map((t) => {
              const c = countsOf(counts, sensor, t.modaId)
              const m = targetMath(t, c)
              return (
                <tr key={t.modaId}>
                  <td>{modaName(t.modaId, modas)}</td>
                  <td>
                    <WeightInput key={`${sensor.version}-${t.weight}`} sensor={sensor} target={t} onSet={(w) => onEdit(() => setTargetWeight(sensor.id, t.modaId, w))} />
                    {pinned[`${sensor.id}|${t.modaId}`] ? (
                      <button type="button" className="rk-cap" onClick={() => onEdit(() => (unpin(sensor.id, t.modaId), true))}>
                        Unpin
                      </button>
                    ) : null}
                  </td>
                  <td>{c.fired}</td>
                  <td>{c.hits}</td>
                  <td>{c.misses}</td>
                  <td>{c.accepted}</td>
                  <td>{c.rejected}</td>
                  <td title={m.enough ? "enough trials to replace the prior" : `fewer than ${MIN_TRIALS} trials: the prior holds`}>
                    <code>{m.line}</code>
                    <span className="lf-dim">{m.enough ? "" : ` · prior ${Math.round(m.prior * 1000) / 1000} holds`}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <div className="lf-dim lf-small">Votes for no subject yet.</div>
      )}
    </li>
  )
}

/** The score, last night's calls, and the recall rows. The morning Tidy-ups step shows the same three. */
export function MorningSensors() {
  const tasks = useTaskStore((s) => s.tasks)
  const modas = useMemo(() => listModas(tasks), [tasks])
  const [, redraw] = useState(0)
  const onEdit = (fn: () => boolean) => {
    if (fn()) redraw((n) => n + 1)
  }
  return (
    <>
      <SensorScoreLine onEdit={onEdit} />
      <SensorCalls onEdit={onEdit} />
      <RecallAsk modas={modas} onEdit={onEdit} />
    </>
  )
}

export function SensorsSheet({ items }: { items: readonly (SensorItemLike & ModaItemLike)[] }) {
  const [, redraw] = useState(0)
  const sensors = useMemo(() => listSensors(items), [items])
  const modas = useMemo(() => listModas(items), [items])
  const live = sensors.filter((s) => s.status === "live").length
  const onEdit = (fn: () => boolean) => {
    if (fn()) redraw((n) => n + 1)
  }
  return (
    <Sheet k="Sensors" aside={`${live} live of ${sensors.length} · weight = (hits + a) / (hits + misses + a + b)`}>
      <ActivationSwitch />
      <SensorScoreLine onEdit={onEdit} />
      <SensorCalls onEdit={onEdit} />
      <RecallAsk modas={modas} onEdit={onEdit} />
      {sensors.length ? (
        <ul className="si-claims">
          {sensors.map((s) => (
            <SensorRow key={`${s.id}-${s.version}-${s.status}`} sensor={s} modas={modas} onEdit={onEdit} />
          ))}
        </ul>
      ) : (
        <div className="lf-empty">
          <b>No sensors yet.</b> A sensor is a small detector that reads one row and says how strongly it points at a
          subject. It never writes a claim. The Told reader writes its patterns here the first time it reads a chat line.
        </div>
      )}
    </Sheet>
  )
}
