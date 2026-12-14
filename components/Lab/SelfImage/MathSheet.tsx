/**
 * components/Lab/SelfImage/MathSheet.tsx — Show the math: every number behind a claim's strength
 *
 * M0 of `docs/MODELS_AND_SENSORS_PLAN.md`. Optional, off the daily path: it opens from a claim's Math key or the
 * "Show the math" key in `/lab/self-image`, and starts open when Settings → Show the math is on. In order: the
 * evidence table (one row per link, skipped links with the reason), the formula typeset with live numbers, two
 * plots (confidence against mass, freshness against days), what-if controls, and the half-life table.
 * Sliders are what-if only and save nothing. "Make this my default" writes K or the kind's half-life to
 * `lib/self-image/math-settings.ts`. Stance and trust save only through Right / Wrong and source trust.
 * Every number is the one the code used (`explainClaimStrength`); hover shows it unrounded. Plain SVG.
 * `ChargeMath` is the same layout for one Thread's charge (`explainCharge`), opened from the Charge sheet.
 */
"use client"

import { useMemo, useState } from "react"
import { Sheet } from "@/components/Lab/LabFrame"
import { STANCE_WEIGHTS } from "@/lib/links"
import type { ItemLink, LinkStance } from "@/lib/types"
import type { SourceLike } from "@/lib/belief-strength"
import { CLAIM_KINDS, type ClaimKind } from "@/lib/self-image/claim-type"
import {
  FADE_HALF_LIFE_DAYS,
  claimHolds,
  dayOf,
  explainClaimStrength,
  readClaim,
  type ClaimItemLike,
  type ClaimMathSettings,
  type SelfClaim,
} from "@/lib/self-image/claim"
import { useMathSettingsStore } from "@/lib/self-image/math-settings"
import { OBSERVATION_TRUST } from "@/lib/graph/vault-graph"
import { explainCharge, type Baseline } from "@/lib/charge/score"
import type { ThreadCounts } from "@/lib/charge/indicators"
import "./math-sheet.css"

const STANCES = Object.keys(STANCE_WEIGHTS) as LinkStance[]

/** A number to `d` places, unrounded on hover. */
function N({ v, d = 3 }: { v: number | null | undefined; d?: number }) {
  if (v == null || !Number.isFinite(v)) return <span className="ms-num">–</span>
  return (
    <span className="ms-num" title={String(v)}>
      {v.toFixed(d)}
    </span>
  )
}

interface PlotProps {
  title: string
  xLabel: string
  yLabel: string
  xMax: number
  f: (x: number) => number
  point: { x: number; y: number } | null
  mark: { x: number; label: string }
}

/** y in [0, 1] against x in [0, xMax], with a marked x (K or the half-life) and this claim's point. */
function Plot({ title, xLabel, yLabel, xMax, f, point, mark }: PlotProps) {
  const W = 260
  const H = 150
  const L = 30
  const B = 24
  const sx = (x: number) => L + (x / xMax) * (W - L - 8)
  const sy = (y: number) => H - B - y * (H - B - 10)
  const path = Array.from({ length: 81 }, (_, i) => {
    const x = (i / 80) * xMax
    return `${i ? "L" : "M"}${sx(x).toFixed(1)},${sy(f(x)).toFixed(1)}`
  }).join(" ")
  return (
    <figure className="ms-plot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {[0, 0.25, 0.5, 0.75, 1].map((y) => (
          <line key={y} className="ms-grid" x1={L} x2={W - 8} y1={sy(y)} y2={sy(y)} />
        ))}
        <line className="ms-axis" x1={L} x2={W - 8} y1={sy(0)} y2={sy(0)} />
        <line className="ms-axis" x1={L} x2={L} y1={sy(0)} y2={sy(1)} />
        <text className="ms-tick" x={L - 4} y={sy(1) + 3} textAnchor="end">1</text>
        <text className="ms-tick" x={L - 4} y={sy(0.5) + 3} textAnchor="end">.5</text>
        <text className="ms-tick" x={L - 4} y={sy(0) + 3} textAnchor="end">0</text>
        <line className="ms-mark" x1={sx(mark.x)} x2={sx(mark.x)} y1={sy(0)} y2={sy(f(mark.x))} />
        <line className="ms-mark" x1={L} x2={sx(mark.x)} y1={sy(f(mark.x))} y2={sy(f(mark.x))} />
        <text className="ms-tick" x={sx(mark.x)} y={H - B + 12} textAnchor="middle">{mark.label}</text>
        <path className="ms-curve" d={path} />
        {point ? <circle className="ms-point" cx={sx(Math.min(point.x, xMax))} cy={sy(point.y)} r={3.5} /> : null}
        <text className="ms-tick" x={W - 8} y={H - 4} textAnchor="end">{xLabel}</text>
        <text className="ms-tick" x={L + 2} y={8}>{yLabel}</text>
      </svg>
      <figcaption>{title}</figcaption>
    </figure>
  )
}

interface WhatIf {
  K?: number
  halfLife?: number
  stance: Record<string, LinkStance>
  trust: Record<string, number>
}

const EMPTY: WhatIf = { stance: {}, trust: {} }

/** One claim's math. `rows` names Stream addresses with the row's text where it is known. */
function ClaimMath({ claim, sources, settings, rows }: { claim: SelfClaim; sources: SourceLike[]; settings: ClaimMathSettings; rows: ReadonlyMap<string, string> }) {
  const [w, setW] = useState<WhatIf>(EMPTY)
  const setHalfLife = useMathSettingsStore((s) => s.setHalfLife)
  const setK = useMathSettingsStore((s) => s.setEvidenceHalfMass)
  const now = useMemo(() => new Date(), [])
  const titleById = useMemo(() => new Map(sources.map((s) => [s.id, (s as { title?: string }).title ?? s.id])), [sources])

  const evidence: ItemLink[] = useMemo(() => claim.evidence.map((l) => (w.stance[l.id] ? { ...l, stance: w.stance[l.id] } : l)), [claim.evidence, w.stance])
  const live: ClaimMathSettings = {
    ...settings,
    evidenceHalfMass: w.K ?? settings.evidenceHalfMass,
    halfLives: w.halfLife ? { ...settings.halfLives, [claim.kind]: w.halfLife } : settings.halfLives,
  }
  const e = explainClaimStrength({ ...claim, evidence }, now, sources, { ...live, trustOverrides: w.trust })
  const ev = e.evidence
  const changed = w.K !== undefined || w.halfLife !== undefined || Object.keys(w.stance).length > 0 || Object.keys(w.trust).length > 0

  const quote = (targetId: string) => rows.get(targetId) ?? titleById.get(targetId) ?? targetId

  return (
    <div className="ms-claim">
      <p className="ms-title">
        <b>{claim.title}</b> <span className="lf-dim lf-small">· {claim.kind} · {claim.order} · seen last {claim.seenLast ?? "never (does not fade)"}</span>
      </p>

      <h4 className="ms-h">1 · Evidence</h4>
      <table className="lf-table ms-terms">
        <thead>
          <tr>
            <th>Row or source</th>
            <th>Relation</th>
            <th>Stance</th>
            <th>sign</th>
            <th>Trust</th>
            <th>signed = sign × trust</th>
            <th>mass = |signed|</th>
          </tr>
        </thead>
        <tbody>
          {ev.terms.map((t) => (
            <tr key={t.linkId} className={t.skipped ? "is-skipped" : undefined}>
              <td className="ms-quote" title={t.targetId}>
                {quote(t.targetId)}
                {t.skipped ? <span className="lf-dim lf-small"> · skipped: {t.skipReason === "unknown-source" ? "source not in the vault" : "not an evidence relation"}</span> : null}
              </td>
              <td className="lf-dim">{t.relation}</td>
              <td>
                <select
                  aria-label={`Stance for ${t.targetId}`}
                  value={t.stance}
                  onChange={(ev2) => setW((p) => ({ ...p, stance: { ...p.stance, [t.linkId]: ev2.target.value as LinkStance } }))}
                >
                  {STANCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </td>
              <td><N v={t.sign} d={2} /></td>
              <td>
                {t.skipped ? (
                  "–"
                ) : (
                  <span className="ms-dial">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      aria-label={`Trust for ${t.targetId}`}
                      value={t.trust}
                      onChange={(ev2) => setW((p) => ({ ...p, trust: { ...p.trust, [t.targetId]: Number(ev2.target.value) } }))}
                    />
                    <N v={t.trust} d={2} /> <span className="lf-dim lf-small">{t.trustFrom}</span>
                  </span>
                )}
              </td>
              <td><N v={t.signed} /></td>
              <td><N v={t.mass} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 className="ms-h">2 · The formula</h4>
      <div className="ms-formula" aria-label="The formula">
        <div>net = Σ signed = <N v={ev.net} /></div>
        <div>mass = Σ |signed| = <N v={ev.mass} /></div>
        <div>direction = net / mass = <N v={ev.direction} /></div>
        <div>
          confidence = mass / (mass + K) = <N v={ev.mass} /> / (<N v={ev.mass} /> + <N v={ev.K} d={2} />) = <N v={ev.confidence} />
        </div>
        <div>
          strength = 0.5 + 0.5 × direction × confidence = <N v={e.rawStrength} />
          {ev.mass <= 0 ? <span className="lf-dim"> (no evidence mass, so 0.5)</span> : null}
        </div>
        <div>
          shown = 0.5 + (strength − 0.5) × 0.5<sup>days / halfLife</sup> = 0.5 + (<N v={e.rawStrength} /> − 0.5) × 0.5
          <sup>
            <N v={e.daysSinceSeen} d={1} /> / <N v={e.halfLifeDays} d={0} />
          </sup>{" "}
          = <b><N v={e.finalStrength} /></b>
        </div>
        <div className="lf-dim lf-small">freshness = <N v={e.freshness} /> · half-life from {e.halfLifeFrom}{changed ? " · what-if, not saved" : ""}</div>
      </div>

      <h4 className="ms-h">3 · Plots</h4>
      <div className="ms-plots">
        <Plot
          title="Confidence against mass"
          xLabel="mass"
          yLabel="confidence"
          xMax={Math.max(4 * ev.K, ev.mass * 1.3, 1)}
          f={(m) => m / (m + ev.K)}
          point={{ x: ev.mass, y: ev.confidence }}
          mark={{ x: ev.K, label: `K = ${ev.K.toFixed(2)}` }}
        />
        <Plot
          title="Freshness against days"
          xLabel="days"
          yLabel="freshness"
          xMax={Math.max(3 * e.halfLifeDays, (e.daysSinceSeen ?? 0) * 1.3, 1)}
          f={(d) => Math.pow(0.5, d / e.halfLifeDays)}
          point={e.daysSinceSeen == null ? null : { x: e.daysSinceSeen, y: e.freshness }}
          mark={{ x: e.halfLifeDays, label: `half-life ${e.halfLifeDays}` }}
        />
      </div>

      <h4 className="ms-h">4 · What if</h4>
      <div className="ms-controls">
        <label className="ms-dial">
          <span>K</span>
          <input type="range" min={0.1} max={5} step={0.1} aria-label="K" value={ev.K} onChange={(x) => setW((p) => ({ ...p, K: Number(x.target.value) }))} />
          <N v={ev.K} d={1} />
          <button type="button" className="lf-key is-small" disabled={w.K === undefined} onClick={() => setK(w.K ?? null)}>
            Make this my default
          </button>
        </label>
        <label className="ms-dial">
          <span>{claim.kind} half-life</span>
          <input
            type="range"
            min={1}
            max={Math.max(1460, e.halfLifeDays)}
            step={1}
            aria-label="Half-life"
            value={e.halfLifeDays}
            onChange={(x) => setW((p) => ({ ...p, halfLife: Number(x.target.value) }))}
          />
          <N v={e.halfLifeDays} d={0} /> days
          <button type="button" className="lf-key is-small" disabled={w.halfLife === undefined} onClick={() => setHalfLife(claim.kind, w.halfLife ?? null)}>
            Make this my default
          </button>
        </label>
        <button type="button" className="lf-key is-small" disabled={!changed} onClick={() => setW(EMPTY)}>
          Back to the saved numbers
        </button>
      </div>
    </div>
  )
}

/** Every kind, its default and your override, how many claims and how many have almost faded. */
function HalfLifeTable({ claims, sources, settings }: { claims: SelfClaim[]; sources: SourceLike[]; settings: ClaimMathSettings }) {
  const halfLives = useMathSettingsStore((s) => s.halfLives)
  const setHalfLife = useMathSettingsStore((s) => s.setHalfLife)
  const K = useMathSettingsStore((s) => s.evidenceHalfMass)
  const setK = useMathSettingsStore((s) => s.setEvidenceHalfMass)
  const obs = useMathSettingsStore((s) => s.observationTrust)
  const setObs = useMathSettingsStore((s) => s.setObservationTrust)
  const counts = useMemo(() => {
    const now = new Date()
    const out = new Map<ClaimKind, { n: number; faded: number }>()
    for (const c of claims) {
      const s = explainClaimStrength(c, now, sources, settings).finalStrength
      const row = out.get(c.kind) ?? { n: 0, faded: 0 }
      row.n += 1
      if (Math.abs(s - 0.5) <= 0.05) row.faded += 1
      out.set(c.kind, row)
    }
    return out
  }, [claims, sources, settings])
  const num = (v: string) => (v.trim() === "" ? null : Number(v))
  return (
    <>
      <h4 className="ms-h">5 · Half-lives and settings</h4>
      <table className="lf-table ms-halflives">
        <thead>
          <tr>
            <th>Kind</th>
            <th>Default (days)</th>
            <th>Yours</th>
            <th>Claims</th>
            <th title="Shown strength within 0.05 of 0.5">Almost faded</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {CLAIM_KINDS.map((k) => (
            <tr key={k}>
              <td>{k}</td>
              <td className="ms-num">{FADE_HALF_LIFE_DAYS[k]}</td>
              <td>
                <input
                  type="number"
                  min={0.1}
                  step={1}
                  className="ms-in"
                  aria-label={`Half-life for ${k}`}
                  value={halfLives[k] ?? ""}
                  placeholder={String(FADE_HALF_LIFE_DAYS[k])}
                  onChange={(x) => setHalfLife(k, num(x.target.value))}
                />
              </td>
              <td className="ms-num">{counts.get(k)?.n ?? 0}</td>
              <td className="ms-num">{counts.get(k)?.faded ?? 0}</td>
              <td>
                <button type="button" className="lf-key is-small" disabled={halfLives[k] == null} onClick={() => setHalfLife(k, null)}>
                  Reset
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td>K (evidence half-mass)</td>
            <td className="ms-num">1</td>
            <td>
              <input type="number" min={0.01} step={0.1} className="ms-in" aria-label="K" value={K ?? ""} placeholder="1" onChange={(x) => setK(num(x.target.value))} />
            </td>
            <td colSpan={2} />
            <td>
              <button type="button" className="lf-key is-small" disabled={K == null} onClick={() => setK(null)}>
                Reset
              </button>
            </td>
          </tr>
          <tr>
            <td>Observation trust</td>
            <td className="ms-num">{OBSERVATION_TRUST}</td>
            <td>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                className="ms-in"
                aria-label="Observation trust"
                value={obs ?? ""}
                placeholder={String(OBSERVATION_TRUST)}
                onChange={(x) => setObs(num(x.target.value))}
              />
            </td>
            <td colSpan={2} />
            <td>
              <button type="button" className="lf-key is-small" disabled={obs == null} onClick={() => setObs(null)}>
                Reset
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  )
}

export interface MathSheetProps {
  /** Claim items (non-claims are skipped). */
  items: readonly ClaimItemLike[]
  /** Items that lend trust to item-id evidence. */
  sources: SourceLike[]
  settings: ClaimMathSettings
  /** Stream address → row text, for quoting the evidence. */
  rows: ReadonlyMap<string, string>
  pickedId: string | null
  onPick: (id: string | null) => void
  onClose: () => void
}

export function MathSheet({ items, sources, settings, rows, pickedId, onPick, onClose }: MathSheetProps) {
  const claims = useMemo(() => {
    const today = dayOf(new Date())
    return items.map(readClaim).filter((c): c is SelfClaim => !!c && claimHolds(c, today) && !c.correction)
  }, [items])
  const picked = claims.find((c) => c.id === pickedId) ?? null
  return (
    <Sheet
      k="The math"
      className="ms-sheet"
      aside={
        <span className="lf-row">
          <select aria-label="Claim" value={picked?.id ?? ""} onChange={(e) => onPick(e.target.value || null)}>
            <option value="">Pick a claim</option>
            {claims.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title.slice(0, 70)}
              </option>
            ))}
          </select>
          <button type="button" className="lf-key is-small" onClick={onClose}>
            Hide the math
          </button>
        </span>
      }
    >
      {picked ? (
        <ClaimMath key={picked.id} claim={picked} sources={sources} settings={settings} rows={rows} />
      ) : (
        <p className="lf-dim lf-small">Press Math on a claim, or pick one, to see every number behind its strength.</p>
      )}
      <HalfLifeTable claims={claims} sources={sources} settings={settings} />
    </Sheet>
  )
}

/** One Thread's charge, term by term: count, your median and spread, and the three gates. */
export function ChargeMath({ thread, baseline }: { thread: Pick<ThreadCounts, "counts">; baseline: Baseline }) {
  const e = explainCharge(thread, baseline)
  const gate = (ok: boolean) => (ok ? "passes" : "not met")
  return (
    <div className="ms-claim" aria-label="Charge math">
      <table className="lf-table ms-terms">
        <thead>
          <tr>
            <th>Indicator</th>
            <th>count</th>
            <th>your median</th>
            <th>spread</th>
            <th>term = (count − median) / spread</th>
          </tr>
        </thead>
        <tbody>
          {e.terms.map((t) => (
            <tr key={t.indicator} className={t.above ? undefined : "is-skipped"}>
              <td>{t.indicator}{t.above ? "" : <span className="lf-dim lf-small"> · not above the median</span>}</td>
              <td><N v={t.count} d={0} /></td>
              <td><N v={t.median} d={2} /></td>
              <td><N v={t.spread} d={2} /></td>
              <td><N v={t.term} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ms-formula">
        <div>charge = Σ term = <N v={e.rawCharge} /> → <b><N v={e.charge} d={2} /></b></div>
        <div>Threads in play ≥ {e.thresholds.minBaseline}: {baseline.threads}, {gate(e.gates.baseline)}</div>
        <div>charge ≥ {e.thresholds.chargeMin}: {gate(e.gates.charge)}</div>
        <div>indicators above ≥ {e.thresholds.minIndicators}: {e.above.length}, {gate(e.gates.indicators)}</div>
        <div><b>{e.charged ? "Charged" : "Not charged"}</b></div>
      </div>
    </div>
  )
}
