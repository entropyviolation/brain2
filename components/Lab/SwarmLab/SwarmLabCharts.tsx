/**
 * components/Lab/SwarmLab/SwarmLabCharts.tsx — Small SVG charts for the Swarm lab: lines with a band, a scatter, bars
 *
 * Plain SVG, no chart library. Axes are hairlines on cool paper; series take the lab's inks.
 */
"use client"

export interface Pt {
  x: number
  y: number
  lo?: number
  hi?: number
}
export interface Series {
  /** What a click on a point names; the name when missing. */
  id?: string
  name: string
  color: string
  points: Pt[]
  dashed?: boolean
}

const W = 640
const H = 260
const M = { l: 44, r: 16, t: 12, b: 34 }

const fmt = (y: number) => `${Math.round(y * 100)}%`

export function LineChart({ series, xLog = true, refs = [], xLabel = "voters in the swarm", yMin = 0, onPoint }: { series: Series[]; xLog?: boolean; refs?: { y: number; label: string; color?: string }[]; xLabel?: string; yMin?: number; onPoint?: (series: string, x: number) => void }) {
  const xs = series.flatMap((s) => s.points.map((p) => p.x))
  if (!xs.length) return <p className="sv-dim sv-small">Nothing to draw yet.</p>
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs, x0 + 1)
  const tx = (x: number) => (xLog ? Math.log(x) - Math.log(x0) : x - x0) / (xLog ? Math.log(x1) - Math.log(x0) || 1 : x1 - x0)
  const X = (x: number) => M.l + tx(x) * (W - M.l - M.r)
  const Y = (y: number) => M.t + (1 - (y - yMin) / (1 - yMin)) * (H - M.t - M.b)
  const ticks = [...new Set(xs)].sort((a, b) => a - b)
  const grid = [0, 0.25, 0.5, 0.75, 1].filter((g) => g >= yMin)
  return (
    <svg className="sl-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="chart">
      {grid.map((g) => (
        <g key={g}>
          <line x1={M.l} x2={W - M.r} y1={Y(g)} y2={Y(g)} className="sl-grid" />
          <text x={M.l - 6} y={Y(g) + 4} textAnchor="end" className="sl-tick">{fmt(g)}</text>
        </g>
      ))}
      {ticks.map((t) => (
        <text key={t} x={X(t)} y={H - M.b + 16} textAnchor="middle" className="sl-tick">{t}</text>
      ))}
      <text x={(M.l + W - M.r) / 2} y={H - 4} textAnchor="middle" className="sl-axis">{xLabel}</text>
      {refs.map((r) => (
        <g key={r.label}>
          <line x1={M.l} x2={W - M.r} y1={Y(r.y)} y2={Y(r.y)} className="sl-ref" style={{ stroke: r.color }} />
          <text x={W - M.r - 4} y={Y(r.y) - 4} textAnchor="end" className="sl-reflabel" style={{ fill: r.color }}>{r.label} {fmt(r.y)}</text>
        </g>
      ))}
      {series.map((s) => {
        const band = s.points.filter((p) => p.lo !== undefined && p.hi !== undefined)
        const d = s.points.map((p, i) => `${i ? "L" : "M"}${X(p.x)},${Y(p.y)}`).join("")
        const area = band.length > 1 ? `${band.map((p, i) => `${i ? "L" : "M"}${X(p.x)},${Y(p.hi!)}`).join("")}${[...band].reverse().map((p) => `L${X(p.x)},${Y(p.lo!)}`).join("")}Z` : ""
        return (
          <g key={s.name}>
            {area && <path d={area} fill={s.color} opacity={0.14} />}
            <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} />
            {s.points.map((p) =>
              onPoint ? (
                <g key={p.x} className="sl-hitdot" role="button" tabIndex={0} onClick={() => onPoint(s.id ?? s.name, p.x)} onKeyDown={(e) => e.key === "Enter" && onPoint(s.id ?? s.name, p.x)}>
                  <circle cx={X(p.x)} cy={Y(p.y)} r={10} fill="transparent" />
                  <circle className="sl-dotv" cx={X(p.x)} cy={Y(p.y)} r={3.5} fill={s.color} />
                  <title>{`${s.name} · ${p.x}: ${fmt(p.y)} · click for the swarms`}</title>
                </g>
              ) : (
                <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r={3} fill={s.color}>
                  <title>{`${s.name} · ${p.x}: ${fmt(p.y)}`}</title>
                </circle>
              ),
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function Legend({ series, onPick }: { series: { id?: string; name: string; color: string; dashed?: boolean }[]; onPick?: (id: string) => void }) {
  return (
    <div className="sl-legend">
      {series.map((s) =>
        onPick ? (
          <button key={s.name} type="button" data-no95 className="sl-hit" onClick={() => onPick(s.id ?? s.name)}>
            <i style={{ background: s.color, opacity: s.dashed ? 0.55 : 1 }} />
            {s.name}
          </button>
        ) : (
          <span key={s.name}>
            <i style={{ background: s.color, opacity: s.dashed ? 0.55 : 1 }} />
            {s.name}
          </span>
        ),
      )}
    </div>
  )
}

/** x and y from 0 to 1, with the diagonal: on it, the swarm and the big model put the same share on the right answer. */
export function Scatter({ points, xLabel, yLabel, onPick }: { points: { x: number; y: number; color: string; title: string }[]; xLabel: string; yLabel: string; onPick?: (i: number) => void }) {
  const S = 300
  const m = 36
  const P = (v: number) => m + v * (S - m - 10)
  const Q = (v: number) => S - m - v * (S - m - 10)
  return (
    <svg className="sl-chart sl-square" viewBox={`0 0 ${S} ${S}`} role="img" aria-label="scatter">
      {[0, 0.5, 1].map((g) => (
        <g key={g}>
          <line x1={P(0)} x2={P(1)} y1={Q(g)} y2={Q(g)} className="sl-grid" />
          <line x1={P(g)} x2={P(g)} y1={Q(0)} y2={Q(1)} className="sl-grid" />
          <text x={P(g)} y={S - m + 14} textAnchor="middle" className="sl-tick">{fmt(g)}</text>
          <text x={m - 4} y={Q(g) + 4} textAnchor="end" className="sl-tick">{fmt(g)}</text>
        </g>
      ))}
      <line x1={P(0)} y1={Q(0)} x2={P(1)} y2={Q(1)} className="sl-ref" />
      <line x1={P(0.5)} y1={Q(0)} x2={P(0.5)} y2={Q(1)} className="sl-half" />
      {points.map((p, i) => (
        <circle key={i} cx={P(p.x)} cy={Q(p.y)} r={4} fill={p.color} opacity={0.8} className={onPick ? "sl-hitdot" : undefined} onClick={onPick && (() => onPick(i))}>
          <title>{p.title}</title>
        </circle>
      ))}
      <text x={(P(0) + P(1)) / 2} y={S - 4} textAnchor="middle" className="sl-axis">{xLabel}</text>
      <text x={10} y={(Q(0) + Q(1)) / 2} textAnchor="middle" className="sl-axis" transform={`rotate(-90 10 ${(Q(0) + Q(1)) / 2})`}>{yLabel}</text>
    </svg>
  )
}

/** Share bars of one line's first picks: the right answer outlined. */
export function ShareBar({ shares, right, inkOf }: { shares: Record<string, number>; right: string; inkOf: (a: string) => string }) {
  const rows = Object.entries(shares).sort((a, b) => b[1] - a[1])
  return (
    <div className="sl-share" title={rows.map(([k, v]) => `${k} ${fmt(v)}`).join(" · ")}>
      {rows.map(([k, v]) => (
        <i key={k} className={k === right ? "is-right" : undefined} style={{ width: `${v * 100}%`, background: k === "(none)" ? "#b5bbc1" : inkOf(k) }}>
          {v >= 0.18 ? `${k} ${fmt(v)}` : ""}
        </i>
      ))}
    </div>
  )
}

/** Histogram of values from 0 to 1. */
export function Hist({ values, bins = 20, mark = 0.5 }: { values: number[]; bins?: number; mark?: number }) {
  const c = Array.from({ length: bins }, () => 0)
  for (const v of values) c[Math.min(bins - 1, Math.floor(v * bins))]!++
  const max = Math.max(1, ...c)
  const w = 300
  const h = 90
  return (
    <svg className="sl-chart sl-hist" viewBox={`0 0 ${w} ${h + 16}`} role="img" aria-label="histogram">
      {c.map((n, i) => (
        <rect key={i} x={(i / bins) * w + 1} width={w / bins - 2} y={h - (n / max) * h} height={(n / max) * h} fill={(i + 0.5) / bins < mark ? "#8f959b" : "#3f9b8f"} />
      ))}
      <line x1={mark * w} x2={mark * w} y1={0} y2={h} className="sl-half" />
      <text x={0} y={h + 13} className="sl-tick">0%</text>
      <text x={w / 2} y={h + 13} textAnchor="middle" className="sl-tick">50%</text>
      <text x={w} y={h + 13} textAnchor="end" className="sl-tick">100%</text>
    </svg>
  )
}
