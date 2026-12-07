/**
 * components/Lab/SwarmLab/SwarmLab.tsx — The Swarm lab: build, run and read swarm experiments on simulated lines
 *
 * Left rail: 01 data (stored datasets: the pool the swarms are drawn from), 02 filter (contexts, models,
 * temperature), 03 reference (one big model to hold the swarm against), 04 swarm (sizes, draws, seed, rule,
 * verdict rule). Tabs: Scaling, Swarm vs big, Agreement, Lines, Models, Theory, New run.
 * A swarm of N is N recorded samples of a line, drawn again for every size: no model is called to read a dataset.
 * New run calls Ollama (this Mac, or a tunnel to a rented GPU) and stores every sample under `data/swarm-lab/`.
 * Engine: `lib/swarm-lab/`. Esc goes back to the swarm vote.
 */
"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { listOllamaModels } from "@/lib/bim-flow/ollama"
import { calibration, compare, health, pools, scaling, shares, type Rule } from "@/lib/swarm-lab/analyze"
import { runPlan } from "@/lib/swarm-lab/call"
import { jobsOf, planWarnings, VARIANTS } from "@/lib/swarm-lab/plan"
import { crowdCurve, majority } from "@/lib/swarm-lab/theory"
import type { SwarmDataset, SwarmDatasetHead, SwarmPlan, SwarmSample, VoterGroup } from "@/lib/swarm-lab/types"
import { VOTE_POINTS } from "@/lib/swarm-vote/points"
import { inkOf, pct } from "@/components/Lab/SwarmVote/SwarmVoteParts"
import { Hist, Legend, LineChart, Scatter, ShareBar, type Series } from "./SwarmLabCharts"
import "@/components/Lab/SwarmVote/swarm-vote-lab.css"
import "./swarm-lab.css"

type Tab = "scaling" | "big" | "agree" | "lines" | "models" | "theory" | "run"
const TABS: [Tab, string][] = [
  ["scaling", "Scaling"],
  ["big", "Swarm vs big"],
  ["agree", "Agreement"],
  ["lines", "Lines"],
  ["models", "Models"],
  ["theory", "Theory"],
  ["run", "New run"],
]
const POINT_IDS = VOTE_POINTS.map((p) => p.id)
const pointInk = (id: string) => inkOf(id, POINT_IDS)
const pointName = (id: string) => VOTE_POINTS.find((p) => p.id === id)?.name ?? id
const isBinary = (id: string) => (VOTE_POINTS.find((p) => p.id === id)?.actions.length ?? 0) === 2
const KEY = "swarm-lab-v1"

interface Settings {
  pool: string[]
  models: string[]
  temps: number[]
  points: string[]
  refSet: string
  refModel: string
  sizes: string
  draws: number
  seed: number
  rule: Rule
  clearAgreement: number
  clearMargin: number
  calN: number
}
const DEFAULTS: Settings = { pool: [], models: [], temps: [], points: [], refSet: "", refModel: "", sizes: "1, 3, 5, 10, 25, 50", draws: 40, seed: 7, rule: "borda", clearAgreement: 0.7, clearMargin: 0.3, calN: 10 }

function useStored<T>(key: string, init: T): [T, (f: (t: T) => T) => void] {
  const [v, setV] = useState<T>(init)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw) setV({ ...init, ...JSON.parse(raw) })
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return [
    v,
    (f) =>
      setV((old) => {
        const next = f(old)
        try {
          localStorage.setItem(key, JSON.stringify(next))
        } catch {}
        return next
      }),
  ]
}

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])

export function SwarmLab() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>("scaling")
  const [s, set] = useStored<Settings>(KEY, DEFAULTS)
  const [heads, setHeads] = useState<SwarmDatasetHead[] | null>(null)
  const [loaded, setLoaded] = useState<Record<string, SwarmDataset>>({})
  const [err, setErr] = useState("")

  const loadHeads = () =>
    fetch("/api/swarm-lab")
      .then((r) => r.json())
      .then((b) => (b.ok ? setHeads(b.datasets) : setErr(b.error ?? "Could not list datasets")))
      .catch(() => setErr("The /api/swarm-lab route did not answer."))
  useEffect(() => {
    void loadHeads()
  }, [])

  // Load any dataset the pool or the reference names.
  const want = useMemo(() => [...new Set([...s.pool, s.refSet].filter(Boolean))], [s.pool, s.refSet])
  useEffect(() => {
    for (const id of want) {
      if (loaded[id]) continue
      void fetch(`/api/swarm-lab?id=${encodeURIComponent(id)}`)
        .then((r) => r.json())
        .then((b) => b.ok && setLoaded((m) => ({ ...m, [id]: b.dataset })))
    }
  }, [want, loaded])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const a = document.activeElement as HTMLElement | null
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return a.blur()
      router.push("/lab/swarm-vote")
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [router])

  const poolAll = useMemo(() => s.pool.flatMap((id) => loaded[id]?.samples ?? []), [s.pool, loaded])
  const poolModels = useMemo(() => [...new Set(poolAll.map((x) => x.model))].sort(), [poolAll])
  const poolTemps = useMemo(() => [...new Set(poolAll.map((x) => x.temperature))].sort((a, b) => a - b), [poolAll])
  const poolPoints = useMemo(() => POINT_IDS.filter((p) => poolAll.some((x) => x.point === p)), [poolAll])
  const keep = (x: SwarmSample) => (!s.models.length || s.models.includes(x.model)) && (!s.temps.length || s.temps.includes(x.temperature)) && (!s.points.length || s.points.includes(x.point))
  const samples = useMemo(() => poolAll.filter(keep), [poolAll, s.models, s.temps, s.points]) // eslint-disable-line react-hooks/exhaustive-deps
  const refAll = loaded[s.refSet]?.samples ?? []
  const refModels = [...new Set(refAll.map((x) => x.model))].sort()
  const ref = useMemo(() => refAll.filter((x) => x.model === s.refModel && (!s.points.length || s.points.includes(x.point))), [refAll, s.refModel, s.points])

  const sizes = useMemo(() => [...new Set(s.sizes.split(/[\s,]+/).map(Number).filter((n) => n >= 1 && n <= 500))].sort((a, b) => a - b), [s.sizes])
  const opts = { draws: s.draws, seed: s.seed, rule: s.rule, tally: { clearAgreement: s.clearAgreement, clearMargin: s.clearMargin } }
  const byPoint = useMemo(() => {
    const m = new Map<string, ReturnType<typeof pools>>()
    for (const p of pools(samples)) m.set(p.point, [...(m.get(p.point) ?? []), p])
    return m
  }, [samples])
  const scale = useMemo(() => [...byPoint.entries()].map(([point, ps]) => ({ point, lines: ps.length, perLine: Math.round(ps.reduce((a, p) => a + p.samples.length, 0) / ps.length), rows: scaling(ps, sizes, opts) })), [byPoint, sizes, s.draws, s.seed, s.rule, s.clearAgreement, s.clearMargin]) // eslint-disable-line react-hooks/exhaustive-deps
  const refAcc = (point: string) => {
    const xs = ref.filter((x) => x.point === point)
    return xs.length ? xs.filter((x) => !x.error && x.ranking[0] === x.expected).length / xs.length : null
  }

  return (
    <div className="sv-page">
      <div className="sv-board sl-board">
        <header className="sv-top">
          <a className="sv-back" href="/lab/swarm-vote" data-no95>
            ← Swarm vote
          </a>
          <div className="sv-title">
            <h1>SWARM LAB</h1>
            <p>Many small voters against one big model, on labelled simulated lines. Draws swarms from recorded samples; calls models only in New run.</p>
          </div>
          <nav className="sv-tabs" role="tablist">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" data-no95 aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>
        </header>
        <div className="sv-cols">
          <aside className="sv-side">
            <section>
              <h2>
                <span>01</span> Data <em>the pool swarms are drawn from</em>
                <span className="sv-mini">
                  <button type="button" data-no95 onClick={() => void loadHeads()}>reload</button>
                </span>
              </h2>
              {err && <p className="sl-err">{err}</p>}
              {!heads && !err && <p className="sv-dim sv-small">Loading…</p>}
              <div className="sl-sets">
                {heads?.map((h) => (
                  <label key={h.id} className={`sl-set${s.pool.includes(h.id) ? " is-on" : ""}`}>
                    <input type="checkbox" checked={s.pool.includes(h.id)} onChange={() => set((o) => ({ ...o, pool: toggle(o.pool, h.id) }))} />
                    <span>
                      <b>{h.title}</b>
                      <small>
                        {h.n} samples · {h.models.length} model{h.models.length === 1 ? "" : "s"} · {h.where ?? h.origin} · {h.at.slice(0, 10)}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            </section>
            <section>
              <h2>
                <span>02</span> Filter <em>{samples.length} samples</em>
              </h2>
              <p className="sv-k">Contexts</p>
              <div className="sl-chips">
                {poolPoints.map((p) => (
                  <button key={p} type="button" data-no95 className={`sl-chip${!s.points.length || s.points.includes(p) ? " is-on" : ""}`} style={{ "--ink": pointInk(p) } as React.CSSProperties} onClick={() => set((o) => ({ ...o, points: toggle(o.points, p) }))}>
                    {pointName(p)}
                  </button>
                ))}
              </div>
              <p className="sv-k">Models in the swarm</p>
              <div className="sl-chips">
                {poolModels.map((m) => (
                  <button key={m} type="button" data-no95 className={`sl-chip${!s.models.length || s.models.includes(m) ? " is-on" : ""}`} onClick={() => set((o) => ({ ...o, models: toggle(o.models, m) }))}>
                    {m}
                  </button>
                ))}
              </div>
              <p className="sv-k">Temperature</p>
              <div className="sl-chips">
                {poolTemps.map((t) => (
                  <button key={t} type="button" data-no95 className={`sl-chip${!s.temps.length || s.temps.includes(t) ? " is-on" : ""}`} onClick={() => set((o) => ({ ...o, temps: toggle(o.temps, t) }))}>
                    {t}
                  </button>
                ))}
              </div>
              <p className="sv-dim sv-small">Nothing picked means all. Several models in one pool make a mixed swarm: each draw takes samples from any of them.</p>
            </section>
            <section>
              <h2>
                <span>03</span> Reference <em>one big model</em>
              </h2>
              <select value={s.refSet} onChange={(e) => set((o) => ({ ...o, refSet: e.target.value, refModel: "" }))}>
                <option value="">No reference</option>
                {heads?.map((h) => (
                  <option key={h.id} value={h.id}>{h.title}</option>
                ))}
              </select>
              {s.refSet && (
                <select value={s.refModel} onChange={(e) => set((o) => ({ ...o, refModel: e.target.value }))}>
                  <option value="">Pick a model</option>
                  {refModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
              {ref.length > 0 && <p className="sv-dim sv-small">{ref.length} reference samples, every temperature in that set.</p>}
            </section>
            <section>
              <h2>
                <span>04</span> Swarm
              </h2>
              <label className="sl-field">
                Sizes <input value={s.sizes} onChange={(e) => set((o) => ({ ...o, sizes: e.target.value }))} />
              </label>
              <div className="sl-row2">
                <label className="sl-field">
                  Draws <input type="number" min={1} max={400} value={s.draws} onChange={(e) => set((o) => ({ ...o, draws: Math.max(1, Number(e.target.value) || 1) }))} />
                </label>
                <label className="sl-field">
                  Seed <input type="number" value={s.seed} onChange={(e) => set((o) => ({ ...o, seed: Number(e.target.value) || 0 }))} />
                </label>
              </div>
              <div className="sl-chips">
                {(["borda", "plurality"] as Rule[]).map((r) => (
                  <button key={r} type="button" data-no95 className={`sl-chip${s.rule === r ? " is-on" : ""}`} onClick={() => set((o) => ({ ...o, rule: r }))}>
                    {r === "borda" ? "Borda (app)" : "Plurality"}
                  </button>
                ))}
              </div>
              <label className="sl-field">
                Clear at agreement ≥ {s.clearAgreement.toFixed(2)}
                <input type="range" min={0} max={1} step={0.05} value={s.clearAgreement} onChange={(e) => set((o) => ({ ...o, clearAgreement: Number(e.target.value) }))} />
              </label>
              <label className="sl-field">
                and margin ≥ {s.clearMargin.toFixed(2)}
                <input type="range" min={0} max={1} step={0.05} value={s.clearMargin} onChange={(e) => set((o) => ({ ...o, clearMargin: Number(e.target.value) }))} />
              </label>
            </section>
          </aside>
          <main className="sl-main">
            {tab !== "theory" && tab !== "run" && !samples.length && (
              <div className="sl-empty">
                <p>Pick one or more datasets in 01 to fill the pool. Every sample is one model asked one labelled line once.</p>
                <p className="sv-dim">No data yet? Open New run, or run a plan from the terminal: <code>npx tsx scripts/swarm-lab-run.mts plan.json</code>.</p>
              </div>
            )}
            {tab === "scaling" && samples.length > 0 && <ScalingTab scale={scale} refAcc={refAcc} refModel={s.refModel} />}
            {tab === "big" && samples.length > 0 && <BigTab samples={samples} ref={ref} refModel={s.refModel} />}
            {tab === "agree" && samples.length > 0 && <AgreeTab byPoint={byPoint} n={s.calN} setN={(n) => set((o) => ({ ...o, calN: n }))} rule={s.rule} seed={s.seed} draws={s.draws} />}
            {tab === "lines" && samples.length > 0 && <LinesTab samples={samples} ref={ref} />}
            {tab === "models" && samples.length > 0 && <ModelsTab samples={[...samples, ...ref]} />}
            {tab === "theory" && <TheoryTab byPoint={byPoint} sizes={sizes} />}
            {tab === "run" && <RunTab onSaved={(id) => { void loadHeads(); set((o) => ({ ...o, pool: [...new Set([...o.pool, id])] })) }} />}
          </main>
        </div>
      </div>
    </div>
  )
}

/* ── Scaling ─────────────────────────────────────────────────────────────── */

function ScalingTab({ scale, refAcc, refModel }: { scale: { point: string; lines: number; perLine: number; rows: ReturnType<typeof scaling> }[]; refAcc: (p: string) => number | null; refModel: string }) {
  const series: Series[] = scale.map((x) => ({ name: pointName(x.point), color: pointInk(x.point), points: x.rows.map((r) => ({ x: r.n, y: r.accuracy, lo: r.lo, hi: r.hi })) }))
  const one = scale.length === 1 ? refAcc(scale[0]!.point) : null
  return (
    <div className="sl-tab">
      <h3>Accuracy as the swarm grows</h3>
      <p className="sv-dim sv-small">Each point is the mean over the draws; the band runs from the 10th to the 90th percentile. A size past a line's sample count re-uses samples.</p>
      <LineChart series={series} refs={one !== null ? [{ y: one, label: refModel, color: "#2b3036" }] : []} />
      <Legend series={series} />
      <table className="sl-table">
        <thead>
          <tr>
            <th>Context</th>
            <th>Lines</th>
            <th>N</th>
            <th>Right</th>
            <th>Spread</th>
            <th>Clear</th>
            <th>Right when clear</th>
            <th>Lost ballots</th>
            <th>{refModel || "Reference"}</th>
          </tr>
        </thead>
        <tbody>
          {scale.flatMap((x) =>
            x.rows.map((r, i) => (
              <tr key={`${x.point}-${r.n}`} className={i === 0 ? "is-first" : ""}>
                <td>{i === 0 && <span className="sl-dot" style={{ background: pointInk(x.point) }} />}{i === 0 ? pointName(x.point) : ""}</td>
                <td className="sv-num">{i === 0 ? `${x.lines} × ${x.perLine}` : ""}</td>
                <td className="sv-num">{r.n}</td>
                <td className="sv-num"><b>{pct(r.accuracy)}</b></td>
                <td className="sv-num sv-dim">{pct(r.lo)}–{pct(r.hi)}</td>
                <td className="sv-num">{pct(r.clearRate)}</td>
                <td className="sv-num">{r.clearRate ? pct(r.rightWhenClear) : "–"}</td>
                <td className={`sv-num${r.lost > 0.1 ? " sl-warn" : ""}`}>{pct(r.lost)}</td>
                <td className="sv-num">{i === 0 ? (refAcc(x.point) === null ? "–" : pct(refAcc(x.point)!)) : ""}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  )
}

/* ── Swarm vs big ────────────────────────────────────────────────────────── */

function BigTab({ samples, ref, refModel }: { samples: SwarmSample[]; ref: SwarmSample[]; refModel: string }) {
  const rows = useMemo(() => compare(pools(samples), pools(ref)), [samples, ref])
  if (!ref.length) return <div className="sl-empty"><p>Pick a reference model in 03. Best is the same lines asked several times at a nonzero temperature, so the big model has a spread of its own.</p></div>
  if (!rows.length) return <div className="sl-empty"><p>The reference has none of the pool's lines.</p></div>
  const mean = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0) / rows.length
  const swarmMaj = mean((r) => (r.swarmTop === r.expected ? 1 : 0))
  const refMaj = mean((r) => (r.refTop === r.expected ? 1 : 0))
  const sameTop = mean((r) => (r.swarmTop === r.refTop ? 1 : 0))
  const flip = rows.filter((r) => r.swarmTop !== r.expected && r.refTop === r.expected)
  return (
    <div className="sl-tab">
      <h3>Does a crowd of small voters land where the big model lands?</h3>
      <div className="sl-stats">
        <Stat k="Swarm majority right" v={pct(swarmMaj)} />
        <Stat k={`${refModel} majority right`} v={pct(refMaj)} />
        <Stat k="Same top answer" v={pct(sameTop)} />
        <Stat k="Mean distance (TV)" v={mean((r) => r.tv).toFixed(2)} />
      </div>
      <div className="sl-two">
        <Scatter
          points={rows.map((r) => ({ x: r.swarmRight, y: r.refRight, color: pointInk(r.point), title: `${r.line}\nswarm ${pct(r.swarmRight)} · ${refModel} ${pct(r.refRight)}` }))}
          xLabel="small voters' share on the right answer"
          yLabel="big model's share"
        />
        <div className="sv-small">
          <p>One dot per line. On the diagonal the two agree in share, not just in winner. The upright rule marks 50%: a dot left of it is a line the swarm gets wrong more often as it grows, whatever its size, because its majority sits on a wrong answer.</p>
          <p>
            <b>{flip.length}</b> line{flip.length === 1 ? "" : "s"} the big model gets right and the swarm's majority gets wrong:
          </p>
          <ul className="sl-list">
            {flip.slice(0, 12).map((r) => (
              <li key={r.key}>
                <span className="sl-dot" style={{ background: pointInk(r.point) }} /> {r.line} <span className="sv-dim">→ swarm {r.swarmTop}, expected {r.expected}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="sl-stat">
      <p className="sv-k">{k}</p>
      <b className="sv-num">{v}</b>
    </div>
  )
}

/* ── Agreement ───────────────────────────────────────────────────────────── */

function AgreeTab({ byPoint, n, setN, rule, seed, draws }: { byPoint: Map<string, ReturnType<typeof pools>>; n: number; setN: (n: number) => void; rule: Rule; seed: number; draws: number }) {
  return (
    <div className="sl-tab">
      <h3>When the swarm agrees, is it right?</h3>
      <label className="sl-field sl-inline">
        Swarm of <input type="number" min={1} max={200} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} /> voters
      </label>
      <div className="sl-cal">
        {[...byPoint.entries()].map(([point, ps]) => {
          const b = calibration(ps, n, { rule, seed, draws })
          return (
            <div key={point} className="sl-calcard">
              <p className="sv-k"><span className="sl-dot" style={{ background: pointInk(point) }} />{pointName(point)}</p>
              {b.map((x) => (
                <div key={x.from} className="sl-calrow">
                  <span className="sv-num sv-dim">{pct(x.from)}–{pct(x.to)}</span>
                  <span className="sl-calbar">
                    <i style={{ width: `${x.accuracy * 100}%`, background: pointInk(point) }} />
                  </span>
                  <span className="sv-num">{x.count ? pct(x.accuracy) : "–"}</span>
                  <span className="sv-num sv-dim">{x.count}</span>
                </div>
              ))}
            </div>
          )
        })}
      </div>
      <p className="sv-dim sv-small">Rows are bands of agreement (the share of voters whose first pick won). Bars are how often swarms in that band were right; the last column is how many drawn swarms fell there. Rising bars mean agreement can decide when to ask.</p>
    </div>
  )
}

/* ── Lines ───────────────────────────────────────────────────────────────── */

function LinesTab({ samples, ref }: { samples: SwarmSample[]; ref: SwarmSample[] }) {
  const rows = useMemo(() => {
    const refBy = new Map(pools(ref).map((p) => [p.key, p]))
    return pools(samples).map((p) => ({ p, a: shares(p.samples), r: refBy.get(p.key) }))
  }, [samples, ref])
  const [q, setQ] = useState("")
  const [wrongOnly, setWrongOnly] = useState(false)
  const shown = rows.filter(({ p, a }) => (!q || p.line.toLowerCase().includes(q.toLowerCase())) && (!wrongOnly || (a[p.expected] ?? 0) < 0.5))
  return (
    <div className="sl-tab">
      <div className="sl-bar">
        <input placeholder="Find a line" value={q} onChange={(e) => setQ(e.target.value)} />
        <label>
          <input type="checkbox" checked={wrongOnly} onChange={(e) => setWrongOnly(e.target.checked)} /> under 50% right
        </label>
        <span className="sv-dim sv-small">{shown.length} of {rows.length} lines</span>
      </div>
      <table className="sl-table sl-lines">
        <thead>
          <tr>
            <th>Line</th>
            <th>Expected</th>
            <th>Small voters' first picks</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ p, a, r }) => {
            const all = VOTE_POINTS.find((v) => v.id === p.point)?.actions.map((x) => x.name) ?? []
            return (
              <tr key={p.key}>
                <td>
                  <span className="sl-dot" style={{ background: pointInk(p.point) }} />
                  {p.line} <span className="sv-dim">({p.samples.length})</span>
                </td>
                <td><code>{p.expected}</code></td>
                <td><ShareBar shares={a} right={p.expected} inkOf={(k) => inkOf(k, all)} /></td>
                <td>{r ? <ShareBar shares={shares(r.samples)} right={p.expected} inkOf={(k) => inkOf(k, all)} /> : <span className="sv-dim">–</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ── Models ──────────────────────────────────────────────────────────────── */

function ModelsTab({ samples }: { samples: SwarmSample[] }) {
  const rows = useMemo(() => health(samples).sort((a, b) => b.right - a.right), [samples])
  return (
    <div className="sl-tab">
      <h3>Each model alone</h3>
      <table className="sl-table">
        <thead>
          <tr>
            <th>Model</th>
            <th>Samples</th>
            <th>First pick right</th>
            <th>Cut by token cap</th>
            <th>No usable ballot</th>
            <th>Median time</th>
            <th>Median tokens</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.model}>
              <td><code>{r.model}</code></td>
              <td className="sv-num">{r.n}</td>
              <td className="sv-num"><b>{pct(r.right)}</b></td>
              <td className={`sv-num${r.cut > 0.05 ? " sl-warn" : ""}`}>{pct(r.cut)}</td>
              <td className={`sv-num${r.errors > 0.05 ? " sl-warn" : ""}`}>{pct(r.errors)}</td>
              <td className="sv-num">{(r.medianMs / 1000).toFixed(2)} s</td>
              <td className="sv-num">{r.medianTokens}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sv-dim sv-small">A voter the token cap cuts off gives no ballot; in the app it is dropped without a word. Includes the reference model.</p>
    </div>
  )
}

/* ── Theory ──────────────────────────────────────────────────────────────── */

function TheoryTab({ byPoint, sizes }: { byPoint: Map<string, ReturnType<typeof pools>>; sizes: number[] }) {
  const [mean, setMean] = useState(0.65)
  const [spread, setSpread] = useState(1.2)
  const [shared, setShared] = useState(0)
  const ns = sizes.length ? sizes : [1, 3, 5, 10, 25, 50]
  const sim = useMemo(() => crowdCurve({ mean, spread, shared, items: 400, seed: 3 }, [...new Set([1, ...ns, 101])].sort((a, b) => a - b)), [mean, spread, shared, ns])
  // From data: each binary line's own p (share right), voters treated as independent; set beside the measured curve.
  const fromData = [...byPoint.entries()]
    .filter(([p]) => isBinary(p))
    .map(([point, ps]) => {
      const p = ps.map((x) => shares(x.samples)[x.expected] ?? 0)
      const avg = (f: (v: number) => number) => p.reduce((a, v) => a + f(v), 0) / (p.length || 1)
      return { point, p, measured: scaling(ps, ns, { draws: 30, rule: "plurality" }), predicted: ns.map((n) => ({ x: n, y: avg((v) => majority(v, n)) })), ceiling: avg((v) => (v > 0.5 ? 1 : v === 0.5 ? 0.5 : 0)) }
    })
  return (
    <div className="sl-tab">
      <h3>A crowd with no model in it</h3>
      <p className="sv-small">
        Each line has its own chance p that one voter is right. A majority of N independent voters is right with the binomial chance Σ<sub>k&gt;N/2</sub> C(N,k) p<sup>k</sup>(1−p)<sup>N−k</sup>. As N grows that goes to 1 when p &gt; 50% and to 0 when p &lt; 50%. So the crowd's ceiling is the share of lines with p over one half, not 100%, and not the big model's accuracy.
      </p>
      <div className="sl-sliders">
        <label className="sl-field">Typical voter right: {pct(mean)}<input type="range" min={0.1} max={0.95} step={0.01} value={mean} onChange={(e) => setMean(Number(e.target.value))} /></label>
        <label className="sl-field">Lines differ in difficulty: {spread.toFixed(1)}<input type="range" min={0} max={3} step={0.1} value={spread} onChange={(e) => setSpread(Number(e.target.value))} /></label>
        <label className="sl-field">Voters move as one: {pct(shared)}<input type="range" min={0} max={1} step={0.05} value={shared} onChange={(e) => setShared(Number(e.target.value))} /></label>
      </div>
      <div className="sl-two">
        <div>
          <LineChart series={[{ name: "simulated crowd", color: "#5d83d0", points: sim.rows.map((r) => ({ x: r.n, y: r.accuracy })) }]} refs={[{ y: sim.ceiling, label: "ceiling", color: "#3f9b8f" }, { y: sim.single, label: "one voter", color: "#8f959b" }]} />
        </div>
        <div>
          <p className="sv-k">Each line's p</p>
          <Hist values={sim.ps} />
          <p className="sv-dim sv-small">Green lines get surer as the crowd grows; grey ones get surely wrong. "Move as one" is copies at temperature 0, or voters that share a training set: Kim et al. (2025) found models agree on 60% of their errors.</p>
        </div>
      </div>
      <h3>From the pool: independent voters against what was measured</h3>
      {!fromData.length && <p className="sv-dim sv-small">Needs a two-choice context in the pool (Is this output good, One thing or several, Same person).</p>}
      {fromData.map((d) => (
        <div key={d.point} className="sl-fromdata">
          <p className="sv-k"><span className="sl-dot" style={{ background: pointInk(d.point) }} />{pointName(d.point)} · {d.p.length} lines · ceiling {pct(d.ceiling)}</p>
          <div className="sl-two">
            <LineChart
              series={[
                { name: "measured", color: pointInk(d.point), points: d.measured.map((r) => ({ x: r.n, y: r.accuracy, lo: r.lo, hi: r.hi })) },
                { name: "if independent", color: "#2b3036", dashed: true, points: d.predicted },
              ]}
              refs={[{ y: d.ceiling, label: "ceiling", color: "#3f9b8f" }]}
            />
            <Hist values={d.p} bins={10} />
          </div>
        </div>
      ))}
    </div>
  )
}

/* ── New run ─────────────────────────────────────────────────────────────── */

function RunTab({ onSaved }: { onSaved: (id: string) => void }) {
  const [installed, setInstalled] = useState<string[]>([])
  const [base, setBase] = useState("http://127.0.0.1:11434")
  const [title, setTitle] = useState("")
  const [points, setPoints] = useState<string[]>(["output-good"])
  const [lines, setLines] = useState<Record<string, number[]>>({})
  const [groups, setGroups] = useState<VoterGroup[]>([{ model: "qwen2.5:3b-instruct", copies: 10, temperature: 0.8, maxTokens: 400, variant: 0 }])
  const [numCtx, setNumCtx] = useState(4096)
  const [conc, setConc] = useState(4)
  const [open, setOpen] = useState<string | null>(null)
  const [prog, setProg] = useState<{ done: number; total: number; last: SwarmSample[] } | null>(null)
  const [msg, setMsg] = useState("")
  const stop = useRef<AbortController | null>(null)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    void listOllamaModels().then((m) => m && setInstalled(m.filter((x) => !/embed/.test(x))))
  }, [])

  const plan: SwarmPlan = { points, groups, numCtx, concurrency: conc, lines }
  const total = jobsOf(plan).length
  const warns = planWarnings(plan)
  const setG = (i: number, patch: Partial<VoterGroup>) => setGroups((gs) => gs.map((g, j) => (j === i ? { ...g, ...patch } : g)))

  const go = async () => {
    const ac = new AbortController()
    stop.current = ac
    setRunning(true)
    const id = `lab-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`
    const name = title.trim() || `${groups.map((g) => `${g.model} x${g.copies} @${g.temperature}`).join(" + ")}: ${points.map(pointName).join(", ")}`
    const got: SwarmSample[] = []
    const save = () =>
      fetch("/api/swarm-lab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataset: { id, title: name, at: new Date().toISOString(), origin: "lab", where: base.includes("127.0.0.1:11434") ? "this Mac" : "other endpoint", plan, samples: got } satisfies SwarmDataset }) })
    setMsg("")
    setProg({ done: 0, total, last: [] })
    await runPlan(plan, { base: base.replace(/\/+$/, "") }, {
      signal: ac.signal,
      onSample: (x, done) => {
        got.push(x)
        setProg((p) => ({ done, total, last: [x, ...(p?.last ?? [])].slice(0, 8) }))
        if (done % 50 === 0) void save()
      },
    })
    await save()
    stop.current = null
    setRunning(false)
    setMsg(`${ac.signal.aborted ? "Stopped" : "Done"}: ${got.length} samples kept as ${id}. It is in 01 now.`)
    onSaved(id)
  }

  return (
    <div className="sl-tab">
      <h3>Plan a run</h3>
      <p className="sv-dim sv-small">The lines are labelled simulated lines from each vote point (`lib/swarm-vote/points.ts`): fixtures and demo fiction, never real chat. Ask each line many times once, then draw any swarm size from the pool.</p>
      <p className="sv-k">Contexts and lines</p>
      <div className="sl-points">
        {VOTE_POINTS.map((p) => {
          const on = points.includes(p.id)
          const pick = lines[p.id] ?? []
          return (
            <div key={p.id} className={`sl-pt${on ? " is-on" : ""}`}>
              <label>
                <input type="checkbox" checked={on} onChange={() => setPoints((x) => toggle(x, p.id))} />
                <span className="sl-dot" style={{ background: pointInk(p.id) }} />
                <b>{p.name}</b>
                <small className="sv-dim">{pick.length || p.cases.length} of {p.cases.length} lines · {p.actions.length} choices</small>
              </label>
              <button type="button" data-no95 className="sl-linkbtn" onClick={() => setOpen(open === p.id ? null : p.id)}>
                {open === p.id ? "hide lines" : "lines"}
              </button>
              {open === p.id && (
                <ul className="sl-caselist">
                  {p.cases.map((c, i) => (
                    <li key={i}>
                      <label>
                        <input type="checkbox" checked={!pick.length || pick.includes(i)} onChange={() => setLines((m) => ({ ...m, [p.id]: toggle(pick.length ? pick : p.cases.map((_, j) => j), i) }))} />
                        {c.line} <code>{c.expected}</code>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
      <p className="sv-k">Voter groups</p>
      <table className="sl-table sl-groups">
        <thead>
          <tr>
            <th>Model</th>
            <th>Copies</th>
            <th>Temperature</th>
            <th>Token cap</th>
            <th>Prompt</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {groups.map((g, i) => (
            <tr key={i}>
              <td>
                <input list="sl-models" value={g.model} onChange={(e) => setG(i, { model: e.target.value })} />
              </td>
              <td>
                <select value={g.copies} onChange={(e) => setG(i, { copies: Number(e.target.value) })}>
                  {[1, 3, 5, 10, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </td>
              <td>
                <input type="number" min={0} max={2} step={0.1} value={g.temperature} onChange={(e) => setG(i, { temperature: Number(e.target.value) })} />
              </td>
              <td>
                <input type="number" min={20} max={2000} step={20} value={g.maxTokens} onChange={(e) => setG(i, { maxTokens: Number(e.target.value) })} />
              </td>
              <td>
                <select value={g.variant} onChange={(e) => setG(i, { variant: Number(e.target.value) })}>
                  {VARIANTS.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </td>
              <td>
                <button type="button" data-no95 className="sl-linkbtn" onClick={() => setGroups((gs) => gs.filter((_, j) => j !== i))}>remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="sl-models">
        {installed.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <div className="sl-bar">
        <button type="button" data-no95 className="sl-btn" onClick={() => setGroups((gs) => [...gs, { ...(gs[gs.length - 1] ?? { model: installed[0] ?? "", copies: 10, temperature: 0.8, maxTokens: 400, variant: 0 }) }])}>
          Add a group
        </button>
        <span className="sv-dim sv-small">Installed here: {installed.join(", ") || "none found"}</span>
      </div>
      <div className="sl-sliders">
        <label className="sl-field">Ollama at <input value={base} onChange={(e) => setBase(e.target.value)} /></label>
        <label className="sl-field">Context <input type="number" step={1024} value={numCtx} onChange={(e) => setNumCtx(Number(e.target.value))} /></label>
        <label className="sl-field">In flight <input type="number" min={1} max={32} value={conc} onChange={(e) => setConc(Number(e.target.value))} /></label>
        <label className="sl-field">Title <input value={title} placeholder="named from the plan" onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      <p className="sv-dim sv-small">A context other than the one a model is loaded with reloads it, and while the app holds it loaded the run can wait a long time: keep 4096 on this Mac. A rented GPU is an SSH tunnel: put its local port here.</p>
      {warns.map((w) => (
        <p key={w} className="sl-warnline">{w}</p>
      ))}
      <div className="sl-bar">
        {!running ? (
          <button type="button" data-no95 className="sl-btn is-primary" disabled={!total} onClick={() => void go()}>
            Run {total} calls
          </button>
        ) : (
          <button type="button" data-no95 className="sl-btn" onClick={() => stop.current?.abort()}>Stop</button>
        )}
        {prog && <span className="sv-num">{prog.done} / {prog.total}</span>}
        {msg && <span className="sv-small">{msg}</span>}
      </div>
      {prog && (
        <>
          <div className="sl-progress"><i style={{ width: `${(prog.done / Math.max(1, prog.total)) * 100}%` }} /></div>
          <ul className="sl-ticker">
            {prog.last.map((x, i) => (
              <li key={i} className={x.error ? "is-bad" : x.ranking[0] === x.expected ? "is-ok" : ""}>
                <code>{x.model}</code> {x.line.slice(0, 70)} → {x.error ?? x.ranking.slice(0, 3).join(", ")} <span className="sv-dim">{x.ms} ms</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
