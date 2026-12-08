/**
 * components/Lab/SwarmLab/SwarmLabDrill.tsx — The Swarm lab's drill-down: click any number, see the lines and answers behind it
 *
 * A popup over the lab. A **scope** says which part of the run to open: a context, one line, one model, one swarm
 * size (then the exact swarms `scaling` drew, from `swarmsAt`), an agreement band, or the reference model.
 * Top: what the voters were asked and which answer counts as right. Then a search, filter chips, a sort, and one
 * collapsible row per line; a row opens to its drawn swarms and every sample's ranking, error and reply.
 * "Only this line" narrows the scope; Back and Esc step out.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { pools, shares, swarmsAt, type DrawnSwarm, type LinePool, type Rule } from "@/lib/swarm-lab/analyze"
import { VARIANTS } from "@/lib/swarm-lab/plan"
import type { SwarmSample } from "@/lib/swarm-lab/types"
import { isRight as isRightOf } from "@/lib/swarm-vote/bench"
import { VOTE_POINTS, pointSystem } from "@/lib/swarm-vote/points"
import type { TallyOptions } from "@/lib/swarm-vote/tally"
import { inkOf, pct } from "@/components/Lab/SwarmVote/SwarmVoteParts"
import { ShareBar } from "./SwarmLabCharts"

const POINT_IDS = VOTE_POINTS.map((p) => p.id)
export const pointInk = (id: string) => inkOf(id, POINT_IDS)
export const pointName = (id: string) => VOTE_POINTS.find((p) => p.id === id)?.name ?? id
const actionsOf = (id: string) => VOTE_POINTS.find((p) => p.id === id)?.actions.map((a) => a.name) ?? []

/** What to open. Every field narrows; none means the whole filtered pool. */
export interface DrillScope {
  point?: string
  /** A line's text (with `point`). */
  line?: string
  model?: string
  /** A swarm size: show the swarms drawn at it. */
  n?: number
  /** Agreement band of the drawn swarms, from the Agreement tab (drawn as `calibration` draws). */
  band?: [number, number]
  /** Open the reference model's samples instead of the swarm pool. */
  ref?: boolean
  /** Filter to start on. */
  show?: Show
}

type Show = "all" | "right" | "wrong" | "lost" | "clear" | "split"
type Sort = "order" | "hard" | "easy" | "lost"

interface Ctx {
  samples: SwarmSample[]
  ref: SwarmSample[]
  refModel: string
  sizes: number[]
  opts: { draws: number; seed: number; rule: Rule; tally: TallyOptions }
}

const isLost = (s: SwarmSample) => !!s.error || !s.ranking.length
const isRight = (s: SwarmSample) => !isLost(s) && isRightOf(s, s.ranking[0])

export function scopeTitle(sc: DrillScope, refModel = "reference"): string {
  const bits = [sc.point ? pointName(sc.point) : "Every context"]
  if (sc.line) bits.push(sc.line.length > 48 ? `${sc.line.slice(0, 46)}…` : sc.line)
  if (sc.model) bits.push(sc.model)
  if (sc.ref) bits.push(refModel)
  if (sc.n) bits.push(`swarms of ${sc.n}`)
  if (sc.band) bits.push(`agreement ${pct(sc.band[0])}–${pct(sc.band[1])}`)
  return bits.join(" · ")
}

export function SwarmLabDrill({ scope, onClose, ...ctx }: Ctx & { scope: DrillScope; onClose: () => void }) {
  const [stack, setStack] = useState<DrillScope[]>([scope])
  const sc = stack[stack.length - 1]!
  const push = (x: DrillScope) => setStack((s) => [...s, x])
  const back = () => (stack.length > 1 ? setStack((s) => s.slice(0, -1)) : onClose())

  useEffect(() => setStack([scope]), [scope])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const a = document.activeElement as HTMLElement | null
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest(".sl-drill")) return a.blur()
      back()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  return (
    <div className="sl-drill" role="dialog" aria-modal aria-label={scopeTitle(sc, ctx.refModel)} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sl-drillpanel">
        <DrillBody key={JSON.stringify(sc)} sc={sc} ctx={ctx} push={push} back={stack.length > 1 ? back : null} onClose={onClose} />
      </div>
    </div>
  )
}

interface Row {
  p: LinePool
  idx: number
  a: Record<string, number>
  right: number
  lost: number
  swarms: DrawnSwarm[]
  refPool?: LinePool
}

function DrillBody({ sc, ctx, push, back, onClose }: { sc: DrillScope; ctx: Ctx; push: (x: DrillScope) => void; back: (() => void) | null; onClose: () => void }) {
  const [q, setQ] = useState("")
  const [show, setShow] = useState<Show>(sc.show ?? "all")
  const [sort, setSort] = useState<Sort>("order")
  const [open, setOpen] = useState<Set<string>>(new Set())

  const base = useMemo(
    () => (sc.ref ? ctx.ref : ctx.samples).filter((x) => (!sc.point || x.point === sc.point) && (!sc.model || x.model === sc.model) && (!sc.line || x.line === sc.line)),
    [sc, ctx.samples, ctx.ref],
  )
  // Swarms are drawn over the whole context's pool, exactly as the Scaling and Agreement tabs drew them.
  const swarmsBy = useMemo(() => {
    const m = new Map<string, DrawnSwarm[]>()
    if (!sc.n || !sc.point) return m
    const ps = pools(ctx.samples.filter((x) => x.point === sc.point))
    const all = sc.band ? swarmsAt(ps, [sc.n], sc.n, { draws: ctx.opts.draws, seed: ctx.opts.seed, rule: ctx.opts.rule }) : swarmsAt(ps, ctx.sizes, sc.n, ctx.opts)
    for (const w of all) {
      if (sc.band) {
        const [lo, hi] = sc.band
        if (w.score.agreement < lo || (w.score.agreement >= hi && hi < 1)) continue
      }
      m.set(w.key, [...(m.get(w.key) ?? []), w])
    }
    return m
  }, [sc, ctx.samples, ctx.sizes, ctx.opts])
  const refBy = useMemo(() => new Map(pools(ctx.ref).map((p) => [p.key, p])), [ctx.ref])

  const rows: Row[] = useMemo(
    () =>
      pools(base).map((p) => {
        const cases = VOTE_POINTS.find((v) => v.id === p.point)?.cases ?? []
        return {
          p,
          idx: cases.findIndex((c) => c.line === p.line),
          a: shares(p.samples),
          right: p.samples.filter(isRight).length / p.samples.length,
          lost: p.samples.filter(isLost).length / p.samples.length,
          swarms: swarmsBy.get(p.key) ?? [],
          refPool: sc.ref ? undefined : refBy.get(p.key),
        }
      }),
    [base, swarmsBy, refBy, sc.ref],
  )

  const withSwarms = !!sc.n
  const keepSwarm = (w: DrawnSwarm) =>
    show === "all" || (show === "right" && w.right) || (show === "wrong" && !w.right) || (show === "clear" && w.score.verdict === "clear") || (show === "split" && w.score.verdict !== "clear") || (show === "lost" && w.score.lost > 0)
  const keepSample = (s: SwarmSample) => show === "all" || (show === "right" && isRight(s)) || (show === "wrong" && !isLost(s) && !isRight(s)) || (show === "lost" && isLost(s)) || show === "clear" || show === "split"
  const needle = q.trim().toLowerCase()
  const hit = (r: Row) =>
    !needle ||
    r.p.line.toLowerCase().includes(needle) ||
    r.p.expected.toLowerCase().includes(needle) ||
    r.p.samples.some((s) => s.model.toLowerCase().includes(needle) || s.ranking.some((k) => k.toLowerCase().includes(needle)) || (s.error ?? "").toLowerCase().includes(needle) || (s.raw ?? "").toLowerCase().includes(needle))

  const score = (r: Row) => (withSwarms && r.swarms.length ? r.swarms.filter((w) => w.right).length / r.swarms.length : r.right)
  const shown = rows
    .filter((r) => hit(r) && (withSwarms ? (sc.band ? r.swarms.length > 0 : true) && r.swarms.some(keepSwarm) : r.p.samples.some(keepSample)))
    .sort((x, y) => (sort === "hard" ? score(x) - score(y) : sort === "easy" ? score(y) - score(x) : sort === "lost" ? y.lost - x.lost : x.p.point.localeCompare(y.p.point) || x.idx - y.idx))

  const toggle = (k: string) => setOpen((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])))
  const isOpen = (k: string) => !!sc.line || open.has(k)

  const nSamples = base.length
  const allSwarms = [...swarmsBy.values()].flat()
  const chips: [Show, string][] = withSwarms
    ? [["all", "All swarms"], ["right", "Right"], ["wrong", "Wrong"], ["clear", "Clear"], ["split", "Split or empty"], ["lost", "Lost a ballot"]]
    : [["all", "All samples"], ["right", "First pick right"], ["wrong", "First pick wrong"], ["lost", "No usable ballot"]]

  return (
    <>
      <header className="sl-drillhead">
        <div className="sl-drillcrumbs">
          {back && <button type="button" data-no95 className="sl-linkbtn" onClick={back}>← Back</button>}
          <p className="sv-k">Inside the run</p>
        </div>
        <h3>
          {sc.point && <span className="sl-dot" style={{ background: pointInk(sc.point) }} />}
          {scopeTitle(sc, ctx.refModel)}
        </h3>
        <div className="sl-stats">
          <Stat k="Lines" v={String(rows.length)} />
          <Stat k={sc.ref ? `${ctx.refModel} samples` : "Samples"} v={String(nSamples)} />
          <Stat k="First pick right" v={nSamples ? pct(base.filter(isRight).length / nSamples) : "–"} />
          <Stat k="No usable ballot" v={nSamples ? pct(base.filter(isLost).length / nSamples) : "–"} />
          {withSwarms && <Stat k={`Swarms of ${sc.n} right`} v={allSwarms.length ? `${pct(allSwarms.filter((w) => w.right).length / allSwarms.length)}` : "–"} />}
          {withSwarms && <Stat k="Swarms drawn" v={String(allSwarms.length)} />}
        </div>
        <button type="button" data-no95 className="sl-drillx" aria-label="Close" onClick={onClose}>×</button>
      </header>
      <div className="sl-drillscroll">
        <Asked base={base} point={sc.point} />
        <div className="sl-bar sl-drillbar">
          <input placeholder="Search lines, answers, models, replies" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="sl-chips">
            {chips.map(([id, label]) => (
              <button key={id} type="button" data-no95 className={`sl-chip${show === id ? " is-on" : ""}`} onClick={() => setShow(id)}>
                {label}
              </button>
            ))}
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="order">As written</option>
            <option value="hard">Hardest first</option>
            <option value="easy">Easiest first</option>
            <option value="lost">Most lost ballots</option>
          </select>
          {!sc.line && (
            <>
              <button type="button" data-no95 className="sl-linkbtn" onClick={() => setOpen(new Set(shown.map((r) => r.p.key)))}>open all</button>
              <button type="button" data-no95 className="sl-linkbtn" onClick={() => setOpen(new Set())}>close all</button>
            </>
          )}
          <span className="sv-dim sv-small">{shown.length} of {rows.length} lines</span>
        </div>
        {!shown.length && <p className="sv-dim sv-small">No line matches.</p>}
        <ol className="sl-dlines">
          {shown.map((r) => (
            <LineRow
              key={r.p.key}
              r={r}
              open={isOpen(r.p.key)}
              single={!!sc.line}
              onToggle={() => toggle(r.p.key)}
              onOnly={() => push({ ...sc, point: r.p.point, line: r.p.line })}
              n={sc.n}
              keepSwarm={keepSwarm}
              keepSample={keepSample}
              refModel={ctx.refModel}
              isRef={!!sc.ref}
              needle={needle}
            />
          ))}
        </ol>
      </div>
    </>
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

/** What the voters were asked: each prompt wording in this slice, the choices, and where the right answer comes from. */
function Asked({ base, point }: { base: SwarmSample[]; point?: string }) {
  const ids = point ? [point] : [...new Set(base.map((s) => s.point))]
  const variants = [...new Set(base.map((s) => Number(s.variant) || 0))].sort()
  const caps = [...new Set(base.map((s) => s.maxTokens))].sort((a, b) => a - b)
  const temps = [...new Set(base.map((s) => s.temperature))].sort((a, b) => a - b)
  const models = [...new Set(base.map((s) => s.model))].sort()
  return (
    <details className="sl-asked">
      <summary>
        What the voters were asked, and what counts as right
        <span className="sv-dim sv-small">
          {" "}· {models.length} model{models.length === 1 ? "" : "s"} · temperature {temps.join(", ")} · token cap {caps.join(", ")} · prompt {variants.map((v) => VARIANTS[v]?.name ?? v).join(", ")}
        </span>
      </summary>
      {ids.map((id) => {
        const vp = VOTE_POINTS.find((p) => p.id === id)
        if (!vp) return null
        return (
          <div key={id} className="sl-askedpt">
            <p className="sv-k"><span className="sl-dot" style={{ background: pointInk(id) }} />{vp.name}</p>
            <p className="sv-small sv-dim">{vp.where}</p>
            <div className="sl-askedgrid">
              <div>
                <p className="sv-k">Choices</p>
                <ul className="sl-list">
                  {vp.actions.map((a) => (
                    <li key={a.name} className="sv-small">
                      <span className="sl-pick" style={{ "--act": inkOf(a.name, actionsOf(id)) } as React.CSSProperties}>{a.name}</span> {a.does}
                    </li>
                  ))}
                </ul>
                <p className="sv-small">
                  <b>Right</b> is the label written beside each line in <code>lib/swarm-vote/points.ts</code> (shown as <i>expected</i> on every row). A sample is right when its first pick is that label; a swarm is right when its {""}
                  winner is.
                </p>
              </div>
              <div>
                {variants.map((v) => (
                  <div key={v}>
                    <p className="sv-k">System prompt · {VARIANTS[v]?.name ?? v}</p>
                    <pre className="sl-pre">{(VARIANTS[v] ?? VARIANTS[0]!).wrap(pointSystem(vp.intro, vp.actions, vp.outro))}</pre>
                  </div>
                ))}
                <p className="sv-dim sv-small">The user message is the line itself. Replies must be JSON <code>{"{\"ranking\": [...]}"}</code>; a name off the list is dropped.</p>
              </div>
            </div>
          </div>
        )
      })}
    </details>
  )
}

/** Judge lines read "Line: … · Reply: …": show them as two parts. */
function LineText({ text, needle }: { text: string; needle: string }) {
  const m = text.match(/^Line: (.*) · Reply: (.*)$/)
  if (!m) return <Mark text={text} needle={needle} />
  return (
    <span className="sl-pair">
      <span><em>Line</em> <Mark text={m[1]!} needle={needle} /></span>
      <span><em>Reply</em> <Mark text={m[2]!} needle={needle} /></span>
    </span>
  )
}

function Mark({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>
  const i = text.toLowerCase().indexOf(needle)
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + needle.length)}</mark>
      {text.slice(i + needle.length)}
    </>
  )
}

function LineRow({ r, open, single, onToggle, onOnly, n, keepSwarm, keepSample, refModel, isRef, needle }: {
  r: Row
  open: boolean
  single: boolean
  onToggle: () => void
  onOnly: () => void
  n?: number
  keepSwarm: (w: DrawnSwarm) => boolean
  keepSample: (s: SwarmSample) => boolean
  refModel: string
  isRef: boolean
  needle: string
}) {
  const all = actionsOf(r.p.point)
  const sw = r.swarms
  const swRight = sw.length ? sw.filter((w) => w.right).length / sw.length : 0
  const swClear = sw.length ? sw.filter((w) => w.score.verdict === "clear").length / sw.length : 0
  const samples = r.p.samples.filter(keepSample)
  return (
    <li className={`sl-dline${open ? " is-open" : ""}`}>
      <button type="button" data-no95 className="sl-dlinehead" onClick={single ? undefined : onToggle} aria-expanded={open}>
        <span className="sv-num sv-dim">{single ? "" : open ? "▾" : "▸"} {r.idx >= 0 ? `#${r.idx + 1}` : ""}</span>
        <span className="sl-dlinetext">
          <span className="sl-dot" style={{ background: pointInk(r.p.point) }} />
          <LineText text={r.p.line} needle={needle} />
        </span>
        <span className="sl-dlinemeta">
          <span className="sv-small sv-dim">expected</span> {[r.p.expected, ...(r.p.also ?? [])].map((k) => <span key={k} className="sl-pick is-expected" style={{ "--act": inkOf(k, all) } as React.CSSProperties}>{k}</span>)}
          <ShareBar shares={r.a} right={r.p.expected} inkOf={(k) => inkOf(k, all)} />
          <span className="sv-num sv-small">
            <b>{pct(r.right)}</b> right · {r.p.samples.length} samples{r.lost > 0 ? ` · ${pct(r.lost)} lost` : ""}
            {n && sw.length ? <> · swarms of {n}: <b>{sw.filter((w) => w.right).length}/{sw.length}</b> right ({pct(swRight)}), {pct(swClear)} clear</> : null}
          </span>
        </span>
      </button>
      {open && (
        <div className="sl-dlinebody">
          {!single && (
            <button type="button" data-no95 className="sl-linkbtn" onClick={onOnly}>Only this line →</button>
          )}
          {n && sw.length > 0 && <Swarms sw={sw.filter(keepSwarm)} total={sw.length} n={n} all={all} expected={r.p.expected} also={r.p.also} />}
          {n ? (
            <details>
              <summary className="sv-k">Every sample of this line ({r.p.samples.length})</summary>
              <SampleTable samples={r.p.samples} all={all} needle={needle} />
            </details>
          ) : (
            <>
              <p className="sv-k">{isRef ? `${refModel} samples` : "Samples"} ({samples.length}{samples.length !== r.p.samples.length ? ` of ${r.p.samples.length}` : ""})</p>
              <SampleTable samples={samples} all={all} needle={needle} />
            </>
          )}
          {r.refPool && (
            <details>
              <summary className="sv-k">
                {refModel || "Reference"} on this line: <ShareBar shares={shares(r.refPool.samples)} right={r.p.expected} inkOf={(k) => inkOf(k, all)} />
              </summary>
              <SampleTable samples={r.refPool.samples} all={all} needle={needle} />
            </details>
          )}
        </div>
      )}
    </li>
  )
}

function Swarms({ sw, total, n, all, expected, also }: { sw: DrawnSwarm[]; total: number; n: number; all: string[]; expected: string; also?: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="sl-swarms">
      <p className="sv-k">Swarms of {n} drawn for this line ({sw.length}{sw.length !== total ? ` of ${total}` : ""}): click one for its voters</p>
      <ul>
        {sw.map((w) => {
          const firsts: Record<string, number> = {}
          for (const s of w.drawn) {
            const k = isLost(s) ? "(none)" : s.ranking[0]!
            firsts[k] = (firsts[k] ?? 0) + 1
          }
          return (
            <li key={w.draw} className={w.right ? "is-ok" : "is-bad"}>
              <button type="button" data-no95 className="sl-swarmhead" onClick={() => setOpen(open === w.draw ? null : w.draw)} aria-expanded={open === w.draw}>
                <span className="sv-num sv-dim">draw {w.draw + 1}</span>
                <span>
                  winner{" "}
                  {w.score.winner ? <span className={`sl-pick${isRightOf({ expected, also }, w.score.winner) ? " is-expected" : ""}`} style={{ "--act": inkOf(w.score.winner, all) } as React.CSSProperties}>{w.score.winner}</span> : <span className="sv-dim">none</span>}
                  <b className={w.right ? "sl-ok" : "sl-warn"}> {w.right ? "right" : "wrong"}</b>
                </span>
                <span className="sv-small">{w.score.verdict} · agreement {pct(w.score.agreement)}{w.score.lost > 0 ? ` · ${pct(w.score.lost)} lost` : ""}</span>
                <span className="sl-blocks" title={Object.entries(firsts).map(([k, v]) => `${k} ${v}`).join(" · ")}>
                  {w.drawn.map((s, i) => (
                    <i key={i} style={{ background: isLost(s) ? "#b5bbc1" : inkOf(s.ranking[0]!, all) }} className={!isLost(s) && isRightOf({ expected, also }, s.ranking[0]) ? "is-right" : undefined} />
                  ))}
                </span>
                <span className="sv-small sv-dim">{Object.entries(firsts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}</span>
              </button>
              {open === w.draw && <SampleTable samples={w.drawn} all={all} needle="" />}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function SampleTable({ samples, all, needle }: { samples: SwarmSample[]; all: string[]; needle: string }) {
  const [raw, setRaw] = useState<number | null>(null)
  if (!samples.length) return <p className="sv-dim sv-small">None.</p>
  return (
    <table className="sl-table sl-samples">
      <thead>
        <tr>
          <th>Model</th>
          <th>Copy</th>
          <th>Temp</th>
          <th>Prompt</th>
          <th>Ranking, as answered</th>
          <th>Result</th>
          <th>Tokens</th>
          <th>Time</th>
        </tr>
      </thead>
      <tbody>
        {samples.map((s, i) => {
          const lost = isLost(s)
          return (
            <tr key={i} className={lost ? "is-lost" : isRight(s) ? "is-ok" : "is-bad"}>
              <td><code>{s.model}</code></td>
              <td className="sv-num">{s.copy ?? "–"}</td>
              <td className="sv-num">{s.temperature}</td>
              <td className="sv-small">{VARIANTS[Number(s.variant)]?.name ?? s.variant}</td>
              <td>
                <span className="sl-ranking">
                  {s.ranking.map((k, j) => (
                    <span key={j} className={`sl-pick${j === 0 ? " is-first" : ""}${isRightOf(s, k) ? " is-expected" : ""}`} style={{ "--act": inkOf(k, all) } as React.CSSProperties}>
                      {j + 1}. <Mark text={k} needle={needle} />
                    </span>
                  ))}
                  {!s.ranking.length && <span className="sv-dim">empty</span>}
                </span>
                {s.raw && (
                  <button type="button" data-no95 className="sl-linkbtn" onClick={() => setRaw(raw === i ? null : i)}>{raw === i ? "hide reply" : "reply"}</button>
                )}
                {raw === i && s.raw && <pre className="sl-pre">{s.raw}</pre>}
              </td>
              <td className="sv-small">{lost ? <b className="sl-warn">{s.error ?? "nothing on the list"}</b> : isRight(s) ? <b className="sl-ok">right</b> : <b className="sl-warn">wrong</b>}</td>
              <td className={`sv-num${s.done === "length" ? " sl-warn" : ""}`}>{s.tokensOut ?? "–"}{s.done === "length" ? " cut" : ""}</td>
              <td className="sv-num">{(s.ms / 1000).toFixed(2)} s</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
