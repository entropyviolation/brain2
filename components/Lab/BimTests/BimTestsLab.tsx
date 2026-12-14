/**
 * components/Lab/BimTests/BimTestsLab.tsx — Test runs: every BIM chat scorecard, line by line and neuron by neuron
 *
 * Reads the hub (`/api/bim-test-runs`, read only): the cards `npm run bim:scorecard` saved to
 * `data/bim-scorecards/` and the line sets in `data/bim-test-sets/`. Pick a run to see its totals, the per-lane
 * table, the stage times, the neuron map (each lane, router, model and write, summed over the run), and every
 * line. Pick a line to see its reply, writes, proposed changes and its neuron timeline with each step's data.
 * Pick a second run to compare: lines gained and lost on the lane check. Runs nothing, writes nothing.
 * Three more views on the same page: Feedback, your thumbs and comments (`ResendFinder.tsx`), the lane coverage board
 * (`CoverageBoard.tsx`) and every test line with its expectation (`TestContents.tsx`).
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import type { SavedCard } from "@/lib/bim-scorecard/card"
import { areaCases } from "@/lib/bim-scorecard/areas"
import { formatGardenerRates, gardenerRates, loadGardenerVerdicts } from "@/lib/bim-scorecard/gardener"
import { lineChanges, neuronMap, neuronTree, type CardRow, type Change } from "@/lib/bim-scorecard/neurons"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"
import { CoverageBoard } from "./CoverageBoard"
import { ResendFinder } from "./ResendFinder"
import { TestContents } from "./TestContents"
import "./bim-tests.css"

interface RunHead {
  file: string
  variant?: string
  at?: string
  source?: string
  llm?: boolean
  n?: number
  totals?: { lane: number; action: number; clean: number }
  runMs?: number
  set?: string
  neurons?: boolean
  error?: string
}
interface SetHead {
  file: string
  n: number
}

const pc = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "–")
const secs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)}s` : `${Math.round(ms)}ms`)
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "")

async function getJson<T>(q: string): Promise<T> {
  const res = await fetch(`/api/bim-test-runs${q}`)
  const body = (await res.json()) as T & { ok?: boolean; error?: string }
  if (!res.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body
}

type View = "runs" | "resends" | "coverage" | "contents"
const VIEWS: { id: View; label: string; note: string }[] = [
  { id: "runs", label: "Runs", note: "BIM chat replayed on labelled lines: every run, every line, every neuron." },
  { id: "resends", label: "Feedback", note: "Your thumbs and comments on BIM chat replies. A thumbs down is a case; accepting, rejecting and sending again are not verdicts." },
  { id: "coverage", label: "Coverage", note: "Every BIM chat lane: its real lines, unit tests, vote cases and last pass. Red has no real line." },
  { id: "contents", label: "Test contents", note: "Every test line: what it expects (lane, chat lane, action, store change, fields) and what BIM last said." },
]

const CHANGE_WORD: Record<Change, string> = { gained: "gained", lost: "lost", "same-right": "", "same-wrong": "", new: "new", gone: "" }

export function BimTestsLab() {
  const [view, setTab] = useState<View>("runs")
  const [runs, setRuns] = useState<RunHead[] | null>(null)
  const [sets, setSets] = useState<SetHead[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [base, setBase] = useState<string | null>(null)
  const [card, setCard] = useState<SavedCard | null>(null)
  const [baseCard, setBaseCard] = useState<SavedCard | null>(null)
  const [row, setRow] = useState<string | null>(null)
  const [lane, setLane] = useState<string>("")
  const [only, setOnly] = useState<"all" | "miss" | "right" | "changed">("all")
  const [q, setQ] = useState("")
  const [actor, setActor] = useState<string>("")
  const [setView, setSetView] = useState<{ file: string; lines: { text: string; expectedLane: string; expectedAction?: string; expectedChatLane?: string; expectWrites?: unknown[]; notes?: string }[] } | null>(null)

  useEffect(() => {
    getJson<{ runs: RunHead[]; sets: SetHead[] }>("")
      .then((b) => {
        setRuns(b.runs)
        setSets(b.sets)
        if (b.runs[0]) setPick(b.runs[0].file)
      })
      .catch((e: Error) => setErr(e.message))
  }, [])
  useEffect(() => {
    setCard(null)
    setRow(null)
    if (!pick) return
    getJson<{ card: SavedCard }>(`?run=${encodeURIComponent(pick)}`)
      .then((b) => setCard(b.card))
      .catch((e: Error) => setErr(e.message))
  }, [pick])
  useEffect(() => {
    setBaseCard(null)
    if (!base) return
    getJson<{ card: SavedCard }>(`?run=${encodeURIComponent(base)}`)
      .then((b) => setBaseCard(b.card))
      .catch((e: Error) => setErr(e.message))
  }, [base])

  const rows = card?.rows ?? []
  const changes = useMemo(() => (baseCard ? lineChanges(baseCard.rows, rows) : null), [baseCard, rows])
  const neurons = useMemo(() => neuronMap(rows), [rows])
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (!lane || r.expected === lane) &&
        (only === "all" || (only === "miss" ? !r.laneRight : only === "right" ? r.laneRight : changes && ["gained", "lost"].includes(changes.get(r.id) ?? ""))) &&
        (!words || `${r.text} ${r.reply} ${r.route ?? ""}`.toLowerCase().includes(words)) &&
        (!actor || (r.neurons ?? []).some((n) => n.actor === actor && n.status !== "skip")),
    )
  }, [rows, lane, only, q, actor, changes])
  const open = rows.find((r) => r.id === row) ?? null
  const gained = changes ? [...changes.values()].filter((c) => c === "gained").length : 0
  const lost = changes ? [...changes.values()].filter((c) => c === "lost").length : 0

  const rail = (
    <>
      <RailStep n={1} title="Runs" em={runs ? runs.length : "…"}>
        {err ? <p className="lf-error">{err}</p> : null}
        {runs && !runs.length ? <p className="lf-dim">No runs yet. Run npm run bim:scorecard.</p> : null}
        <ul className="lf-list bt-runs">
          {(runs ?? []).map((r) => (
            <li key={r.file}>
              <button type="button" className={`lf-pick${pick === r.file ? " is-on" : ""}`} onClick={() => setPick(r.file)} title={r.file}>
                <Lamp state={r.llm ? "on" : "dim"} title={r.llm ? "LLM on" : "code only"} />
                <span className="bt-run-name">
                  {r.set ?? r.source ?? r.file}
                  <small>
                    {when(r.at)} · {r.variant} · {r.n} lines{r.neurons ? " · neurons" : ""}
                  </small>
                </span>
                <small>{r.totals && r.n ? pc(r.totals.lane, r.n) : ""}</small>
              </button>
            </li>
          ))}
        </ul>
      </RailStep>
      <RailStep n={2} title="Compare with" em={changes ? `+${gained} −${lost}` : undefined}>
        <select className="bt-select" value={base ?? ""} onChange={(e) => setBase(e.target.value || null)}>
          <option value="">none</option>
          {(runs ?? [])
            .filter((r) => r.file !== pick)
            .map((r) => (
              <option key={r.file} value={r.file}>
                {when(r.at)} · {r.variant} · {r.set ?? r.source}
              </option>
            ))}
        </select>
        <p className="lf-dim lf-small">Lines are matched by case id (time and words). Gained and lost are on the lane check.</p>
      </RailStep>
      <RailStep n={3} title="Filter" em={`${shown.length}/${rows.length}`}>
        <input className="bt-input" placeholder="words in the line, reply or route" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="bt-select" value={lane} onChange={(e) => setLane(e.target.value)}>
          <option value="">every expected lane</option>
          {Object.keys(card?.byLane ?? {})
            .sort()
            .map((l) => (
              <option key={l} value={l}>
                {l} ({card!.byLane[l]!.n})
              </option>
            ))}
        </select>
        <div className="bt-seg">
          {(["all", "miss", "right", ...(changes ? (["changed"] as const) : [])] as const).map((k) => (
            <button key={k} type="button" className={`lf-key${only === k ? " is-on" : ""}`} onClick={() => setOnly(k)}>
              {k}
            </button>
          ))}
        </div>
        {actor ? (
          <p className="lf-small">
            Only lines where <code>{actor}</code> fired.{" "}
            <button type="button" className="bt-link" onClick={() => setActor("")}>
              clear
            </button>
          </p>
        ) : null}
      </RailStep>
      <RailStep n={4} title="Line sets" em={sets.length}>
        <ul className="lf-list">
          {sets.map((s) => (
            <li key={s.file}>
              <button
                type="button"
                className={`lf-pick${setView?.file === s.file ? " is-on" : ""}`}
                onClick={() =>
                  setView?.file === s.file
                    ? setSetView(null)
                    : getJson<{ lines: { text: string; expectedLane: string; expectedAction?: string; expectedChatLane?: string; expectWrites?: unknown[]; notes?: string }[] }>(`?set=${encodeURIComponent(s.file)}`)
                        .then((b) => setSetView({ file: s.file, lines: b.lines }))
                        .catch((e: Error) => setErr(e.message))
                }
              >
                <span className="bt-run-name">{s.file}</span>
                <small>{s.n}</small>
              </button>
            </li>
          ))}
        </ul>
        <p className="lf-dim lf-small">Run one: npm run bim:scorecard -- --llm --file data/bim-test-sets/NAME.jsonl</p>
      </RailStep>
    </>
  )

  return (
    <LabFrame
      title="Test runs"
      note={VIEWS.find((v) => v.id === view)!.note}
      right={
        <div className="lf-tabs" role="tablist">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? "is-on" : ""} onClick={() => setTab(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      }
      data-ui-name="BIM test runs"
    >
      {view === "resends" ? <ResendFinder /> : null}
      {view === "coverage" ? <CoverageBoard /> : null}
      {view === "contents" ? <TestContents /> : null}
      {view === "runs" ? (
      <LabCols rail={rail}>
        {setView ? (
          <Sheet k={`Line set · ${setView.file}`} aside={<button type="button" className="bt-link" onClick={() => setSetView(null)}>close</button>}>
            <table className="lf-table bt-set">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Lane</th>
                  <th>Chat lane</th>
                  <th>Expected action</th>
                  <th>Store change</th>
                </tr>
              </thead>
              <tbody>
                {setView.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="lf-wrap bt-clip">{l.text}</td>
                    <td>
                      <span className="lf-chip">{l.expectedLane}</span>
                    </td>
                    <td>{l.expectedChatLane ? <span className="lf-chip">{l.expectedChatLane}</span> : null}</td>
                    <td className="lf-small">
                      {l.expectedAction}
                      {l.notes ? <small className="lf-dim"> · {l.notes.slice(0, 140)}</small> : null}
                    </td>
                    <td className="lf-small lf-num">{(l.expectWrites ?? []).map((w) => (typeof w === "string" ? w : JSON.stringify(w))).join(" ; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        ) : null}
        {!card ? (
          <p className="lf-empty">{pick ? "Loading the run…" : "Pick a run."}</p>
        ) : (
          <>
            <Plate
              lamp={card.n && card.totals.lane / card.n >= 0.7 ? "on" : "split"}
              word={`${pc(card.totals.lane, card.n)} lane`}
              sub={`${card.kind === "convo" ? `conversations ${card.convos?.right ?? 0}/${card.convos?.of ?? 0} whole · ` : ""}${card.source} · ${card.llm ? "LLM on" : "code only"} · ${when(card.at)} · ${card.n} ${card.kind === "convo" ? "turns" : "lines"}${card.skipped ? `, ${card.skipped} ${card.kind === "convo" ? "context" : "skipped"}` : ""}${card.judged ? ` · judge ${card.judged.pass} pass, ${card.judged.partial} partial, ${card.judged.fail} fail` : ""}`}
              right={
                <>
                  <span>
                    action <b>{pc(card.totals.action, card.n)}</b>
                  </span>
                  <span>
                    clean <b className="is-split">{pc(card.totals.clean, card.n)}</b>
                  </span>
                  <span>
                    {card.modelCalls.perTurn} model calls a turn · p50 {secs(card.stages.turnMs.p50)} · p95 {secs(card.stages.turnMs.p95)}
                  </span>
                </>
              }
            />

            <AreasSheet card={card} />

            <GardenerRatesSheet />

            <div className="bt-grid">
              <Sheet k="By expected lane" aside="where the misses went">
                <table className="lf-table">
                  <thead>
                    <tr>
                      <th>Lane</th>
                      <th>n</th>
                      <th>Lane</th>
                      <th>Action</th>
                      <th>Clean</th>
                      <th>Went to</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(card.byLane)
                      .sort((a, b) => b[1].n - a[1].n)
                      .map(([l, s]) => (
                        <tr key={l} className={lane === l ? "is-on" : ""} onClick={() => setLane(lane === l ? "" : l)}>
                          <td>
                            <span className="lf-chip">{l}</span>
                          </td>
                          <td className="lf-num">{s.n}</td>
                          <td>
                            <Meter v={s.lane} n={s.n} />
                          </td>
                          <td className="lf-num">{pc(s.action, s.n)}</td>
                          <td className="lf-num">{pc(s.clean, s.n)}</td>
                          <td className="lf-small">
                            {Object.entries(s.wentTo)
                              .sort((a, b) => b[1] - a[1])
                              .map(([k, v]) => `${k} ${v}`)
                              .join(" · ")}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Sheet>
              <Sheet k="Stage times" aside="p50 · p95 · max">
                <table className="lf-table">
                  <tbody>
                    {Object.entries(card.stages).map(([k, s]) => (
                      <tr key={k}>
                        <td>{k.replace(/Ms$/, "")}</td>
                        <td className="lf-num">{secs(s.p50)}</td>
                        <td className="lf-num">{secs(s.p95)}</td>
                        <td className="lf-num">{secs(s.max)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="lf-small lf-dim">
                  Model calls by stage:{" "}
                  {Object.entries(card.modelCalls.byStage)
                    .map(([k, v]) => `${k} ${v}`)
                    .join(" · ") || "none"}
                </p>
              </Sheet>
            </div>

            <Sheet k="Neuron map" aside={neurons.length ? "every lane, router, model and write, summed over the run. Click one to filter the lines" : "this run kept no neurons (made before 2026-12-01)"}>
              {neurons.length ? (
                <table className="lf-table bt-neurons">
                  <thead>
                    <tr>
                      <th>Neuron</th>
                      <th>Fired</th>
                      <th>Took / ok</th>
                      <th>Pass</th>
                      <th>Skip</th>
                      <th>Err</th>
                      <th>Model calls</th>
                      <th>Total</th>
                      <th>Avg</th>
                      <th>Max</th>
                      <th>On misses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {neurons.map((s) => (
                      <tr key={s.actor} className={actor === s.actor ? "is-on" : ""} onClick={() => setActor(actor === s.actor ? "" : s.actor)}>
                        <td>
                          <code>{s.actor}</code>
                        </td>
                        <td className="lf-num">
                          <Heat v={s.fired} max={rows.length} />
                        </td>
                        <td className="lf-num">
                          {s.took.length ? <b>{s.took.length}</b> : null}
                          {s.took.length ? " / " : ""}
                          {s.ok}
                        </td>
                        <td className="lf-num">{s.pass || ""}</td>
                        <td className="lf-num lf-dim">{s.skip || ""}</td>
                        <td className="lf-num">{s.error ? <span className="lf-error">{s.error}</span> : ""}</td>
                        <td className="lf-num">{s.calls || ""}</td>
                        <td className="lf-num">{secs(s.ms)}</td>
                        <td className="lf-num">{s.fired ? secs(s.ms / s.fired) : ""}</td>
                        <td className="lf-num">{secs(s.maxMs)}</td>
                        <td className="lf-num">{s.fired ? pc(s.onMisses, s.fired) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </Sheet>

            <Sheet k="Lines" aside={`${shown.length} shown`}>
              <table className="lf-table bt-rows">
                <thead>
                  <tr>
                    <th />
                    <th>Line</th>
                    <th>Expected → observed</th>
                    <th>Route</th>
                    <th>Time</th>
                    {changes ? <th>Δ</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className={row === r.id ? "is-on" : ""} onClick={() => setRow(row === r.id ? null : r.id)}>
                      <td className="bt-lamps">
                        <Lamp state={r.laneRight ? "on" : "off"} title="lane" />
                        <Lamp state={r.actionRight ? "on" : "off"} title="action" />
                        <Lamp state={r.invented.length ? "split" : "dim"} title={r.invented.length ? `invented: ${r.invented.join(", ")}` : "clean"} />
                      </td>
                      <td className="lf-wrap bt-clip">
                        {r.convo ? (
                          <small className="lf-dim">
                            {r.convo.title} · turn {r.convo.turn} of {r.convo.of}
                          </small>
                        ) : null}
                        {r.text}
                        <small>{r.reply.slice(0, 160)}</small>
                        {r.judge ? <span className={`lf-chip${r.judge.verdict === "pass" ? " is-sea" : r.judge.verdict === "fail" ? " is-corn" : ""}`}>judge {r.judge.verdict}</span> : null}
                      </td>
                      <td>
                        <span className="lf-chip">{r.expected}</span> → <span className={`lf-chip${r.laneRight ? " is-sea" : " is-corn"}`}>{r.observed}</span>
                      </td>
                      <td className="lf-small lf-wrap">{r.route ?? r.kind ?? ""}</td>
                      <td className="lf-num">{secs(r.ms)}</td>
                      {changes ? <td className="lf-small">{CHANGE_WORD[changes.get(r.id) ?? "same-right"]}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Sheet>
          </>
        )}
        {open ? <LineDetail r={open} onClose={() => setRow(null)} /> : null}
      </LabCols>
      ) : null}
    </LabFrame>
  )
}

/** The Gardener's accept rate per job, from this device's verdicts (`lib/bim-scorecard/gardener.ts`). */
function GardenerRatesSheet() {
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    const rows = loadGardenerVerdicts()
    setLine(rows.length ? formatGardenerRates(gardenerRates(rows)) : null)
  }, [])
  if (!line) return null
  return (
    <Sheet k="Gardener" aside="accepted over decided, per job · auto rows left out">
      <p className="lf-small">{line}</p>
    </Sheet>
  )
}

/** Every area of the run (`lib/bim-scorecard/areas.ts`), worst first: what the floors hold. */
function AreasSheet({ card }: { card: SavedCard }) {
  const [all, setAll] = useState(false)
  const rows = useMemo(
    () =>
      Object.entries(areaCases(card))
        .map(([area, c]) => ({ area, right: c.pass.length, n: c.pass.length + c.fail.length }))
        .sort((a, b) => a.right / Math.max(1, a.n) - b.right / Math.max(1, b.n) || b.n - a.n),
    [card],
  )
  const shown = all ? rows : rows.slice(0, 12)
  return (
    <Sheet k="Areas" aside={<>{rows.length} areas, worst first · the floors hold every one · <button type="button" className="bt-link" onClick={() => setAll(!all)}>{all ? "fewer" : "all"}</button></>}>
      <table className="lf-table">
        <tbody>
          {shown.map((a) => (
            <tr key={a.area}>
              <td>
                <span className="lf-chip">{a.area}</span>
              </td>
              <td>
                <Meter v={a.right} n={a.n} />
              </td>
              <td className="lf-num">
                {a.right}/{a.n}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Sheet>
  )
}

function Meter({ v, n }: { v: number; n: number }) {
  return (
    <span className="bt-meter">
      <span className="lf-bar is-sea">
        <span style={{ width: `${n ? (v / n) * 100 : 0}%` }} />
      </span>
      <span className="lf-num">{pc(v, n)}</span>
    </span>
  )
}

function Heat({ v, max }: { v: number; max: number }) {
  return (
    <span className="bt-meter">
      <span className="lf-bar">
        <span style={{ width: `${max ? Math.min(100, (v / max) * 100) : 0}%` }} />
      </span>
      <span className="lf-num">{v}</span>
    </span>
  )
}

function LineDetail({ r, onClose }: { r: CardRow; onClose: () => void }) {
  const tree = neuronTree(r.neurons ?? [])
  const end = Math.max(1, r.ms, ...tree.map((x) => x.n.t1))
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <div className="bt-detail" role="dialog" aria-label="Line detail">
      <Sheet k="Line" aside={<button type="button" className="bt-link" onClick={onClose}>close</button>}>
        <p className="lf-wrap bt-said">{r.text}</p>
        <p className="lf-small">
          expected <span className="lf-chip">{r.expected}</span>
          {r.expectedAction ? ` (${r.expectedAction})` : ""} · observed <span className={`lf-chip${r.laneRight ? " is-sea" : " is-corn"}`}>{r.observed}</span> · {r.status ?? ""} {r.kind ? `· ${r.kind}` : ""} · {secs(r.ms)}
          {r.route ? (
            <>
              {" "}
              · route <code>{r.route}</code>
            </>
          ) : null}
        </p>
      </Sheet>
      {r.convo?.before.length ? (
        <Sheet k="Before this turn" aside={`${r.convo.title} · ${r.convo.tags.join(", ")}`}>
          <ol className="lf-list">
            {r.convo.before.map((t, i) => (
              <li key={i} className="lf-wrap lf-small">
                {t}
              </li>
            ))}
          </ol>
        </Sheet>
      ) : null}
      <Sheet k="Reply">
        <pre className="bt-pre">{r.reply}</pre>
      </Sheet>
      {r.checks?.length ? (
        <Sheet k="Checks">
          <ul className="lf-list">
            {r.checks.map((c, i) => (
              <li key={i}>
                <Lamp state={c.ok ? "on" : "off"} title={c.ok ? "met" : "missed"} />
                <span className="lf-chip">{c.name}</span>
                <span className="lf-wrap lf-small">
                  wanted {c.want}
                  {c.ok ? null : <small> · got {c.got}</small>}
                </span>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
      {r.judge ? (
        <Sheet k="Judge" aside={`${r.judge.model} · ${secs(r.judge.ms)}`}>
          <p className="lf-small">
            <span className={`lf-chip${r.judge.verdict === "pass" ? " is-sea" : r.judge.verdict === "fail" ? " is-corn" : ""}`}>{r.judge.verdict}</span> {r.judge.why}
          </p>
          {r.judge.missing.length ? <p className="lf-small">Missing: {r.judge.missing.join(" · ")}</p> : null}
          {r.judge.wrong.length ? <p className="lf-small lf-error">Wrong: {r.judge.wrong.join(" · ")}</p> : null}
        </Sheet>
      ) : null}
      {r.writes?.length || r.cards?.length || r.plan?.length || r.invented.length ? (
        <Sheet k="Writes and proposals">
          {r.invented.length ? <p className="lf-error">Invented: {r.invented.join(", ")}</p> : null}
          <ul className="lf-list">
            {(r.writes ?? []).map((w, i) => (
              <li key={`w${i}`}>
                <span className="lf-chip is-strong">{w.kind}</span>
                <span className="lf-wrap">{w.summary ?? w.raw}</span>
              </li>
            ))}
            {(r.plan ?? []).map((p, i) => (
              <li key={`p${i}`}>
                <span className="lf-chip is-corn">{p.kind}</span>
                <span className="lf-wrap">
                  {p.title}
                  <small>
                    {Object.entries(p.fields)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(" · ")}
                  </small>
                </span>
              </li>
            ))}
            {(r.cards ?? []).map((c) => (
              <li key={c}>
                <span className="lf-chip">card</span> <code>{c}</code>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
      <Sheet k="Neurons" aside={tree.length ? `${tree.length} steps · click one for its data` : "none kept for this run"}>
        <div className="bt-timeline">
          {tree.map(({ n, depth }) => (
            <div key={n.id} className={`bt-neuron is-${n.status}`}>
              <button type="button" className="bt-neuron-head" style={{ paddingLeft: 6 + depth * 14 }} onClick={() => setOpenId(openId === n.id ? null : n.id)}>
                <Lamp state={n.status === "ok" ? "on" : n.status === "error" ? "split" : n.status === "skip" ? "off" : "dim"} title={n.status} />
                <code>{n.actor}</code>
                <span className="lf-dim lf-small">{n.kind}</span>
                {n.model ? <span className="lf-chip">{n.model}</span> : null}
                {n.note ? <span className="lf-small bt-note">{n.note}</span> : null}
                <span className="bt-track" aria-hidden>
                  <span style={{ left: `${(n.t0 / end) * 100}%`, width: `${Math.max(0.6, ((n.t1 - n.t0) / end) * 100)}%` }} />
                </span>
                <span className="lf-num lf-small">{secs(n.t1 - n.t0)}</span>
              </button>
              {openId === n.id && n.data ? <pre className="bt-pre">{n.data}</pre> : null}
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
