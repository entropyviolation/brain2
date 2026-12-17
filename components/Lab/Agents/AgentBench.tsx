/**
 * components/Lab/Agents/AgentBench.tsx — Score ways of answering the same lines, and compare runs
 *
 * The experiment room for BIMBIES with a closed tool list. Pick variants (a free code baseline, one small model,
 * one voter that climbs once, a swarm), run them on the same labelled lines, read a scorecard, and compare any two runs to see which lines
 * flipped. Cases and the last runs are kept in this browser only. The engine is `lib/agents/bench.ts`;
 * Drawn on the shared `LabFrame`: 01 models, 02 variants, 03 lines in the rail; best run, scorecards and compare
 * on the right. Esc or the back key returns to the app (the Agents desk tab). Plan: `docs/AGENT_LAB_PLAN.md` §6 and `docs/BIMBY_IDEAS.md`. Nothing here writes to the vault.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { RESIDENT_MODEL } from "@/lib/bim-flow/crew"
import { listOllamaModels, ollamaCall } from "@/lib/bim-flow/ollama"
import { compareCards, confusions, runSuite, trimHistory, type BenchCase, type Scorecard, type Variant } from "@/lib/agents/bench"
import { LISTS_CASES } from "@/lib/agents/bench-cases"
import { callsOf, cleanSettings, countByUseCase, DEFAULT_SETTINGS, MAX_VOTERS, phrasing, promptOf, PROMPTS, roomFor, selectCases, setCopies, tempFor, USE_CASES, whichUseCase, type BenchSettings } from "@/lib/agents/bench-config"
import { keywordBaseline, oneThenClimb, singleModelVariant, swarmVariant, type ClosedList } from "@/lib/agents/bench-variants"
import { TOOLS } from "@/lib/lists-helper/tools"
import { pointSystem, VOTE_POINTS } from "@/lib/swarm-vote/points"
import type { SwarmVoter } from "@/lib/swarm-vote/run"
import { recordTestRun } from "@/lib/test-runs/record"
import { fromAgentScorecard } from "@/lib/test-runs/sources"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"
import "./agent-bench.css"

const BASE = { actions: TOOLS.map((t) => t.name), does: TOOLS.map((t) => t.does) }
const LISTS_POINT = "lists-tool"
/** Prompt styles that make sense for every question; the rest are worded for the Lists BIMBY's tools. */
const GENERIC_PROMPTS = ["plain", "terse"]
const TIER_ABOUT = "Lines of this difficulty."
/** Labs the bench can send you back to, by `?from=`. Only these paths, so a link cannot send you elsewhere. */
const BACKS: Record<string, string> = { "/lab/swarm": "Swarm lab", "/lab/swarm-vote": "Swarm vote" }
const CONFIG_KEY = "brain2:agent-bench:config:v1"
/** One thing the person can tick. A prompted one runs once for every picked prompt style. */
interface Option { key: string; label: string; about: string; prompted: boolean; make: (promptId: string, tag: string) => Variant }
const CASES_KEY = "brain2:agent-bench:cases:v1"
const CARDS_KEY = "brain2:agent-bench:cards:v1"
/** Cards already sent to the test store, so a reload does not send them twice. */
const SENT_KEY = "brain2:agent-bench:sent:v1"
const AGENT = "lists-helper"
const QUESTION = "Lists BIMBY: which tool"
/** The models behind a variant id: `one:<model>` is one; a swarm is every picked model; the keyword baseline has none. */
const modelsOfVariant = (rawId: string, picked: string[] = []): string[] => modelsOfId(rawId.replace(/^[a-z-]+~/, ""), picked)
const modelsOfId = (id: string, picked: string[]): string[] => {
  if (id.startsWith("one-then-climb")) {
    const resident = picked.includes(RESIDENT_MODEL) ? RESIDENT_MODEL : picked[0]
    const climb = picked.find((m) => m !== resident)
    return [resident, climb].filter((m): m is string => !!m)
  }
  return id.startsWith("one:") ? [id.slice(4).split("@")[0]!] : id.startsWith("swarm") ? picked : []
}
const family = (m: string) => m.split(/[:/-]/)[0] ?? m

function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage can be blocked; the room still works for this visit */
  }
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
const label = (c: Scorecard) => `${c.label} · ${pct(c.passRate)} of ${c.n} · ${when(c.at)}`

/** The run's status, fixed to the bottom of the screen so it stays in view while the page is scrolled: a bar for the whole run, which variant, time, Stop. After the run it says so and keeps the results until dismissed. */
function RunDock({ job, now, progress, onStop, onClose }: { job: { at: number; end?: number; idx: number; of: number; label: string; lines: number; state: "running" | "done" | "stopped" | "error"; results: string[]; error?: string }; now: number; progress: number; onStop: () => void; onClose: () => void }) {
  const total = Math.max(1, job.of * job.lines)
  const doneLines = job.state === "done" ? total : Math.min(total, job.idx * job.lines + progress)
  const share = doneLines / total
  const secs = Math.max(0, Math.round(((job.end ?? now) - job.at) / 1000))
  const word = { running: "Running", done: "Finished", stopped: "Stopped", error: "Failed" }[job.state]
  return (
    <div className={`ab-dock is-${job.state}`} role="status" aria-live="polite">
      <div className="ab-dock-top">
        <b>{word}</b>
        <span className="ab-dock-what">
          {job.state === "running" ? `${job.label} · run ${job.idx + 1} of ${job.of} · line ${Math.min(progress, job.lines)} of ${job.lines}` : `${job.results.length} of ${job.of} run${job.of === 1 ? "" : "s"} kept`}
        </span>
        <span className="lf-num">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>
        {job.state === "running" ? (
          <button data-no95 type="button" className="lf-key is-small" onClick={onStop}>Stop</button>
        ) : (
          <>
            <a className="lf-key is-small" href="/lab/tests">Open in Tests</a>
            <button data-no95 type="button" className="lf-key is-small" onClick={onClose}>Dismiss</button>
          </>
        )}
      </div>
      <div className="lf-progress">
        <span style={{ width: `${Math.round(share * 100)}%` }} />
        <b>{Math.round(share * 100)}%{job.state === "running" && progress === 0 && job.idx === 0 ? " · waiting for the first answer" : ""}</b>
      </div>
      {job.error ? <p className="ab-dock-err">{job.error}</p> : null}
      {job.state !== "running" && job.results.length ? <ul className="ab-dock-res">{job.results.map((r) => <li key={r}>{r}</li>)}</ul> : null}
    </div>
  )
}

export function AgentBench() {
  const [models, setModels] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [chosen, setChosen] = useState<Record<string, boolean>>({ "code-keywords": true })
  const [mine, setMine] = useState<BenchCase[]>([])
  const [off, setOff] = useState<Record<string, boolean>>({})
  const [offUse, setOffUse] = useState<Record<string, boolean>>({})
  const [prompts, setPrompts] = useState<Record<string, boolean>>({ plain: true })
  const [settings, setSettings] = useState<BenchSettings>(DEFAULT_SETTINGS)
  const [cards, setCards] = useState<Scorecard[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  /** The run in flight (or just finished): stays on screen in the dock until dismissed. */
  const [job, setJob] = useState<{ at: number; end?: number; idx: number; of: number; label: string; lines: number; state: "running" | "done" | "stopped" | "error"; results: string[]; error?: string } | null>(null)
  const [now, setNow] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [a, setA] = useState<string>("")
  const [b, setB] = useState<string>("")
  const [draft, setDraft] = useState<{ input: string; expect: string; tags: string }>({ input: "", expect: BASE.actions[0]!, tags: "" })
  const stop = useRef<AbortController | null>(null)
  const [from, setFrom] = useState<string | null>(null)
  const [pointId, setPointId] = useState(LISTS_POINT)
  const point = VOTE_POINTS.find((x) => x.id === pointId) ?? VOTE_POINTS[0]!
  const isLists = point.id === LISTS_POINT
  const base = useMemo(() => ({ actions: point.actions.map((a) => a.name), does: point.actions.map((a) => a.does) }), [point])
  /** The list with the system prompt of one prompt style. Other questions use their own intro (plain) or bare names (terse). */
  const listFor = (promptId: string): ClosedList => {
    if (isLists) return { ...BASE, system: promptOf(promptId).build({ ...BASE, system: "" }) }
    const system = promptId === "terse" ? `Rank these choices for the person's line, best first; leave out what does not fit: ${base.actions.join(", ")}.` : pointSystem(point.intro, point.actions, point.outro)
    return { ...base, system }
  }
  const LIST = listFor("plain")

  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("from")
    setFrom(f && BACKS[f] ? f : null)
    const pt = new URLSearchParams(window.location.search).get("point")
    if (pt && VOTE_POINTS.some((x) => x.id === pt)) setPointId(pt)
    setMine(load<BenchCase[]>(CASES_KEY, []))
    const cfg = load<{ offUse?: Record<string, boolean>; prompts?: Record<string, boolean>; settings?: Partial<BenchSettings> }>(CONFIG_KEY, {})
    if (cfg.offUse) setOffUse(cfg.offUse)
    if (cfg.prompts && Object.values(cfg.prompts).some(Boolean)) setPrompts(cfg.prompts)
    setSettings(cleanSettings(cfg.settings))
    const kept = load<Scorecard[]>(CARDS_KEY, [])
    setCards(kept)
    // Cards kept on this device before the store existed go to the store once (`lib/test-runs/`).
    const sent = new Set(load<string[]>(SENT_KEY, []))
    const fresh = kept.filter((c) => !sent.has(c.at + c.variantId))
    for (const c of fresh) recordTestRun(fromAgentScorecard(c, { agent: AGENT, question: QUESTION, models: modelsOfVariant(c.variantId) }))
    if (fresh.length) save(SENT_KEY, [...sent, ...fresh.map((c) => c.at + c.variantId)].slice(-200))
    void listOllamaModels().then((m) => setModels(m ?? []))
  }, [])

  const everyCase = useMemo<BenchCase[]>(
    () => (isLists ? [...LISTS_CASES, ...mine] : point.cases.map((c, i) => ({ id: `${point.id}:${i}`, input: c.line, expect: c.expected, also: c.also, group: c.tier ?? "all", tags: c.tier ? [c.tier] : [] }))),
    [isLists, mine, point],
  )
  /** The families the "Use cases" step lists: the Lists BIMBY's use cases, or a question's difficulty tiers. */
  const groups = useMemo(() => (isLists ? USE_CASES.map((u) => ({ id: u.id, label: u.label, about: u.about })) : [...new Set(everyCase.map((c) => c.group ?? "all"))].map((g) => ({ id: g, label: g === "all" ? "All lines" : g, about: g === "all" ? "Every line of this question." : TIER_ABOUT }))), [isLists, everyCase])
  const promptList = isLists ? PROMPTS : PROMPTS.filter((p) => GENERIC_PROMPTS.includes(p.id))
  const cases = useMemo(() => selectCases(everyCase, { offUseCases: offUse, offCases: off, perUseCase: settings.perUseCase }), [everyCase, offUse, off, settings.perUseCase])
  const inRun = useMemo(() => new Set(cases.map((c) => c.id)), [cases])
  const perUse = useMemo(() => countByUseCase(everyCase), [everyCase])
  const pickedModels = Object.keys(picked).filter((k) => picked[k]! > 0)
  const total = pickedModels.reduce((x, k) => x + picked[k]!, 0)
  const promptIds = promptList.filter((p) => prompts[p.id]).map((p) => p.id).length ? promptList.filter((p) => prompts[p.id]).map((p) => p.id) : ["plain"]
  const timeoutMs = settings.timeoutSec * 1000
  const keep = (next: { offUse?: Record<string, boolean>; prompts?: Record<string, boolean>; settings?: BenchSettings }) => {
    const o = { offUse, prompts, settings, ...next }
    if (next.offUse) setOffUse(next.offUse)
    if (next.prompts) setPrompts(next.prompts)
    if (next.settings) setSettings(next.settings)
    save(CONFIG_KEY, o)
  }

  /** The voters of one prompt style: every copy of every picked model, at its own temperature and, if asked, its own phrasing. */
  const voters = (promptId: string): SwarmVoter[] => {
    const system = listFor(promptId).system
    return pickedModels.flatMap((model) =>
      Array.from({ length: picked[model]! }, (_, i) => ({
        voter: { id: `${model}#${i + 1}`, family: family(model) },
        call: ollamaCall(model, undefined, { fresh: true }),
        model,
        system: settings.rephrase && phrasing(i) ? `${system}\n${phrasing(i)}` : system,
        temperature: tempFor(settings.temperature, settings.tempSpread, i, picked[model]!),
      })),
    )
  }
  const options: Option[] = [
    { key: "code-keywords", label: "Code keywords", about: "Word overlap with each choice's sentence. Free. The floor a model must beat.", prompted: false, make: () => keywordBaseline(LIST) },
    ...pickedModels.map((m): Option => ({
      key: `one:${m}`,
      label: `One ${m}`,
      about: "One small model, one ranking.",
      prompted: true,
      make: (p, tag) => singleModelVariant(m, ollamaCall(m, undefined, { fresh: true }), listFor(p), family(m), { id: `one:${m}@${p}`, label: `One ${m}${tag}`, temperature: settings.temperature, timeoutMs, maxTokens: settings.maxTokens }),
    })),
    ...(pickedModels.length
      ? [{
          key: "one-then-climb",
          label: "One, then climb",
          about: "One resident voter. A thin margin climbs once, then keys. At most two calls. The crowd stays the other rows.",
          prompted: true,
          make: (p: string, tag: string) => {
            const resident = pickedModels.includes(RESIDENT_MODEL) ? RESIDENT_MODEL : pickedModels[0]!
            const next = pickedModels.find((m) => m !== resident) ?? null
            return oneThenClimb(
              listFor(p),
              { model: resident, call: ollamaCall(resident, undefined, { fresh: true }), family: family(resident) },
              next ? { model: next, call: ollamaCall(next, undefined, { fresh: true }), family: family(next) } : null,
              { id: `one-then-climb@${p}`, label: `One, then climb${tag}`, temperature: settings.temperature, timeoutMs, maxTokens: settings.maxTokens },
            )
          },
        }]
      : []),
    ...(total > 1
      ? [
          { key: "swarm", label: `Swarm of ${total}`, about: `${total} voters, Borda merged.`, prompted: true, make: (p: string, tag: string) => swarmVariant(`swarm:${total}@${p}`, `Swarm of ${total}${tag}`, listFor(p), voters(p), { timeoutMs, maxTokens: settings.maxTokens, stopEarly: settings.stopEarly }) },
          { key: "swarm-clear", label: `Swarm of ${total}, clear only`, about: "Answers only when the vote is clear; a split is a decline, which the person would settle with keys.", prompted: true, make: (p: string, tag: string) => swarmVariant(`swarm-clear:${total}@${p}`, `Swarm of ${total}, clear only${tag}`, listFor(p), voters(p), { declineOnSplit: true, timeoutMs, maxTokens: settings.maxTokens, stopEarly: settings.stopEarly, about: "Answers only when the vote is clear; a split is a decline." }) },
        ]
      : []),
  ]
  const ticked = options.filter((o) => chosen[o.key])
  /** Every variant the ticked options and picked prompts make. A prompt style tags the label only when more than one runs. */
  const plan = (): Variant[] => {
    const raw = ticked.flatMap((o) => (o.prompted ? promptIds.map((p) => o.make(p, promptIds.length > 1 ? ` · ${promptOf(p).label}` : "")) : [o.make("plain", "")]))
    return isLists ? raw : raw.map((v) => ({ ...v, id: `${point.id}~${v.id}`, label: `${point.name}: ${v.label}` }))
  }
  const calls = callsOf({
    lines: cases.length,
    voters: total,
    singles: ticked.filter((o) => o.key.startsWith("one:")).length,
    prompts: promptIds.length,
    swarm: !!chosen.swarm && total > 1,
    clear: !!chosen["swarm-clear"] && total > 1,
    climb: !!chosen["one-then-climb"] && pickedModels.length > 0,
    climbCalls: pickedModels.length > 1 ? 2 : 1,
  })
  const runs = ticked.reduce((n, o) => n + (o.prompted ? promptIds.length : 1), 0)

  useEffect(() => {
    if (job?.state !== "running") return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [job?.state])

  async function run() {
    const todo = plan()
    if (!todo.length || !cases.length) return
    const ctl = new AbortController()
    stop.current = ctl
    let next = cards
    const at = Date.now()
    const results: string[] = []
    // Say it started at once, before the first model answers.
    setBusy(todo[0]!.label)
    setProgress(0)
    setJob({ at, idx: 0, of: todo.length, label: todo[0]!.label, lines: cases.length, state: "running", results })
    let i = 0
    for (const v of todo) {
      setBusy(v.label)
      setProgress(0)
      setJob((j) => (j ? { ...j, idx: i, label: v.label } : j))
      i++
      let card: Scorecard
      try {
        card = await runSuite(v, cases, { signal: ctl.signal, onRow: (_r, done) => setProgress(done) })
      } catch (e) {
        setJob((j) => (j ? { ...j, state: "error", end: Date.now(), error: `${v.label}: ${e instanceof Error ? e.message : String(e)}` } : j))
        break
      }
      if (ctl.signal.aborted) break
      results.push(`${v.label}: ${pct(card.passRate)} of ${card.n}`)
      recordTestRun(fromAgentScorecard(card, { agent: isLists ? AGENT : point.id, question: isLists ? QUESTION : point.name, models: modelsOfVariant(v.id, pickedModels) }))
      save(SENT_KEY, [...load<string[]>(SENT_KEY, []), card.at + card.variantId].slice(-200))
      next = trimHistory([card, ...next])
      setCards(next)
      setOpen(card.at + card.variantId)
    }
    save(CARDS_KEY, next)
    setBusy(null)
    setJob((j) => (j ? (j.state === "error" ? j : { ...j, state: ctl.signal.aborted ? "stopped" : "done", end: Date.now(), results: [...results] }) : j))
  }

  function addCase() {
    if (!draft.input.trim()) return
    const c: BenchCase = { id: `mine-${Date.now().toString(36)}`, input: draft.input.trim(), expect: draft.expect, tags: draft.tags.split(",").map((t) => t.trim()).filter(Boolean) }
    const next = [...mine, c]
    setMine(next)
    save(CASES_KEY, next)
    setDraft({ ...draft, input: "" })
  }
  function dropCase(id: string) {
    const next = mine.filter((c) => c.id !== id)
    setMine(next)
    save(CASES_KEY, next)
  }

  const keyOf = (c: Scorecard) => c.at + c.variantId
  const cardA = cards.find((c) => keyOf(c) === a)
  const cardB = cards.find((c) => keyOf(c) === b)
  const cmp = cardA && cardB ? compareCards(cardA, cardB) : null

  const best = cards.length ? cards.reduce((x, y) => (y.passRate > x.passRate ? y : x)) : null

  return (
    <LabFrame
      title="Agent bench"
      note="Ask different ways of answering the same lines, then score them. Pick the question in 01: the Lists BIMBY's tool, the BIM chat lane, one thing or several, and the rest of the swarm's use cases. Nothing is written."
      back={from ?? "/"}
      backLabel={from ? BACKS[from]! : "Agents desk"}
      data-ui-name="Agent bench"
      data-ui-docs="components/Lab/Agents/README.md"
      right={
        <>
          {from !== "/lab/swarm" && <a className="lf-key" href="/lab/swarm">Swarm lab</a>}{" "}
          <a className="lf-key" href="/lab/tests">All tests</a>
        </>
      }
    >
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Models" em={total ? `${total} of ${MAX_VOTERS} voters` : `up to ${MAX_VOTERS} voters`}>
              {models === null && <p><Lamp state="wait" /> Looking for local models…</p>}
              {models?.length === 0 && <p>No local models found. The code baseline still runs.</p>}
              <ul className="ab-models">
                {models?.map((m) => (
                  <li key={m} className={picked[m] ? "is-on" : undefined}>
                    <Lamp state={picked[m] ? "on" : "off"} />
                    <code>{m}</code>
                    <span className="ab-step">
                      <button data-no95 type="button" aria-label={`fewer ${m}`} onClick={() => setPicked(setCopies(picked, m, (picked[m] ?? 0) - 1))}>−</button>
                      <input type="number" min={0} max={roomFor(picked, m)} value={picked[m] ?? 0} aria-label={`copies of ${m}`} onChange={(e) => setPicked(setCopies(picked, m, Number(e.target.value)))} />
                      <button data-no95 type="button" aria-label={`more ${m}`} disabled={(picked[m] ?? 0) >= roomFor(picked, m)} onClick={() => setPicked(setCopies(picked, m, (picked[m] ?? 0) + 1))}>+</button>
                    </span>
                  </li>
                ))}
              </ul>
              {total > 0 && (
                <div className="lf-row">
                  <small className="lf-dim">{total >= MAX_VOTERS ? "The swarm is full. " : ""}The 50 are shared by every model.</small>
                  <button data-no95 type="button" className="lf-key" onClick={() => setPicked({})}>Clear</button>
                </div>
              )}
            </RailStep>

            <RailStep n={2} title={isLists ? "Use cases" : "Tiers"} em={`${groups.filter((u) => !offUse[u.id] && perUse[u.id]).length} of ${groups.length} · ${cases.length} lines`}>
              <ul className="ab-variants">
                {groups.map((u) => (
                  <li key={u.id}>
                    <label className="lf-switch">
                      <input type="checkbox" checked={!offUse[u.id]} disabled={!perUse[u.id]} onChange={(e) => keep({ offUse: { ...offUse, [u.id]: !e.target.checked } })} />
                      <span><b>{u.label}</b> <span className="lf-dim lf-small">{perUse[u.id] ?? 0} lines</span><small>{u.about}</small></span>
                    </label>
                  </li>
                ))}
              </ul>
              <label className="ab-field">
                <span>Lines per use case</span>
                <input type="number" min={0} max={500} value={settings.perUseCase} onChange={(e) => keep({ settings: cleanSettings({ ...settings, perUseCase: Number(e.target.value) }) })} />
                <small>0 takes every line. A number takes that many from each use case or tier, first to last, for a quick pass.</small>
              </label>
            </RailStep>

            <RailStep n={3} title="Prompts" em={`${promptIds.length} of ${promptList.length}`}>
              <ul className="ab-variants">
                {promptList.map((p) => (
                  <li key={p.id}>
                    <label className="lf-switch">
                      <input
                        type="checkbox"
                        checked={!!prompts[p.id]}
                        onChange={(e) => {
                          const next = { ...prompts, [p.id]: e.target.checked }
                          keep({ prompts: Object.values(next).some(Boolean) ? next : { plain: true } })
                        }}
                      />
                      <span><b>{p.label}</b><small>{p.about}</small></span>
                    </label>
                  </li>
                ))}
              </ul>
              <small className="lf-dim">Each ticked prompt runs every model variant once, on the same lines.</small>
            </RailStep>

            <RailStep n={4} title="Variants to run" em={`${ticked.length} of ${options.length}`}>
              <ul className="ab-variants">
                {options.map((v) => (
                  <li key={v.key}>
                    <label className="lf-switch">
                      <input type="checkbox" checked={!!chosen[v.key]} onChange={(e) => setChosen({ ...chosen, [v.key]: e.target.checked })} />
                      <span><b>{v.label}</b><small>{v.about}</small></span>
                    </label>
                  </li>
                ))}
              </ul>
              <details className="ab-settings">
                <summary>Settings</summary>
                <label className="ab-field">
                  <span>Temperature</span>
                  <input type="number" step={0.1} min={0} max={2} value={settings.temperature} onChange={(e) => keep({ settings: cleanSettings({ ...settings, temperature: Number(e.target.value) }) })} />
                  <small>0 gives every copy of a model the same ballot. Raise it for a swarm of one model.</small>
                </label>
                <label className="ab-field">
                  <span>Temperature spread</span>
                  <input type="number" step={0.1} min={0} max={2} value={settings.tempSpread} onChange={(e) => keep({ settings: cleanSettings({ ...settings, tempSpread: Number(e.target.value) }) })} />
                  <small>Copies of a model are spread evenly over temperature ± this.</small>
                </label>
                <label className="ab-field">
                  <span>Token cap per ballot</span>
                  <input type="number" step={20} min={20} max={4000} value={settings.maxTokens} onChange={(e) => keep({ settings: cleanSettings({ ...settings, maxTokens: Number(e.target.value) }) })} />
                </label>
                <label className="ab-field">
                  <span>Wait per line (seconds)</span>
                  <input type="number" min={2} max={300} value={settings.timeoutSec} onChange={(e) => keep({ settings: cleanSettings({ ...settings, timeoutSec: Number(e.target.value) }) })} />
                  <small>A swarm goes ahead with whoever answered in time.</small>
                </label>
                <label className="lf-switch">
                  <input type="checkbox" checked={settings.rephrase} onChange={(e) => keep({ settings: { ...settings, rephrase: e.target.checked } })} />
                  <span><b>Reword each copy</b><small>Every copy after the first of a model gets a different closing sentence.</small></span>
                </label>
                <label className="lf-switch">
                  <input type="checkbox" checked={settings.stopEarly} onChange={(e) => keep({ settings: { ...settings, stopEarly: e.target.checked } })} />
                  <span><b>Stop early</b><small>Quit waiting once the rest of the voters cannot change the winner. Faster; the answered count is lower.</small></span>
                </label>
                <button data-no95 type="button" className="lf-key" onClick={() => keep({ settings: DEFAULT_SETTINGS })}>Reset settings</button>
              </details>
              <div className="lf-row">
                <button data-no95 type="button" className="lf-key is-go" disabled={!!busy || !cases.length || !ticked.length} onClick={() => void run()}>
                  Run on {cases.length} lines
                </button>
                {busy && <button data-no95 type="button" className="lf-key" onClick={() => stop.current?.abort()}>Stop</button>}
              </div>
              <small className="lf-dim">{runs} run{runs === 1 ? "" : "s"} · {calls} model call{calls === 1 ? "" : "s"}{calls > 0 && settings.stopEarly ? " at most" : ""}</small>
            </RailStep>

            <RailStep n={5} title="Lines" em={`${cases.length} of ${everyCase.length}`}>
              <ul className="ab-cases">
                {everyCase.map((c) => (
                  <li key={c.id} className={!inRun.has(c.id) ? "is-off" : undefined}>
                    <input type="checkbox" aria-label={`use ${c.id}`} checked={inRun.has(c.id)} disabled={!!offUse[c.group ?? whichUseCase(c.expect)]} onChange={(e) => setOff({ ...off, [c.id]: !e.target.checked })} />
                    <span className="ab-in">{c.input}{c.tags?.length ? <small>{c.tags.join(" · ")}</small> : null}</span>
                    <span className="lf-chip is-corn">{c.expect}</span>
                    {c.id.startsWith("mine-") ? <button data-no95 type="button" className="ab-x" aria-label={`remove ${c.id}`} onClick={() => dropCase(c.id)}>×</button> : <span />}
                  </li>
                ))}
              </ul>
              {isLists && <div className="ab-add">
                <input value={draft.input} onChange={(e) => setDraft({ ...draft, input: e.target.value })} placeholder="A line a person might type" aria-label="New line" />
                <select value={draft.expect} onChange={(e) => setDraft({ ...draft, expect: e.target.value })} aria-label="Right tool">
                  {BASE.actions.map((x) => <option key={x}>{x}</option>)}
                </select>
                <input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="tags, comma" aria-label="Tags" />
                <button data-no95 type="button" className="lf-key" disabled={!draft.input.trim()} onClick={addCase}>Add line</button>
              </div>}
            </RailStep>
          </>
        }
      >
        {job ? <RunDock job={job} now={now} progress={progress} onStop={() => stop.current?.abort()} onClose={() => setJob(null)} /> : null}
        {busy ? (
          <Sheet k="Running" aside={busy}>
            <div className="lf-progress">
              <span style={{ width: `${Math.round((progress / Math.max(1, cases.length)) * 100)}%` }} />
              <b>{progress} / {cases.length}</b>
            </div>
          </Sheet>
        ) : best ? (
          <Plate
            lamp="on"
            word={`${pct(best.passRate)} ${best.label}`}
            sub={`Best kept run · ${best.passed}/${best.n} lines · ${Math.round(best.totalMs / Math.max(1, best.n))} ms/line · ${when(best.at)}`}
            right={<><b>{cards.length}</b><span>runs kept</span></>}
          />
        ) : (
          <div className="lf-empty">
            <b>No runs yet.</b>
            Pick models in 01 (the code baseline needs none), the use cases and prompts to test in 02 and 03, tick variants in 04, then Run. The last five runs of each variant are kept in this browser.
          </div>
        )}

        {cards.length > 0 && (
          <Sheet k="Scorecards" aside={cards.length}>
            {cards.map((c) => (
              <article key={keyOf(c)} className={`ab-card${open === keyOf(c) ? " is-open" : ""}`}>
                <button data-no95 type="button" className="ab-head" aria-expanded={open === keyOf(c)} onClick={() => setOpen(open === keyOf(c) ? null : keyOf(c))}>
                  <Lamp state={c.errors ? "dim" : c.passRate >= 0.8 ? "on" : "split"} />
                  <b>{c.label}</b>
                  <span className="lf-dim lf-small">{when(c.at)}</span>
                  <span className="lf-bar is-sea ab-bar"><span style={{ width: pct(c.passRate) }} /></span>
                  <span className="ab-score">{c.passed}/{c.n} · {pct(c.passRate)}</span>
                  <span className="lf-dim lf-small ab-facts">
                    {Math.round(c.totalMs / Math.max(1, c.n))} ms/line{c.declined ? ` · ${c.declined} declined` : ""}{c.errors ? ` · ${c.errors} errors` : ""}
                    {c.rightWhenSure !== null ? ` · right when sure ${pct(c.rightWhenSure)} (${c.sure})` : ""}
                  </span>
                </button>
                {open === keyOf(c) && (
                  <div className="ab-body">
                    {Object.keys(c.byTag).length > 0 && (
                      <p className="lf-small">
                        <span className="lf-k">By tag</span> {Object.entries(c.byTag).map(([t, s]) => `${t} ${s.passed}/${s.n}`).join(" · ")}
                      </p>
                    )}
                    {confusions(c).length > 0 && (
                      <p className="lf-small">
                        <span className="lf-k">Mixed up</span> {confusions(c).slice(0, 5).map((x) => `${x.expect} → ${x.pick}${x.count > 1 ? ` ×${x.count}` : ""}`).join(" · ")}
                      </p>
                    )}
                    <table className="lf-table">
                      <thead><tr><th /><th>Line</th><th>Right</th><th>Got</th><th>ms</th></tr></thead>
                      <tbody>
                        {c.rows.map((r) => (
                          <tr key={r.caseId} className={r.pass ? "is-pass" : "is-miss"}>
                            <td><Lamp state={r.pass ? "on" : "split"} title={r.pass ? "right" : "wrong"} /></td>
                            <td>{r.input}{r.note || r.error ? <small>{r.error ?? r.note}</small> : null}</td>
                            <td><span className="lf-chip is-sea">{r.expect}</span></td>
                            <td><span className={`lf-chip ${r.pass ? "is-sea" : "is-corn is-strong"}`}>{r.pick ?? "none"}</span></td>
                            <td className="lf-num">{r.ms}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            ))}
          </Sheet>
        )}

        {cards.length > 1 && (
          <Sheet k="Compare two runs">
            <div className="ab-add">
              <select value={a} onChange={(e) => setA(e.target.value)} aria-label="Run A">
                <option value="">Before…</option>
                {cards.map((c) => <option key={keyOf(c)} value={keyOf(c)}>{label(c)}</option>)}
              </select>
              <select value={b} onChange={(e) => setB(e.target.value)} aria-label="Run B">
                <option value="">After…</option>
                {cards.map((c) => <option key={keyOf(c)} value={keyOf(c)}>{label(c)}</option>)}
              </select>
            </div>
            {cmp && cardA && (
              <>
                <Plate
                  lamp={cmp.delta > 0 ? "on" : cmp.delta < 0 ? "split" : "dim"}
                  word={`${cmp.delta >= 0 ? "+" : ""}${Math.round(cmp.delta * 100)} points`}
                  sub={`over ${cmp.shared} shared lines · ${cmp.deltaMs >= 0 ? "+" : ""}${cmp.deltaMs} ms total`}
                />
                <div className="ab-cmp">
                  {([["Gained", cmp.gained, "on"], ["Lost", cmp.lost, "split"], ["Still wrong", cmp.stuck, "dim"]] as const).map(([name, ids, lamp]) => (
                    <div key={name}>
                      <p className="lf-k"><Lamp state={lamp} /> {name} · {ids.length}</p>
                      <ul className="lf-list lf-small">
                        {ids.map((id) => <li key={id}>{cardA.rows.find((r) => r.caseId === id)?.input}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Sheet>
        )}
      </LabCols>
    </LabFrame>
  )
}
