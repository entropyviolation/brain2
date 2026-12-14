/**
 * components/Lab/SelfImage/SensorsSheet.tsx — Sensors: every detector, its switch, its weights, its counts and math
 *
 * M4 of `docs/MODELS_AND_SENSORS_PLAN.md` (law 10: see and switch off every reader). Each sensor shows what it reads
 * for, its family, the sources it reads, who made it and its version. Each target (a moda it votes for) shows the
 * weight a person set, the counts at this version (`lib/modas/sensors/counters.ts`), and the update rule with those
 * numbers. The rule changes nothing yet: weights move only by a person's hand until learning lands (M6, Planned).
 */
"use client"

import { useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { listModas, selfModa, SELF, type Moda, type ModaItemLike } from "@/lib/modas/moda-type"
import { countsOf, MIN_TRIALS, targetMath, useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { listSensors, type Sensor, type SensorItemLike, type SensorTarget } from "@/lib/modas/sensors/sensor-type"
import { setSensorOn, setTargetWeight } from "@/lib/modas/sensors/sensor-run"

const BY_LABEL: Record<Sensor["by"], string> = { seed: "seed", told: "made by you", proposed: "proposed by a model", learned: "learned" }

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
