/**
 * components/Lab/TestRuns/TestRunsParts.tsx — The pieces of the Tests page: status lamp, pass-rate line, meter, the
 * neuron timeline and one case's sheet (exact wording, expected, got, every neuron, every other run of the same line)
 */
"use client"

import { useEffect, useState } from "react"
import { neuronTree } from "@/lib/test-runs/ops"
import { SOURCE_LABEL, type CaseStatus, type TestCase, type TestNeuron, type TestSource } from "@/lib/test-runs/types"
import { Lamp, Sheet, type LampState } from "../LabFrame"

export const LAMP: Record<CaseStatus, LampState> = { pass: "on", fail: "dim", error: "dim", decline: "split", review: "off", skip: "off" }
export const WORD: Record<CaseStatus, string> = { pass: "pass", fail: "fail", error: "error", decline: "declined", review: "to read", skip: "skipped" }

export const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
}
export const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`)
export const secs = (ms?: number) => (ms === undefined ? "" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60000).toFixed(1)} min`)

export function StatusLamp({ s }: { s: CaseStatus }) {
  return <Lamp state={LAMP[s]} title={WORD[s]} />
}

/** A pass-rate bar: seafoam for the share that passed, a grey rule for the rest. */
export function Meter({ rate, wide = false }: { rate: number | null; wide?: boolean }) {
  return (
    <span className={`tr-meter${wide ? " is-wide" : ""}`} aria-label={pct(rate)}>
      <i style={{ width: `${rate === null ? 0 : Math.round(rate * 100)}%` }} />
    </span>
  )
}

/** Pass rate over the runs of one set, oldest left. A dot per run; the picked run is ringed. */
export function RateLine({ points, picked, onPick, h = 36, w = 160 }: { points: { id: string; rate: number | null; at: string; n: number }[]; picked?: string; onPick?: (id: string) => void; h?: number; w?: number }) {
  const ps = points.filter((p) => p.rate !== null)
  if (!ps.length) return <span className="tr-spark is-empty lf-dim lf-small">no right answers to count</span>
  const x = (i: number) => (ps.length === 1 ? w / 2 : 4 + (i * (w - 8)) / (ps.length - 1))
  const y = (r: number) => h - 4 - r * (h - 8)
  const d = ps.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.rate!).toFixed(1)}`).join(" ")
  return (
    <svg className="tr-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`pass rate over ${ps.length} runs`}>
      <line x1="0" x2={w} y1={y(1)} y2={y(1)} className="tr-spark-rule" />
      <line x1="0" x2={w} y1={y(0.5)} y2={y(0.5)} className="tr-spark-rule is-half" />
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} className="tr-spark-rule" />
      <path d={d} className="tr-spark-line" />
      {ps.map((p, i) => (
        <circle
          key={p.id}
          cx={x(i)}
          cy={y(p.rate!)}
          r={p.id === picked ? 4 : 2.4}
          className={`tr-spark-dot${p.id === picked ? " is-picked" : ""}`}
          onClick={onPick ? () => onPick(p.id) : undefined}
        >
          <title>{`${when(p.at)} · ${pct(p.rate)} of ${p.n}`}</title>
        </circle>
      ))}
    </svg>
  )
}

/** Every neuron of one case as a tree in time order, a bar per step on the case's own clock. Click one to read it. */
export function NeuronTimeline({ neurons }: { neurons: TestNeuron[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const rows = neuronTree(neurons)
  const end = Math.max(1, ...neurons.map((n) => n.t1))
  if (!rows.length) return <p className="lf-dim lf-small">No neurons kept for this case. The source recorded its answer only.</p>
  return (
    <ol className="tr-tl">
      {rows.map(({ n, depth }) => {
        const isOpen = open === n.id
        return (
          <li key={n.id} className={`tr-tl-row is-${n.status}`}>
            <button data-no95 type="button" className="tr-tl-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : n.id)} style={{ paddingLeft: 6 + depth * 14 }}>
              <span className={`tr-tl-st is-${n.status}`}>{n.status}</span>
              <span className="tr-tl-actor">{n.actor}</span>
              <span className="tr-tl-kind">{n.kind}</span>
              {n.model ? <span className="tr-tl-model">{n.model}</span> : null}
              <span className="tr-tl-note">{n.note ?? ""}</span>
              <span className="tr-tl-bar" aria-hidden>
                <i style={{ left: `${(n.t0 / end) * 100}%`, width: `${Math.max(0.6, ((n.t1 - n.t0) / end) * 100)}%` }} />
              </span>
              <span className="tr-tl-ms lf-num">{secs(n.t1 - n.t0)}</span>
            </button>
            {isOpen ? (
              <div className="tr-tl-body">
                <div className="tr-tl-meta lf-small lf-dim">
                  {n.id} · {n.kind} · {n.t0}→{n.t1} ms{n.agent ? ` · agent ${n.agent}` : ""}
                  {n.parent ? ` · inside ${n.parent}` : ""}
                </div>
                {n.data ? <pre>{pretty(n.data)}</pre> : <p className="lf-dim lf-small">No data kept for this step.</p>}
              </div>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

function pretty(s: string): string {
  if (!/^[[{]/.test(s.trim())) return s
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return s
  }
}

interface Hit {
  runId: string
  source: TestSource
  title: string
  variant?: string
  at: string
  models: string[]
  case: Omit<TestCase, "neurons"> & { neurons: number }
}

/** Every stored case with this exact wording, newest first: how one line fared across every run that ever had it. */
export function LineHistory({ input, here, onOpen }: { input: string; here: string; onOpen: (runId: string, caseId: string) => void }) {
  const [hits, setHits] = useState<Hit[] | null>(null)
  useEffect(() => {
    let live = true
    setHits(null)
    void fetch(`/api/test-runs?exact=1&q=${encodeURIComponent(input.trim().toLowerCase())}`)
      .then((r) => r.json())
      .then((j: { hits?: Hit[] }) => live && setHits(j.hits ?? []))
      .catch(() => live && setHits([]))
    return () => {
      live = false
    }
  }, [input])
  if (!hits) return <p className="lf-dim lf-small">Looking through every stored run…</p>
  const others = hits.filter((h) => h.runId !== here)
  if (!others.length) return <p className="lf-dim lf-small">This exact wording is in no other stored run.</p>
  const passed = hits.filter((h) => h.case.status === "pass").length
  const judged = hits.filter((h) => ["pass", "fail", "error", "decline"].includes(h.case.status)).length
  return (
    <>
      <p className="lf-small">
        In <b>{hits.length}</b> runs{judged ? <> · passed <b>{passed}</b> of {judged}</> : null}.
      </p>
      <ol className="tr-hist">
        {hits.map((h) => (
          <li key={`${h.runId}:${h.case.id}`} className={h.runId === here ? "is-here" : undefined}>
            <button data-no95 type="button" onClick={() => onOpen(h.runId, h.case.id)}>
              <StatusLamp s={h.case.status} />
              <span className="lf-num lf-small">{when(h.at)}</span>
              <span className="tr-hist-src">{SOURCE_LABEL[h.source] ?? h.source}</span>
              <span className="tr-hist-got">{h.case.got ?? ""}</span>
              <span className="lf-dim lf-small">{h.variant ?? h.models.join(", ")}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

/** One case, whole: the exact wording, the expected and returned answers, the note, the neurons. */
export function CaseSheet({ c, runId, onClose, onOpen }: { c: TestCase; runId: string; onClose: () => void; onOpen: (runId: string, caseId: string) => void }) {
  return (
    <div className="tr-case">
      <div className="tr-case-head">
        <StatusLamp s={c.status} />
        <span className="tr-case-word">{WORD[c.status]}</span>
        <span className="lf-dim lf-small">{c.id}</span>
        <button data-no95 type="button" className="lf-key is-small" onClick={onClose}>
          Close <kbd>esc</kbd>
        </button>
      </div>
      <Sheet k="Exact wording" aside={`${c.input.length} chars`}>
        <pre className="tr-wording">{c.input}</pre>
      </Sheet>
      <div className="tr-case-pair">
        <Sheet k="Expected">
          <pre className="tr-wording">{c.expected ?? "(no right answer kept)"}</pre>
        </Sheet>
        <Sheet k="Came back" aside={[secs(c.ms), (c.models ?? []).join(", ")].filter(Boolean).join(" · ")}>
          <pre className="tr-wording">{c.got ?? "(nothing)"}</pre>
        </Sheet>
      </div>
      {c.note || c.tags?.length ? (
        <p className="lf-row lf-small">
          {c.note ? <span>{c.note}</span> : null}
          {(c.tags ?? []).map((t) => (
            <span key={t} className="lf-chip">
              {t}
            </span>
          ))}
        </p>
      ) : null}
      <Sheet k="Neurons" aside={`${c.neurons.length} steps, in order`}>
        <NeuronTimeline neurons={c.neurons} />
      </Sheet>
      <Sheet k="The same line in every other run">
        <LineHistory input={c.input} here={runId} onOpen={onOpen} />
      </Sheet>
    </div>
  )
}
