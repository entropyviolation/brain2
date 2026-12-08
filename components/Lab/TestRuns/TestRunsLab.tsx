/**
 * components/Lab/TestRuns/TestRunsLab.tsx — Tests: every test Brain2 has run, kept, down to the neuron
 *
 * Reads `/api/test-runs` (`scripts/test-runs-api.mjs`): BIM scorecards, the Agent bench, Swarm votes and benches,
 * the Critic gold bench, the BIM flow bench and flow runs, Idea swarm scores, vitest and live model tests, model
 * calls, person verdicts and Traces, all in one shape (`lib/test-runs/types.ts`). Filter by source, agent, model,
 * tag, result and date; see pass rate over time per set; open a run to read every case by its exact wording; open a
 * case for its neurons and every other run of the same line; diff two runs of a set and see which cases flipped.
 * Search every case ever stored. Reads only. Esc closes a case, then a run, then leaves for the Agent lab.
 */
"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { diffRuns, filterHeads, passRate, seriesOf, type CaseDiff, type Flip } from "@/lib/test-runs/ops"
import { SOURCE_LABEL, type CaseStatus, type TestCase, type TestRun, type TestRunHead, type TestSource } from "@/lib/test-runs/types"
import { LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"
import { CaseSheet, Meter, pct, RateLine, secs, StatusLamp, when, WORD } from "./TestRunsParts"
import "./test-runs.css"

type Result = "any" | "fails" | "clean"
type CaseView = "all" | "fail" | "pass" | "other"

interface Hit {
  runId: string
  source: TestSource
  title: string
  variant?: string
  at: string
  models: string[]
  case: Omit<TestCase, "neurons"> & { neurons: number }
}

const FLIP_WORD: Record<Flip, string> = { lost: "lost", gained: "gained", changed: "changed", new: "new", gone: "gone", "same-fail": "still failing", "same-pass": "same" }

function readUrl() {
  if (typeof window === "undefined") return { run: null, kase: null }
  const u = new URLSearchParams(window.location.search)
  return { run: u.get("run"), kase: u.get("case") }
}

function writeUrl(run: string | null, kase: string | null) {
  const u = new URL(window.location.href)
  if (run) u.searchParams.set("run", run)
  else u.searchParams.delete("run")
  if (kase) u.searchParams.set("case", kase)
  else u.searchParams.delete("case")
  window.history.replaceState(null, "", u.toString())
}

/** "Today", "Yesterday", or the date: the heading a day of runs sits under. */
function dayLabel(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(new Date()) - day(d)) / 86400000)
  const date = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
  return diff === 0 ? `Today · ${date}` : diff === 1 ? `Yesterday · ${date}` : date
}

const isNarrowCode = (h: TestRunHead) => h.source === "vitest" && h.set !== "vitest:suite"

export function TestRunsLab() {
  const [heads, setHeads] = useState<TestRunHead[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [sources, setSources] = useState<Set<string>>(new Set())
  const [agent, setAgent] = useState("")
  const [model, setModel] = useState("")
  const [tag, setTag] = useState("")
  const [result, setResult] = useState<Result>("any")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [set, setSet] = useState("")
  // Code-test runs of a few files (other sessions' edits) outnumber everything else; whole-suite runs always show.
  const [narrowCode, setNarrowCode] = useState(false)
  const [runId, setRunId] = useState<string | null>(null)
  const [run, setRun] = useState<TestRun | null>(null)
  const [caseId, setCaseId] = useState<string | null>(null)
  const [other, setOther] = useState<string>("")
  const [otherRun, setOtherRun] = useState<TestRun | null>(null)
  const [view, setView] = useState<CaseView>("all")
  const [caseQ, setCaseQ] = useState("")
  const [hits, setHits] = useState<{ q: string; hits: Hit[]; capped: boolean } | null>(null)
  const [limit, setLimit] = useState(120)

  useEffect(() => {
    void fetch("/api/test-runs")
      .then((r) => r.json())
      .then((j: { ok: boolean; heads?: TestRunHead[]; error?: string }) => (j.ok ? setHeads(j.heads ?? []) : setError(j.error ?? "Could not read the runs")))
      .catch(() => setError("The hub did not answer."))
    const u = readUrl()
    if (u.run) setRunId(u.run)
    if (u.kase) setCaseId(u.kase)
  }, [])

  const fetchRun = useCallback(async (id: string): Promise<TestRun | null> => {
    try {
      const j = (await (await fetch(`/api/test-runs?id=${encodeURIComponent(id)}`)).json()) as { ok: boolean; run?: TestRun }
      return j.ok ? (j.run ?? null) : null
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let live = true
    setRun(null)
    if (runId) void fetchRun(runId).then((r) => live && setRun(r))
    return () => {
      live = false
    }
  }, [runId, fetchRun])

  useEffect(() => {
    let live = true
    setOtherRun(null)
    if (other) void fetchRun(other).then((r) => live && setOtherRun(r))
    return () => {
      live = false
    }
  }, [other, fetchRun])

  useEffect(() => {
    if (typeof window !== "undefined") writeUrl(runId, caseId)
  }, [runId, caseId])

  const openRun = (id: string | null, kase: string | null = null) => {
    setRunId(id)
    setCaseId(kase)
    setOther("")
    setView("all")
    setCaseQ("")
    window.scrollTo({ top: 0 })
  }

  // Esc closes a case, then a run; LabFrame then leaves for the Agent lab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const el = document.activeElement as HTMLElement | null
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      if (caseId) {
        e.preventDefault()
        setCaseId(null)
      } else if (runId) {
        e.preventDefault()
        openRun(null)
      } else if (hits) {
        e.preventDefault()
        setHits(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const all = useMemo(() => heads ?? [], [heads])
  const options = useMemo(() => {
    const count = (xs: string[]) => {
      const m = new Map<string, number>()
      for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1)
      return [...m.entries()].sort((a, b) => b[1] - a[1])
    }
    return {
      sources: count(all.map((h) => h.source)),
      agents: count(all.map((h) => h.agent ?? "")),
      models: count(all.flatMap((h) => h.models)),
      tags: count(all.flatMap((h) => h.tags)),
    }
  }, [all])

  const shown = useMemo(() => {
    const f = filterHeads(all, { q, sources, agent, model, tag, result, from, to }).filter((h) => narrowCode || sources.has("vitest") || !isNarrowCode(h))
    return set ? f.filter((h) => h.set === set) : f
  }, [all, q, sources, agent, model, tag, result, from, to, set, narrowCode])
  const hiddenCode = useMemo(() => (narrowCode || sources.has("vitest") ? 0 : all.filter(isNarrowCode).length), [all, narrowCode, sources])
  // Sets with the most history first: they are the ones a pass-rate line says something about.
  const series = useMemo(() => seriesOf(shown).sort((a, b) => b.runs - a.runs || b.last.at.localeCompare(a.last.at)), [shown])
  const totals = useMemo(() => {
    let n = 0
    let pass = 0
    let fail = 0
    let neurons = 0
    for (const h of shown) {
      n += h.n
      pass += h.pass
      fail += h.fail
      neurons += h.neurons
    }
    const first = shown.length ? shown[shown.length - 1]!.at : null
    return { n, pass, fail, neurons, first }
  }, [shown])
  const byModel = useMemo(() => {
    const m = new Map<string, { runs: number; n: number; pass: number; fail: number }>()
    for (const h of shown)
      for (const mod of h.models) {
        const s = m.get(mod) ?? { runs: 0, n: 0, pass: 0, fail: 0 }
        s.runs++
        s.n += h.n
        s.pass += h.pass
        s.fail += h.fail
        m.set(mod, s)
      }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n)
  }, [shown])

  async function searchCases() {
    const words = q.trim()
    if (!words) return
    openRun(null)
    try {
      const j = (await (await fetch(`/api/test-runs?q=${encodeURIComponent(words.toLowerCase())}`)).json()) as { hits?: Hit[]; capped?: boolean }
      setHits({ q: words, hits: j.hits ?? [], capped: !!j.capped })
    } catch {
      setHits({ q: words, hits: [], capped: false })
    }
  }

  const toggleSource = (s: string) =>
    setSources((prev) => {
      const next = new Set(prev)
      if (next.has(s)) next.delete(s)
      else next.add(s)
      return next
    })
  const clearAll = () => {
    setQ("")
    setSources(new Set())
    setAgent("")
    setModel("")
    setTag("")
    setResult("any")
    setFrom("")
    setTo("")
    setSet("")
  }
  const filtered = q || sources.size || agent || model || tag || result !== "any" || from || to || set

  const runHead = runId ? all.find((h) => h.id === runId) : undefined
  const siblings = useMemo(() => (run ? all.filter((h) => h.set === run.set).sort((a, b) => a.at.localeCompare(b.at)) : []), [run, all])
  // Compare with the run before this one by default.
  useEffect(() => {
    if (!run || other) return
    const i = siblings.findIndex((h) => h.id === run.id)
    if (i > 0) setOther(siblings[i - 1]!.id)
  }, [run, siblings, other])
  const diff = useMemo<CaseDiff[] | null>(() => (run && otherRun ? diffRuns(otherRun, run) : null), [run, otherRun])
  const flipOf = useMemo(() => new Map((diff ?? []).map((d) => [d.id, d.flip])), [diff])
  const openCase = run?.cases.find((c) => c.id === caseId) ?? null

  const caseRows = useMemo(() => {
    if (!run) return []
    const w = caseQ.trim().toLowerCase()
    const isOther = (s: CaseStatus) => s !== "pass" && s !== "fail" && s !== "error"
    return run.cases.filter((c) => {
      if (view === "pass" && c.status !== "pass") return false
      if (view === "fail" && c.status !== "fail" && c.status !== "error") return false
      if (view === "other" && !isOther(c.status)) return false
      if (w && !`${c.input}\n${c.got ?? ""}\n${c.expected ?? ""}\n${c.note ?? ""}`.toLowerCase().includes(w)) return false
      return true
    })
  }, [run, view, caseQ])

  const setRuns = useMemo(() => siblings.slice().reverse(), [siblings])
  const runRail = (
    <>
      <RailStep n={1} title="Back">
        <button data-no95 type="button" className="lf-key" onClick={() => openRun(null)}>
          ← All runs
        </button>
        <p>Your filters are kept for when you go back.</p>
      </RailStep>
      <RailStep n={2} title="Runs of this set" em={setRuns.length ? `${setRuns.length}` : undefined}>
        <ol className="tr-sets tr-setruns">
          {setRuns.slice(0, 60).map((h) => (
            <li key={h.id}>
              <button data-no95 type="button" className={h.id === runId ? "is-on" : undefined} aria-current={h.id === runId ? "true" : undefined} onClick={() => openRun(h.id)}>
                <span className="tr-set-name">
                  <b>{when(h.at)}</b>
                  <span className="lf-dim lf-small">{h.variant ?? SOURCE_LABEL[h.source] ?? h.source}</span>
                </span>
                <span />
                <span className="tr-set-rate lf-num">{pct(passRate(h))}</span>
              </button>
            </li>
          ))}
        </ol>
      </RailStep>
    </>
  )

  const rail = (
    <>
      <RailStep n={1} title="Find" em={heads ? `${all.length} runs` : undefined}>
        <input
          type="search"
          placeholder="Words in a title, model, tag…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void searchCases()
          }}
        />
        <div className="lf-row">
          <button data-no95 type="button" className="lf-key is-small" disabled={!q.trim()} onClick={() => void searchCases()}>
            Search every case
          </button>
          {filtered ? (
            <button data-no95 type="button" className="lf-key is-small" onClick={clearAll}>
              Clear filters
            </button>
          ) : null}
        </div>
        <p>The box narrows the runs. Search every case looks inside every stored case: its wording, its answer, its note.</p>
      </RailStep>
      <RailStep n={2} title="Source" em={sources.size ? `${sources.size} on` : "all"}>
        <div className="tr-srcs">
          {options.sources.map(([s, n]) => (
            <button data-no95 key={s} type="button" className={`tr-src${sources.has(s) ? " is-on" : ""}`} aria-pressed={sources.has(s)} onClick={() => toggleSource(s)}>
              <span>{SOURCE_LABEL[s as TestSource] ?? s}</span>
              <b className="lf-num">{n}</b>
            </button>
          ))}
        </div>
        {hiddenCode || narrowCode ? (
          <label className="lf-switch lf-small">
            <input type="checkbox" checked={narrowCode} onChange={(e) => setNarrowCode(e.target.checked)} />
            <span>Show code-test runs of a few files{hiddenCode ? ` (${hiddenCode} hidden)` : ""}. Whole-suite runs always show; picking Code tests shows all.</span>
          </label>
        ) : null}
      </RailStep>
      <RailStep n={3} title="Narrow">
        <label className="tr-field">
          <span>Agent</span>
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">any</option>
            {options.agents.map(([a, n]) => (
              <option key={a} value={a}>
                {a} ({n})
              </option>
            ))}
          </select>
        </label>
        <label className="tr-field">
          <span>Model</span>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">any</option>
            {options.models.map(([m, n]) => (
              <option key={m} value={m}>
                {m} ({n})
              </option>
            ))}
          </select>
        </label>
        <label className="tr-field">
          <span>Tag</span>
          <select value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">any</option>
            {options.tags.slice(0, 80).map(([t, n]) => (
              <option key={t} value={t}>
                {t} ({n})
              </option>
            ))}
          </select>
        </label>
        <div className="lf-tabs tr-seg" role="group" aria-label="Result">
          {(["any", "fails", "clean"] as Result[]).map((r) => (
            <button data-no95 key={r} type="button" className={result === r ? "is-on" : ""} aria-pressed={result === r} onClick={() => setResult(r)}>
              {{ any: "Any", fails: "Has fails", clean: "No fails" }[r]}
            </button>
          ))}
        </div>
        <div className="tr-dates">
          <label className="tr-field">
            <span>From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="tr-field">
            <span>To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      </RailStep>
      <RailStep n={4} title="Sets" em={`${series.length}`}>
        <p>Pass rate per set over its runs, oldest left. Click a set to keep only its runs.</p>
        <ol className="tr-sets">
          {series.slice(0, 60).map((s) => (
            <li key={s.set}>
              <button data-no95 type="button" className={set === s.set ? "is-on" : undefined} aria-pressed={set === s.set} onClick={() => setSet(set === s.set ? "" : s.set)}>
                <span className="tr-set-name">
                  <b>{s.title}</b>
                  <span className="lf-dim lf-small">
                    {SOURCE_LABEL[s.source] ?? s.source} · {s.runs} run{s.runs === 1 ? "" : "s"}
                  </span>
                </span>
                <RateLine points={s.points} w={96} h={26} />
                <span className="tr-set-rate lf-num">{pct(passRate(s.last))}</span>
              </button>
            </li>
          ))}
        </ol>
      </RailStep>
    </>
  )

  return (
    <LabFrame
      title="Tests"
      note="Every test Brain2 has run, kept: each case by its exact wording, each step inside it."
      data-ui-name="Tests lab"
      data-ui-docs="components/Lab/TestRuns/README.md"
      right={
        runId ? (
          <button data-no95 type="button" className="lf-key" onClick={() => openRun(null)}>
            ← All runs
          </button>
        ) : undefined
      }
    >
      <LabCols rail={runId ? runRail : rail}>
        {error ? (
          <div className="lf-empty">
            <b>No runs to show.</b>
            {error}
          </div>
        ) : !heads ? (
          <div className="lf-empty">
            <b>Reading every stored run…</b>
            The archive goes back to 2026-10-30.
          </div>
        ) : runId ? (
          <RunView
            head={runHead}
            run={run}
            siblings={siblings}
            other={other}
            setOther={setOther}
            otherRun={otherRun}
            diff={diff}
            flipOf={flipOf}
            caseRows={caseRows}
            view={view}
            setView={setView}
            caseQ={caseQ}
            setCaseQ={setCaseQ}
            openCase={openCase}
            setCaseId={setCaseId}
            openRun={openRun}
          />
        ) : hits ? (
          <HitsView hits={hits} onOpen={openRun} onClose={() => setHits(null)} />
        ) : (
          <>
            <Plate
              lamp={totals.fail ? "split" : "on"}
              word={`${shown.length} runs`}
              sub={`${totals.n.toLocaleString()} cases · ${totals.neurons.toLocaleString()} neurons${totals.first ? ` · since ${when(totals.first)}` : ""}`}
              right={
                <>
                  <b>{pct(totals.pass + totals.fail ? totals.pass / (totals.pass + totals.fail) : null)}</b>
                  <span>
                    {totals.pass.toLocaleString()} passed · {totals.fail.toLocaleString()} failed
                  </span>
                </>
              }
            />
            {set && series[0] ? (
              <Sheet k={`Pass rate over time · ${series[0].title}`} aside={`${series[0].runs} runs`}>
                <RateLine points={series[0].points} w={860} h={120} onPick={(id) => openRun(id)} />
                <p className="lf-dim lf-small">Each dot is a run. Click one to open it.</p>
              </Sheet>
            ) : null}
            <Sheet k="Runs" aside={`newest first${shown.length > limit ? ` · showing ${limit} of ${shown.length}` : ""}`}>
              {shown.length ? (
                <div className="tr-table" role="table">
                  <div className="tr-tr is-head" role="row">
                    <span />
                    <span>When</span>
                    <span>Set and run</span>
                    <span>Models</span>
                    <span className="lf-num">Cases</span>
                    <span>Pass</span>
                    <span className="lf-num">Neurons</span>
                  </div>
                  {shown.slice(0, limit).map((h, i, arr) => {
                    const r = passRate(h)
                    const day = dayLabel(h.at)
                    const newDay = i === 0 || day !== dayLabel(arr[i - 1]!.at)
                    return (
                      <Fragment key={h.id}>
                        {newDay ? <div className="tr-day" role="row">{day}</div> : null}
                      <button data-no95 type="button" className="tr-tr" role="row" onClick={() => openRun(h.id)}>
                        <StatusLamp s={h.fail ? "fail" : h.pass ? "pass" : "review"} />
                        <span className="lf-num lf-small">{when(h.at)}</span>
                        <span className="tr-run-name">
                          <b>{h.title}</b>
                          <span className="lf-dim lf-small">
                            {SOURCE_LABEL[h.source] ?? h.source}
                            {h.variant ? ` · ${h.variant}` : ""}
                            {h.ms ? ` · ${secs(h.ms)}` : ""}
                          </span>
                        </span>
                        <span className="tr-models lf-small">{h.models.slice(0, 3).join(", ")}{h.models.length > 3 ? ` +${h.models.length - 3}` : ""}</span>
                        <span className="lf-num">{h.n}</span>
                        <span className="tr-rate">
                          <Meter rate={r} />
                          <span className="lf-num lf-small">{r === null ? "to read" : pct(r)}</span>
                        </span>
                        <span className="lf-num lf-dim">{h.neurons || ""}</span>
                      </button>
                      </Fragment>
                    )
                  })}
                </div>
              ) : (
                <p className="lf-dim">No run matches these filters.</p>
              )}
              {shown.length > limit ? (
                <button data-no95 type="button" className="lf-key is-small" onClick={() => setLimit((l) => l + 200)}>
                  Show 200 more
                </button>
              ) : null}
            </Sheet>
            {byModel.length ? (
              <Sheet k="By model" aside="over the runs shown">
                <div className="tr-table is-models" role="table">
                  <div className="tr-tr is-head" role="row">
                    <span>Model</span>
                    <span className="lf-num">Runs</span>
                    <span className="lf-num">Cases</span>
                    <span>Pass</span>
                  </div>
                  {byModel.map(([m, s]) => {
                    const r = s.pass + s.fail ? s.pass / (s.pass + s.fail) : null
                    return (
                      <button data-no95 type="button" key={m} className="tr-tr" role="row" onClick={() => setModel(model === m ? "" : m)}>
                        <span className="tr-models">{m}</span>
                        <span className="lf-num">{s.runs}</span>
                        <span className="lf-num">{s.n}</span>
                        <span className="tr-rate">
                          <Meter rate={r} />
                          <span className="lf-num lf-small">{r === null ? "to read" : `${pct(r)} of ${s.pass + s.fail}`}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </Sheet>
            ) : null}
          </>
        )}
      </LabCols>
    </LabFrame>
  )
}

function HitsView({ hits, onOpen, onClose }: { hits: { q: string; hits: Hit[]; capped: boolean }; onOpen: (run: string, kase: string) => void; onClose: () => void }) {
  return (
    <>
      <Plate lamp="split" word={`${hits.hits.length}${hits.capped ? "+" : ""} cases`} sub={`hold “${hits.q}” in their wording, answer or note`} right={<button data-no95 type="button" className="lf-key is-small" onClick={onClose}>Close <kbd>esc</kbd></button>} />
      <Sheet k="Every stored case that matches" aside="newest run first">
        <ol className="tr-cases">
          {hits.hits.map((h) => (
            <li key={`${h.runId}:${h.case.id}`}>
              <button data-no95 type="button" onClick={() => onOpen(h.runId, h.case.id)}>
                <StatusLamp s={h.case.status} />
                <span className="tr-case-text">
                  <span className="tr-input">{h.case.input}</span>
                  <span className="lf-dim lf-small">
                    {when(h.at)} · {SOURCE_LABEL[h.source] ?? h.source} · {h.title}
                  </span>
                </span>
                <span className="tr-eg lf-small">
                  {h.case.expected ? <span className="lf-dim">{h.case.expected} → </span> : null}
                  {h.case.got ?? ""}
                </span>
                <span className="lf-num lf-dim lf-small">{h.case.neurons || ""}</span>
              </button>
            </li>
          ))}
        </ol>
      </Sheet>
    </>
  )
}

function RunView(p: {
  head?: TestRunHead
  run: TestRun | null
  siblings: TestRunHead[]
  other: string
  setOther: (id: string) => void
  otherRun: TestRun | null
  diff: CaseDiff[] | null
  flipOf: Map<string, Flip>
  caseRows: TestCase[]
  view: CaseView
  setView: (v: CaseView) => void
  caseQ: string
  setCaseQ: (s: string) => void
  openCase: TestCase | null
  setCaseId: (id: string | null) => void
  openRun: (id: string | null, kase?: string | null) => void
}) {
  const { run, head } = p
  if (!run || !head) return <div className="lf-empty"><b>Opening the run…</b>{head ? head.title : "It may have been removed from the archive."}</div>
  const rate = passRate(head)
  const counts: Record<CaseView, number> = {
    all: run.cases.length,
    fail: run.cases.filter((c) => c.status === "fail" || c.status === "error").length,
    pass: run.cases.filter((c) => c.status === "pass").length,
    other: run.cases.filter((c) => c.status !== "pass" && c.status !== "fail" && c.status !== "error").length,
  }
  const flips = (p.diff ?? []).reduce<Record<string, number>>((m, d) => ((m[d.flip] = (m[d.flip] ?? 0) + 1), m), {})
  const changed = (p.diff ?? []).filter((d) => d.flip === "gained" || d.flip === "lost" || d.flip === "changed")
  const at = p.siblings.findIndex((h) => h.id === run.id)
  const older = at > 0 ? p.siblings[at - 1] : undefined
  const newer = at >= 0 ? p.siblings[at + 1] : undefined
  return (
    <>
      <nav className="tr-crumbs lf-small" aria-label="Where you are">
        <button data-no95 type="button" onClick={() => p.openRun(null)}>Tests</button>
        <span aria-hidden>›</span>
        <button data-no95 type="button" onClick={() => p.openRun(run.id)}>{run.title}</button>
        <span aria-hidden>›</span>
        <span className={p.openCase ? undefined : "is-here"}>{when(run.at)}</span>
        {p.openCase ? (
          <>
            <span aria-hidden>›</span>
            <span className="is-here tr-crumb-case">{p.openCase.input}</span>
          </>
        ) : null}
        <span className="tr-crumb-step">
          <button data-no95 type="button" className="lf-key is-small" disabled={!older} onClick={() => older && p.openRun(older.id)}>← Older run</button>
          <button data-no95 type="button" className="lf-key is-small" disabled={!newer} onClick={() => newer && p.openRun(newer.id)}>Newer run →</button>
        </span>
      </nav>
      <Plate
        lamp={head.fail ? (head.pass ? "split" : "dim") : head.pass ? "on" : "off"}
        word={rate === null ? `${head.n} to read` : pct(rate)}
        sub={`${run.title}${run.variant ? ` · ${run.variant}` : ""} · ${when(run.at)}`}
        right={
          <>
            <b className={head.fail ? "is-split" : undefined}>
              {head.pass}/{head.pass + head.fail}
            </b>
            <span>
              {head.n} cases · {head.neurons} neurons{run.ms ? ` · ${secs(run.ms)}` : ""}
            </span>
          </>
        }
      />
      <div className="lf-row lf-small">
        <span className="lf-chip is-corn">{SOURCE_LABEL[run.source] ?? run.source}</span>
        {run.agent ? <span className="lf-chip">agent {run.agent}</span> : null}
        {run.models.map((m) => (
          <span key={m} className="lf-chip is-sea">
            {m}
          </span>
        ))}
        {run.tags.map((t) => (
          <span key={t} className="lf-chip">
            {t}
          </span>
        ))}
        {Object.entries(run.summary ?? {}).map(([k, v]) => (
          <span key={k} className="lf-chip">
            {k} {String(v)}
          </span>
        ))}
        {run.link ? (
          <a className="lf-key is-small" href={run.link}>
            Open its lab
          </a>
        ) : null}
      </div>
      {p.siblings.length > 1 ? (
        <Sheet k="This set over time" aside={`${p.siblings.length} runs · click a dot to open it`}>
          <RateLine points={p.siblings.map((h) => ({ id: h.id, at: h.at, n: h.n, rate: passRate(h) }))} picked={run.id} onPick={(id) => p.openRun(id)} w={860} h={90} />
          <label className="tr-field is-inline">
            <span>Compare with</span>
            <select value={p.other} onChange={(e) => p.setOther(e.target.value)}>
              <option value="">no other run</option>
              {p.siblings
                .filter((h) => h.id !== run.id)
                .slice()
                .reverse()
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {when(h.at)} · {pct(passRate(h))} · {h.variant ?? ""}
                  </option>
                ))}
            </select>
          </label>
          {p.diff ? (
            <>
              <p className="lf-row lf-small">
                {(["lost", "gained", "changed", "new", "gone", "same-fail", "same-pass"] as Flip[])
                  .filter((f) => flips[f])
                  .map((f) => (
                    <span key={f} className={`tr-flip is-${f}`}>
                      {FLIP_WORD[f]} <b className="lf-num">{flips[f]}</b>
                    </span>
                  ))}
              </p>
              {changed.length ? (
                <ol className="tr-cases is-diff">
                  {changed.map((d) => (
                    <li key={d.id}>
                      <button data-no95 type="button" onClick={() => p.setCaseId(d.after?.id ?? d.id)} disabled={!d.after}>
                        <span className={`tr-flip is-${d.flip}`}>{FLIP_WORD[d.flip]}</span>
                        <span className="tr-case-text">
                          <span className="tr-input">{d.input}</span>
                        </span>
                        <span className="tr-eg lf-small">
                          <span className="lf-dim">{d.before?.got ?? "–"}</span> → {d.after?.got ?? "–"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="lf-dim lf-small">No case flipped between these two runs.</p>
              )}
            </>
          ) : p.other ? (
            <p className="lf-dim lf-small">Reading the other run…</p>
          ) : null}
        </Sheet>
      ) : null}
      <Sheet k="Cases" aside={`${p.caseRows.length} of ${run.cases.length}`}>
        <div className="lf-row">
          <div className="lf-tabs tr-seg" role="group" aria-label="Cases">
            {(["all", "fail", "pass", "other"] as CaseView[]).map((v) => (
              <button data-no95 key={v} type="button" className={p.view === v ? "is-on" : ""} aria-pressed={p.view === v} onClick={() => p.setView(v)}>
                {{ all: "All", fail: "Failed", pass: "Passed", other: "To read" }[v]} <span className="lf-num lf-dim">{counts[v]}</span>
              </button>
            ))}
          </div>
          <input type="search" className="tr-case-q" placeholder="Words in the wording or answer" value={p.caseQ} onChange={(e) => p.setCaseQ(e.target.value)} />
        </div>
        <ol className="tr-cases">
          {p.caseRows.slice(0, 600).map((c) => {
            const flip = p.flipOf.get(c.id)
            return (
              <li key={c.id} className={p.openCase?.id === c.id ? "is-open" : undefined}>
                <button
                  data-no95
                  type="button"
                  onClick={() => p.setCaseId(p.openCase?.id === c.id ? null : c.id)}
                  aria-expanded={p.openCase?.id === c.id}
                >
                  <StatusLamp s={c.status} />
                  <span className="tr-case-text">
                    <span className="tr-input">{c.input}</span>
                    {c.note ? <span className="lf-dim lf-small">{c.note}</span> : null}
                  </span>
                  <span className="tr-eg lf-small">
                    {c.expected ? <span className="lf-dim">{c.expected} → </span> : null}
                    {c.got ?? WORD[c.status]}
                  </span>
                  <span className="tr-case-meta lf-small lf-num">
                    {flip && flip !== "same-pass" && flip !== "same-fail" ? <span className={`tr-flip is-${flip}`}>{FLIP_WORD[flip]}</span> : null}
                    {secs(c.ms)}
                    {c.neurons.length ? <span className="lf-dim"> · {c.neurons.length} n</span> : null}
                  </span>
                </button>
                {p.openCase?.id === c.id ? (
                  <div className="tr-inline" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
                    <CaseSheet c={c} runId={run.id} onClose={() => p.setCaseId(null)} onOpen={(r, id) => (r === run.id ? p.setCaseId(id) : p.openRun(r, id))} />
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
        {p.caseRows.length > 600 ? <p className="lf-dim lf-small">Showing 600. Narrow with the words box.</p> : null}
      </Sheet>
    </>
  )
}
