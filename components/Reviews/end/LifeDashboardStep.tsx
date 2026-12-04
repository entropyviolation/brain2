/**
 * components/Reviews/end/LifeDashboardStep.tsx — End rite: How's it going?
 *
 * Health / Work / Play / Love, each 0–4 in quarter steps with one sentence.
 * No total and no ideal balance. The last eight values of each area sit
 * beside its gauge. A red light (low, or fell since the last dashboard) asks
 * one question: design or gravity? The answer shows its follow-up line.
 *
 * Saves as you edit to `lib/life-design/store.ts` under the rite's id
 * (`week:2026-W49`), so leaving the rite keeps it. Plan:
 * `docs/LIFE_DESIGN_PLAN.md` section 2.
 */
"use client"

import { useMemo } from "react"
import { Input } from "@/components/ui/input"
import {
  CAUSE_FOLLOW_UP,
  GAUGE_MAX,
  LIFE_AREAS,
  dashboardId,
  gaugeHistory,
  previousDashboard,
  redLights,
  type LifeArea,
  type LifeCause,
  type LifeDashboard,
} from "@/lib/life-design/dashboard"
import { useLifeDesignStore } from "@/lib/life-design/store"
import type { ReviewPeriod } from "@/lib/types"
import "./life-design.css"

export function useLifeDashboard(period: ReviewPeriod, periodKey: string): LifeDashboard | undefined {
  const id = dashboardId(period, periodKey)
  return useLifeDesignStore((s) => s.dashboards.find((d) => d.id === id))
}

function History({ values, current }: { values: { periodKey: string; value: number }[]; current: string }) {
  if (values.length === 0) return null
  return (
    <span className="ld-hist" aria-hidden>
      {values.map((v) => (
        <i
          key={v.periodKey}
          data-now={v.periodKey === current ? "true" : undefined}
          style={{ height: `${Math.max(2, (v.value / GAUGE_MAX) * 100)}%` }}
          title={`${v.periodKey}: ${v.value}`}
        />
      ))}
    </span>
  )
}

export function LifeDashboardStep({ period, periodKey }: { period: ReviewPeriod; periodKey: string }) {
  const all = useLifeDesignStore((s) => s.dashboards)
  const save = useLifeDesignStore((s) => s.saveDashboard)
  const id = dashboardId(period, periodKey)
  const cur = all.find((d) => d.id === id)
  const prev = useMemo(() => previousDashboard(all, period, periodKey), [all, period, periodKey])
  const lights = cur ? redLights(cur, prev) : []
  const unit = period === "quarter" ? "season" : period

  const patch = (fn: (d: LifeDashboard) => LifeDashboard) => {
    const base: LifeDashboard = cur ?? { id, period, periodKey, at: new Date().toISOString(), gauges: {} }
    save({ ...fn(base), at: new Date().toISOString() })
  }
  const setGauge = (area: LifeArea, value: number) => patch((d) => ({ ...d, gauges: { ...d.gauges, [area]: value } }))
  const setNote = (area: LifeArea, value: string) => patch((d) => ({ ...d, notes: { ...d.notes, [area]: value } }))
  const setCause = (area: LifeArea, value: LifeCause | undefined) =>
    patch((d) => {
      const causes = { ...d.causes }
      if (value) causes[area] = value
      else delete causes[area]
      return { ...d, causes }
    })

  return (
    <section className="space-y-3">
      <p className="mr-lede">
        Start where you are. How full is each gauge this {unit}? There is no right balance, and balance is judged
        over weeks, not one day.
      </p>
      <div className="ld-gauges">
        {LIFE_AREAS.map((area) => {
          const value = cur?.gauges[area.id]
          const light = lights.find((l) => l.area === area.id)
          const cause = cur?.causes?.[area.id]
          const history = gaugeHistory(all, period, area.id)
          return (
            <div key={area.id} className="ld-gauge" data-red={light ? "true" : undefined}>
              <div className="ld-gauge-head">
                <span className="ld-gauge-name">{area.label}</span>
                <History values={history} current={periodKey} />
                <span className="ld-gauge-read" aria-hidden>
                  {value != null ? value.toFixed(2).replace(/0$/, "") : "–"}
                </span>
              </div>
              <p className="ld-gauge-hint">{area.hint}</p>
              <input
                type="range"
                className="ld-range"
                min={0}
                max={GAUGE_MAX}
                step={0.25}
                value={value ?? 2}
                data-unset={value == null ? "true" : undefined}
                aria-label={`${area.label} gauge, 0 to 4`}
                onChange={(e) => setGauge(area.id, Number(e.target.value))}
              />
              <Input
                value={cur?.notes?.[area.id] ?? ""}
                onChange={(e) => setNote(area.id, e.target.value)}
                aria-label={`${area.label} in a sentence`}
                placeholder="A sentence on how it is"
              />
              {light ? (
                <div className="ld-red">
                  <span className="mr-carry-label">
                    {light.drop != null ? `Fell ${light.drop} since last ${unit}` : "Red light"}
                  </span>
                  <div className="ld-keyrow" role="group" aria-label={`${area.label}: design or gravity`}>
                    <span className="ld-keylabel">Design or gravity?</span>
                    {(["design", "gravity"] as LifeCause[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="rk-cap rst-own ld-key"
                        aria-pressed={cause === c}
                        onClick={() => setCause(area.id, cause === c ? undefined : c)}
                      >
                        {c === "design" ? "Design" : "Gravity"}
                      </button>
                    ))}
                  </div>
                  {cause ? <p className="ld-q">{CAUSE_FOLLOW_UP[cause]}</p> : null}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}
