/**
 * components/Lab/SwarmVote/SwarmVoteLab.tsx — Try the swarm vote at any closed-list decision in the house
 *
 * Left: the setup, numbered in the order it is read. 01 the vote point (Lists BIMBY tool, BIM chat lane, or one
 * written by hand), 02 the closed list (any action can be switched off), 03 the voters (local Ollama models, a
 * count and a weight each), 04 how a run behaves, 05 the verdict rule. Right: three tabs. **One line** votes on a
 * line and lights each voter as its ballot lands; the meters, standings and ballot grid re-tally at once when the
 * rule moves. **Bench** asks every voter once per labelled line and replays the ballots at 1, 3, 5… voters.
 * **History** keeps this visit's runs to compare. Nothing is written anywhere: the swarm only ranks.
 *
 * Esc leaves for the Agent lab (a focused field is let go first). ⌘↵ votes. Engine: `lib/swarm-vote/`.
 */
"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { listOllamaModels, ollamaCall } from "@/lib/bim-flow/ollama"
import { sweep, type Case, type Pick, type Recorded } from "@/lib/swarm-vote/bench"
import { parseCustom, pointSystem, VOTE_POINTS, type VoteAction } from "@/lib/swarm-vote/points"
import { rewordSplit, type RewordKey } from "@/lib/swarm-vote/reword"
import { runSwarm, type SwarmVoter } from "@/lib/swarm-vote/run"
import { nominate, tally } from "@/lib/swarm-vote/tally"
import type { Ballot } from "@/lib/swarm-vote/types"
import { recordTestRun } from "@/lib/test-runs/record"
import { fromSwarmBench, fromSwarmLine } from "@/lib/test-runs/sources"
import { BallotGrid, Chip, inkOf, Keys, Lamp, MathFold, Meter, pct, Standings, SweepTable, VerdictPlate } from "./SwarmVoteParts"
import "./swarm-vote-lab.css"

const BACK = "/lab/agents"
const SAVE_KEY = "swarm-vote-lab-v2"
const FAMILY = (model: string) => model.split(/[:/-]/)[0] ?? model
const isEmbed = (model: string) => /embed/i.test(model)
const CUSTOM = "custom"

interface Run {
  id: string
  at: number
  pointId: string
  line: string
  expected: string | null
  actions: string[]
  voterIds: string[]
  ballots: Ballot[]
  missed: string[]
  stoppedEarly: boolean
  ms: number
  keys: RewordKey[]
  /** True while the reword model is still writing the keys. */
  rewording?: boolean
}

interface Saved {
  pointId: string
  off: Record<string, string[]>
  picked: Record<string, number>
  weights: Record<string, number>
  vary: boolean
  stopEarly: boolean
  reword: boolean
  /** The model that writes the keys on a split; empty picks the last chosen voter by name. */
  rewordWith: string
  timeoutS: number
  clearAgreement: number
  clearMargin: number
  /** Multi-pick points: an action is picked when this share of voters nominated it. */
  nominateShare: number
  customActions: string
  customCases: string
}

const DEFAULTS: Saved = {
  pointId: VOTE_POINTS[0]!.id,
  off: {},
  picked: {},
  weights: {},
  vary: true,
  stopEarly: false,
  reword: true,
  rewordWith: "",
  timeoutS: 12,
  clearAgreement: 0.7,
  clearMargin: 0.3,
  nominateShare: 0.6,
  customActions: "yes: the line agrees\nno: the line disagrees\nunsure: the line does not say",
  customCases: "sure, let's do it => yes\nnope => no",
}

type Tab = "line" | "bench" | "history"

export function SwarmVoteLab() {
  const router = useRouter()
  const [s, setS] = useState<Saved>(DEFAULTS)
  const [loaded, setLoaded] = useState(false)
  const set = <K extends keyof Saved>(k: K, v: Saved[K]) => setS((p) => ({ ...p, [k]: v }))

  const [models, setModels] = useState<string[] | null>(null)
  const [tab, setTab] = useState<Tab>("line")
  const [line, setLine] = useState("")
  const [expected, setExpected] = useState<string | null>(null)
  const [live, setLive] = useState<{ voterIds: string[]; ballots: Ballot[] } | null>(null)
  const [history, setHistory] = useState<Run[]>([])
  const [shownId, setShownId] = useState<string | null>(null)
  const [bench, setBench] = useState<{ recorded: Recorded[]; of: number; voters: number; pointId: string; running: boolean } | null>(null)
  const [caseOff, setCaseOff] = useState<Set<number>>(new Set())
  const stopBench = useRef(false)
  const lineRef = useRef<HTMLTextAreaElement>(null)

  // Settings stay between visits; runs do not.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY)
      if (raw) setS({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<Saved>) })
    } catch {}
    setLoaded(true)
    void listOllamaModels().then((m) => setModels(m ?? []))
  }, [])
  useEffect(() => {
    if (loaded) localStorage.setItem(SAVE_KEY, JSON.stringify(s))
  }, [s, loaded])

  // The point: a built one, or the hand-written one.
  const custom = useMemo(() => parseCustom(s.customActions, s.customCases), [s.customActions, s.customCases])
  const point = VOTE_POINTS.find((p) => p.id === s.pointId)
  const pointName = point?.name ?? "Written by hand"
  const allActions: VoteAction[] = point ? point.actions : custom.actions
  const cases: Case[] = point ? point.cases : custom.cases
  const off = new Set(s.off[s.pointId] ?? [])
  const actions = allActions.filter((a) => !off.has(a.name))
  const actionNames = allActions.map((a) => a.name)
  const system = pointSystem(point?.intro ?? "You choose which of these the person's line means. Rank the choices below, most fitting first, and leave out choices that do not fit.", actions, point?.outro)

  // A new point starts on its first labelled line.
  useEffect(() => {
    if (!loaded) return
    const first = cases[0]
    setLine(first?.line ?? "")
    setExpected(first?.expected ?? null)
    setCaseOff(new Set())
    setShownId(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pointId, loaded])

  const usable = (models ?? []).filter((m) => !isEmbed(m))
  const count = (m: string) => s.picked[m] ?? 0
  const total = usable.reduce((n, m) => n + count(m), 0)
  const families = new Set(usable.filter((m) => count(m) > 0).map(FAMILY)).size

  const buildVoters = (): SwarmVoter[] =>
    usable.flatMap((model) =>
      Array.from({ length: count(model) }, (_, i) => ({
        voter: { id: `${model}#${i + 1}`, family: FAMILY(model), weight: s.weights[model] ?? 1 },
        call: ollamaCall(model, undefined, { fresh: true }),
        model,
        // Copies of one model get a second phrasing, so they are not the same call twice.
        system: !s.vary || i === 0 ? system : `${system}\nPhrasing ${i + 1}: think about what the person wants changed before you rank.`,
      })),
    )

  const rule = { clearAgreement: s.clearAgreement, clearMargin: s.clearMargin }
  const rewordModel = () => (s.rewordWith && usable.includes(s.rewordWith) ? s.rewordWith : usable.filter((m) => count(m) > 0).sort().at(-1))
  const busy = !!live || !!bench?.running
  const ready = total > 0 && actions.length > 0

  async function vote() {
    const text = line.trim()
    if (!ready || !text || busy) return
    const voters = buildVoters()
    const voterIds = voters.map((v) => v.voter.id)
    const t0 = Date.now()
    setTab("line")
    setShownId(null)
    setLive({ voterIds, ballots: [] })
    const r = await runSwarm(voters, {
      actions: actions.map((a) => a.name),
      maxPicks: point?.maxPicks,
      system,
      line: text,
      stopEarly: s.stopEarly,
      timeoutMs: s.timeoutS * 1000,
      onBallot: (b) => setLive((p) => (p ? { ...p, ballots: [...p.ballots, b] } : p)),
    })
    const t = tally(r.ballots, rule)
    const rewording = s.reword && t.verdict === "split"
    const run: Run = {
      id: `${t0}`,
      at: t0,
      pointId: s.pointId,
      line: text,
      expected,
      actions: actionNames,
      voterIds,
      ballots: r.ballots,
      missed: r.missed,
      stoppedEarly: r.stoppedEarly,
      ms: Date.now() - t0,
      keys: [],
      rewording,
    }
    setHistory((h) => [run, ...h].slice(0, 40))
    setShownId(run.id)
    setLive(null)
    // Every vote is kept in the test store (`/lab/tests`); kept again under the same id once the keys land.
    const keep = (keys: RewordKey[]) => recordTestRun(fromSwarmLine({ ...run, pointId: s.pointId || CUSTOM, pointLabel: pointName, tally: t, keys: keys.map((k) => ({ label: k.sentence, action: k.action })), rule }))
    keep([])
    // The result shows now; the keys join it when the reword model answers.
    if (!rewording) return
    const m = rewordModel()
    const keys = await rewordSplit(m ? ollamaCall(m, undefined, { fresh: true }) : null, text, t, m)
    keep(keys)
    setHistory((h) => h.map((x) => (x.id === run.id ? { ...x, keys, rewording: false } : x)))
  }

  async function runBench() {
    const picked = cases.filter((_, i) => !caseOff.has(i))
    if (!ready || !picked.length || busy) return
    const voters = buildVoters()
    stopBench.current = false
    const recorded: Recorded[] = []
    const began = Date.now()
    setBench({ recorded: [], of: picked.length, voters: voters.length, pointId: s.pointId, running: true })
    for (const c of picked) {
      if (stopBench.current) break
      const r = await runSwarm(voters, { actions: actions.map((a) => a.name), maxPicks: point?.maxPicks, system, line: c.line, timeoutMs: Math.max(20, s.timeoutS) * 1000 })
      recorded.push({ case: c, ballots: r.ballots })
      setBench((b) => (b ? { ...b, recorded: [...recorded] } : b))
    }
    setBench((b) => (b ? { ...b, running: false } : b))
    // The recorded ballots and the sweep go to the test store (`/lab/tests`), even for a bench stopped early.
    if (recorded.length) {
      const ns = [...[1, 3, 5, 10, 20].filter((n) => n < voters.length), voters.length]
      recordTestRun(
        fromSwarmBench({ id: `${began}`, at: began, pointId: s.pointId || CUSTOM, pointLabel: pointName, voters: voters.length, recorded, tallyOf: (b) => tally(b, rule), sweep: sweep(recorded, ns, ["copies", "mixed"], rule), ms: Date.now() - began }),
      )
    }
  }

  // Esc lets go of a field first, then leaves. ⌘↵ votes from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        void vote()
        return
      }
      if (e.key !== "Escape") return
      if (document.querySelector("[role=dialog], dialog[open], [aria-modal=true]")) return
      const el = document.activeElement as HTMLElement | null
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
        el.blur()
        return
      }
            router.push(BACK)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  })

  const shown = live ? null : history.find((r) => r.id === shownId) ?? null
  const view = live ?? shown
  const t = view ? tally(view.ballots, rule) : null
  const viewActions = shown?.actions ?? actionNames

  const sweepRows = useMemo(() => {
    if (!bench?.recorded.length) return null
    const ns = [1, 3, 5, 10, 20].filter((n) => n < bench.voters)
    ns.push(bench.voters)
    const picks: Pick[] = ["copies", "mixed"]
    return sweep(bench.recorded, ns, picks, rule)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bench?.recorded, bench?.voters, s.clearAgreement, s.clearMargin])

  const pickCase = (c: Case) => {
    setLine(c.line)
    setExpected(c.expected)
    setTab("line")
    lineRef.current?.focus()
  }

  return (
    <div className="sv-page">
      <div className="sv-board">
        <header className="sv-top">
          <a className="sv-back" href={BACK} onClick={(e) => { e.preventDefault(); router.push(BACK) }}>
            <span aria-hidden>←</span> Agent lab <kbd>esc</kbd>
          </a>
          <a className="sv-back" href="/lab/tests">All tests</a>
          <div className="sv-title">
            <h1>Swarm vote</h1>
            <p>Several small models rank a closed list for one line. Code merges the rankings. Nothing is written.</p>
          </div>
          <nav className="sv-tabs" role="tablist">
            {(["line", "bench", "history"] as Tab[]).map((k) => (
              <button data-no95 key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : undefined} onClick={() => setTab(k)}>
                {k === "line" ? "One line" : k === "bench" ? "Bench" : `History${history.length ? ` ${history.length}` : ""}`}
              </button>
            ))}
          </nav>
        </header>

        <div className="sv-cols">
          <aside className="sv-side">
            <section>
              <h2><span>01</span>Vote point</h2>
              <div className="sv-points">
                {[...VOTE_POINTS.map((p) => ({ id: p.id, name: p.name, n: p.actions.length })), { id: CUSTOM, name: "Written by hand", n: custom.actions.length }].map((p) => (
                  <button data-no95 key={p.id} type="button" className={`sv-point${s.pointId === p.id ? " is-on" : ""}`} onClick={() => set("pointId", p.id)}>
                    <Lamp state={s.pointId === p.id ? "in" : "off"} />
                    <span>{p.name}</span>
                    <small>{p.n} choices</small>
                  </button>
                ))}
              </div>
              {point && <p className="sv-where">{point.where.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</p>}
              {!point && (
                <div className="sv-custom">
                  <label>
                    <span className="sv-k">Choices · name: what it means</span>
                    <textarea rows={4} value={s.customActions} onChange={(e) => set("customActions", e.target.value)} spellCheck={false} />
                  </label>
                  <label>
                    <span className="sv-k">Labelled lines · line =&gt; choice</span>
                    <textarea rows={3} value={s.customCases} onChange={(e) => set("customCases", e.target.value)} spellCheck={false} />
                  </label>
                </div>
              )}
            </section>

            <section>
              <h2>
                <span>02</span>Closed list <em>{actions.length} of {allActions.length}</em>
                <span className="sv-mini">
                  <button data-no95 type="button" onClick={() => set("off", { ...s.off, [s.pointId]: [] })}>all</button>
                  <button data-no95 type="button" onClick={() => set("off", { ...s.off, [s.pointId]: actionNames })}>none</button>
                </span>
              </h2>
              <div className="sv-actions">
                {allActions.map((a) => {
                  const isOff = off.has(a.name)
                  return (
                    <button
                      key={a.name}
                      type="button"
                      title={a.does}
                      className={`sv-toggle${isOff ? " is-off" : ""}`}
                      style={{ "--act": inkOf(a.name, actionNames) } as React.CSSProperties}
                      onClick={() => {
                        const next = new Set(off)
                        if (isOff) next.delete(a.name)
                        else next.add(a.name)
                        set("off", { ...s.off, [s.pointId]: [...next] })
                      }}
                    >
                      {a.name}
                    </button>
                  )
                })}
              </div>
              <details className="sv-prompt">
                <summary>The voters’ prompt</summary>
                <pre>{system}</pre>
              </details>
            </section>

            <section>
              <h2>
                <span>03</span>Voters <em>{total} · {families} {families === 1 ? "family" : "families"}</em>
                <span className="sv-mini">
                  <button data-no95 type="button" onClick={() => set("picked", Object.fromEntries(usable.map((m) => [m, 1])))}>1 each</button>
                  <button data-no95 type="button" onClick={() => set("picked", Object.fromEntries(usable.map((m) => [m, 3])))}>3 each</button>
                  <button data-no95 type="button" onClick={() => set("picked", {})}>clear</button>
                </span>
              </h2>
              {models === null && <p className="sv-dim">Looking for local models…</p>}
              {models?.length === 0 && <p className="sv-dim">No local models answered. Start Ollama to vote.</p>}
              <ul className="sv-voters">
                {usable.map((m) => (
                  <li key={m} className={count(m) ? "is-on" : undefined}>
                    <Lamp state={count(m) ? "in" : "off"} />
                    <span className="sv-model" title={m}>{m}</span>
                    <span className="sv-step">
                      <button data-no95 type="button" aria-label={`fewer ${m}`} onClick={() => set("picked", { ...s.picked, [m]: Math.max(0, count(m) - 1) })}>−</button>
                      <b>{count(m)}</b>
                      <button data-no95 type="button" aria-label={`more ${m}`} onClick={() => set("picked", { ...s.picked, [m]: Math.min(10, count(m) + 1) })}>+</button>
                    </span>
                    <label className="sv-weight" title="Weight: how much each of its ballots counts">
                      ×
                      <input
                        type="number"
                        min={0}
                        max={5}
                        step={0.5}
                        value={s.weights[m] ?? 1}
                        onChange={(e) => set("weights", { ...s.weights, [m]: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </label>
                  </li>
                ))}
              </ul>
              {(models ?? []).some(isEmbed) && <p className="sv-dim sv-small">Embedding models are left out: they cannot rank.</p>}
            </section>

            <section>
              <h2><span>04</span>Run</h2>
              <label className="sv-switch">
                <input type="checkbox" checked={s.vary} onChange={(e) => set("vary", e.target.checked)} />
                <span>Vary the phrasing for copies of one model</span>
              </label>
              <label className="sv-switch">
                <input type="checkbox" checked={s.stopEarly} onChange={(e) => set("stopEarly", e.target.checked)} />
                <span>Stop once the lead cannot be passed</span>
              </label>
              <label className="sv-switch">
                <input type="checkbox" checked={s.reword} onChange={(e) => set("reword", e.target.checked)} />
                <span>On a split, reword the survivors into keys</span>
              </label>
              {s.reword && (
                <label className="sv-pick">
                  <span className="sv-k">Reword with</span>
                  <select value={s.rewordWith} onChange={(e) => set("rewordWith", e.target.value)}>
                    <option value="">a chosen voter (last by name)</option>
                    {usable.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              )}
              <label className="sv-slider">
                <span className="sv-k">Timeout</span>
                <input type="range" min={2} max={60} value={s.timeoutS} onChange={(e) => set("timeoutS", Number(e.target.value))} />
                <b>{s.timeoutS}s</b>
              </label>
            </section>

            <section>
              <h2><span>05</span>Verdict rule <em>clear when both are reached</em></h2>
              <label className="sv-slider">
                <span className="sv-k">Agreement</span>
                <input type="range" min={0} max={1} step={0.05} value={s.clearAgreement} onChange={(e) => set("clearAgreement", Number(e.target.value))} />
                <b>{pct(s.clearAgreement)}</b>
              </label>
              <label className="sv-slider">
                <span className="sv-k">Margin</span>
                <input type="range" min={0} max={1} step={0.05} value={s.clearMargin} onChange={(e) => set("clearMargin", Number(e.target.value))} />
                <b>{pct(s.clearMargin)}</b>
              </label>
              {point?.multi && (
                <label className="sv-slider">
                  <span className="sv-k">Nominate at</span>
                  <input type="range" min={0.05} max={1} step={0.05} value={s.nominateShare} onChange={(e) => set("nominateShare", Number(e.target.value))} />
                  <b>{pct(s.nominateShare)}</b>
                </label>
              )}
              <p className="sv-dim sv-small">Moving the rule re-tallies what is on screen and the bench at once. No model is asked again.</p>
            </section>
          </aside>

          <main className="sv-main">
            {tab === "line" && (
              <>
                <section className="sv-input">
                  <div className="sv-input-head">
                    <span className="sv-k">{pointName} · line</span>
                    {cases.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          const c = cases[Number(e.target.value)]
                          if (c) pickCase(c)
                        }}
                        aria-label="Try a labelled line"
                      >
                        <option value="">Try a labelled line…</option>
                        {cases.map((c, i) => (
                          <option key={i} value={i}>{c.line.length > 70 ? `${c.line.slice(0, 70)}…` : c.line}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  <textarea ref={lineRef} value={line} onChange={(e) => setLine(e.target.value)} rows={3} placeholder="Type a line as the person would." aria-label="Line to vote on" />
                  <div className="sv-input-foot">
                    <label className="sv-expect">
                      <span className="sv-k">Expected</span>
                      <select value={expected ?? ""} onChange={(e) => setExpected(e.target.value || null)}>
                        <option value="">not labelled</option>
                        {allActions.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
                      </select>
                    </label>
                    <span className="sv-dim sv-small">
                      {!total ? "Pick voters in 03." : !actions.length ? "Switch on a choice in 02." : `${total} voters × ${actions.length} choices`}
                    </span>
                    <button data-no95 type="button" className="sv-go" disabled={!ready || !line.trim() || busy} onClick={() => void vote()}>
                      {live ? "Voting…" : "Vote"} <kbd>⌘↵</kbd>
                    </button>
                  </div>
                </section>

                {!view && (
                  <section className="sv-empty">
                    <p>Pick voters, then vote. Each voter lights up as its ballot lands.</p>
                    <ol>
                      <li>Choose a vote point and switch choices on or off.</li>
                      <li>Add copies of one model, or one of each family, and compare.</li>
                      <li>Label the line to see a match or a miss; move the verdict rule to see where clear begins.</li>
                    </ol>
                  </section>
                )}

                {view && t && (
                  <section className="sv-result">
                    <VerdictPlate t={t} expected={shown?.expected ?? (live ? null : expected)} all={viewActions} running={!!live} out={live ? live.voterIds.length - live.ballots.length : 0} />
                    <div className="sv-meters">
                      <Meter label="Agreement" value={t.agreement} rule={s.clearAgreement} />
                      <Meter label="Margin" value={t.margin} rule={s.clearMargin} />
                      <div className="sv-facts">
                        <span><b>{t.voters}</b> ballots</span>
                        <span><b>{t.families}</b> families</span>
                        {shown && <span><b>{(shown.ms / 1000).toFixed(1)}s</b> total</span>}
                        {shown?.stoppedEarly && <span>stopped early</span>}
                      </div>
                    </div>
                    {point?.multi && (() => {
                      const n = nominate(view.ballots, s.nominateShare)
                      return (
                        <div className="sv-nominated">
                          <h3 className="sv-k">Nominated by {pct(s.nominateShare)} or more of {view.ballots.length} voters</h3>
                          <p>
                            {n.picked.map((a) => <span key={a} className="sv-chip"><b>{a}</b> {pct(n.shares[a] ?? 0)}</span>)}
                            {n.fanOut && <em className="sv-dim sv-small"> fan out: {n.picked.length} parts, one per pick</em>}
                          </p>
                        </div>
                      )
                    })()}
                    {shown?.rewording && <p className="sv-dim sv-small">Split. Rewording the survivors into keys…</p>}
                    {shown && <Keys keys={shown.keys} onPick={(sentence) => { setLine(sentence); lineRef.current?.focus() }} />}
                    <div className="sv-split">
                      <div>
                        <h3 className="sv-k">Standings</h3>
                        <Standings t={t} all={viewActions} expected={shown?.expected ?? null} />
                      </div>
                      <div>
                        <h3 className="sv-k">Ballots</h3>
                        <BallotGrid voterIds={view.voterIds} ballots={view.ballots} missed={shown?.missed ?? []} running={!!live} winner={t.standings[0]?.action ?? null} all={viewActions} />
                      </div>
                    </div>
                    <MathFold t={t} />
                  </section>
                )}
              </>
            )}

            {tab === "bench" && (
              <section className="sv-bench">
                <div className="sv-bench-head">
                  <div>
                    <h3 className="sv-k">{pointName} · {cases.length - caseOff.size} of {cases.length} labelled lines</h3>
                    <p className="sv-dim sv-small">Each voter is asked once per line. The ballots are kept and replayed at 1, 3, 5… voters, taken in answer order (copies) or one family at a time (mixed).</p>
                  </div>
                  {bench?.running ? (
                    <button data-no95 type="button" className="sv-go" onClick={() => { stopBench.current = true }}>Stop</button>
                  ) : (
                    <button data-no95 type="button" className="sv-go" disabled={!ready || busy || caseOff.size === cases.length} onClick={() => void runBench()}>
                      Run bench · {total} voters
                    </button>
                  )}
                </div>
                {bench && (
                  <div className="sv-progress">
                    <span style={{ width: pct(bench.recorded.length / bench.of) }} />
                    <b>{bench.recorded.length} / {bench.of}</b>
                  </div>
                )}
                {sweepRows && <SweepTable rows={sweepRows} />}
                <ul className="sv-cases">
                  {cases.map((c, i) => {
                    const rec = bench?.pointId === s.pointId ? bench.recorded.find((r) => r.case === c) : undefined
                    const ct = rec ? tally(rec.ballots, rule) : null
                    const win = ct?.standings[0]?.action
                    return (
                      <li key={i} className={caseOff.has(i) ? "is-off" : undefined}>
                        <input
                          type="checkbox"
                          checked={!caseOff.has(i)}
                          aria-label="Use this line"
                          onChange={() => {
                            const next = new Set(caseOff)
                            if (next.has(i)) next.delete(i)
                            else next.add(i)
                            setCaseOff(next)
                          }}
                        />
                        <button data-no95 type="button" className="sv-case-line" title="Open in One line" onClick={() => pickCase(c)}>{c.line}</button>
                        <Chip action={c.expected} all={actionNames} />
                        {ct && (
                          <span className={`sv-case-out ${win === c.expected ? "is-hit" : "is-miss"}`}>
                            <Lamp state={ct.verdict} />
                            {win ? <Chip action={win} all={actionNames} strong /> : <span className="sv-dim">none</span>}
                            <b>{win === c.expected ? "match" : "miss"}</b>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {!cases.length && <p className="sv-dim">This point has no labelled lines yet.</p>}
              </section>
            )}

            {tab === "history" && (
              <section className="sv-history">
                {!history.length && <p className="sv-dim">Runs from this visit land here, newest first.</p>}
                <ul>
                  {history.map((r) => {
                    const rt = tally(r.ballots, rule)
                    const win = rt.standings[0]?.action
                    return (
                      <li key={r.id}>
                        <button data-no95 type="button" onClick={() => { setShownId(r.id); setTab("line") }}>
                          <Lamp state={rt.verdict} />
                          <span className="sv-h-time">{new Date(r.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
                          <span className="sv-h-line">{r.line}</span>
                          <span className="sv-dim sv-small">{VOTE_POINTS.find((p) => p.id === r.pointId)?.name ?? "By hand"} · {r.voterIds.length} voters · {(r.ms / 1000).toFixed(1)}s</span>
                          <span className="sv-h-win">
                            {win ? <Chip action={win} all={r.actions} strong /> : <span className="sv-dim">none</span>}
                            {r.expected && <b className={win === r.expected ? "is-hit" : "is-miss"}>{win === r.expected ? "match" : "miss"}</b>}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
