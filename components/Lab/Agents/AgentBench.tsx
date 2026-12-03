/**
 * components/Lab/Agents/AgentBench.tsx — Score ways of answering the same lines, and compare runs
 *
 * The experiment room for BIMBIES with a closed tool list. Pick variants (a free code baseline, one small model,
 * a swarm), run them on the same labelled lines, read a scorecard, and compare any two runs to see which lines
 * flipped. Cases and the last runs are kept in this browser only. The engine is `lib/agents/bench.ts`;
 * Drawn on the shared `LabFrame`: 01 models, 02 variants, 03 lines in the rail; best run, scorecards and compare
 * on the right. Esc or the back key returns to the app (the Agents desk tab). Plan: `docs/AGENT_LAB_PLAN.md` §6 and `docs/BIMBY_IDEAS.md`. Nothing here writes to the vault.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { listOllamaModels, ollamaCall } from "@/lib/bim-flow/ollama"
import { compareCards, confusions, runSuite, trimHistory, type BenchCase, type Scorecard, type Variant } from "@/lib/agents/bench"
import { LISTS_CASES } from "@/lib/agents/bench-cases"
import { keywordBaseline, singleModelVariant, swarmVariant, type ClosedList } from "@/lib/agents/bench-variants"
import { TOOLS } from "@/lib/lists-helper/tools"
import type { SwarmVoter } from "@/lib/swarm-vote/run"
import { recordTestRun } from "@/lib/test-runs/record"
import { fromAgentScorecard } from "@/lib/test-runs/sources"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"
import "./agent-bench.css"

const LIST: ClosedList = {
  actions: TOOLS.map((t) => t.name),
  does: TOOLS.map((t) => t.does),
  system: `You choose which tools could do what the person asks. Rank the tools below, most fitting first, and leave out tools that do not fit.\n${TOOLS.map((t) => `- ${t.name}: ${t.does}`).join("\n")}`,
}
const CASES_KEY = "brain2:agent-bench:cases:v1"
const CARDS_KEY = "brain2:agent-bench:cards:v1"
/** Cards already sent to the test store, so a reload does not send them twice. */
const SENT_KEY = "brain2:agent-bench:sent:v1"
const AGENT = "lists-helper"
const QUESTION = "Lists BIMBY: which tool"
/** The models behind a variant id: `one:<model>` is one; a swarm is every picked model; the keyword baseline has none. */
const modelsOfVariant = (id: string, picked: string[] = []): string[] => (id.startsWith("one:") ? [id.slice(4)] : id.startsWith("swarm") ? picked : [])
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

export function AgentBench() {
  const [models, setModels] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [chosen, setChosen] = useState<Record<string, boolean>>({ "code-keywords": true })
  const [mine, setMine] = useState<BenchCase[]>([])
  const [off, setOff] = useState<Record<string, boolean>>({})
  const [cards, setCards] = useState<Scorecard[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [a, setA] = useState<string>("")
  const [b, setB] = useState<string>("")
  const [draft, setDraft] = useState({ input: "", expect: LIST.actions[0]!, tags: "" })
  const stop = useRef<AbortController | null>(null)

  useEffect(() => {
    setMine(load<BenchCase[]>(CASES_KEY, []))
    const kept = load<Scorecard[]>(CARDS_KEY, [])
    setCards(kept)
    // Cards kept on this device before the store existed go to the store once (`lib/test-runs/`).
    const sent = new Set(load<string[]>(SENT_KEY, []))
    const fresh = kept.filter((c) => !sent.has(c.at + c.variantId))
    for (const c of fresh) recordTestRun(fromAgentScorecard(c, { agent: AGENT, question: QUESTION, models: modelsOfVariant(c.variantId) }))
    if (fresh.length) save(SENT_KEY, [...sent, ...fresh.map((c) => c.at + c.variantId)].slice(-200))
    void listOllamaModels().then((m) => setModels(m ?? []))
  }, [])

  const cases = useMemo(() => [...LISTS_CASES, ...mine].filter((c) => !off[c.id]), [mine, off])
  const voters = (): SwarmVoter[] =>
    Object.entries(picked).flatMap(([model, n]) =>
      Array.from({ length: n }, (_, i) => ({
        voter: { id: `${model}#${i + 1}`, family: family(model) },
        call: ollamaCall(model, undefined, { fresh: true }),
        model,
        system: i === 0 ? LIST.system : `${LIST.system}\nPhrasing ${i + 1}: think about what the person wants changed before you rank.`,
      })),
    )
  const variants = (): Variant[] => {
    const vs = voters()
    const out: Variant[] = [keywordBaseline(LIST)]
    for (const m of Object.keys(picked).filter((k) => picked[k]! > 0)) out.push(singleModelVariant(m, ollamaCall(m, undefined, { fresh: true }), LIST))
    if (vs.length > 1) {
      out.push(swarmVariant(`swarm:${vs.length}`, `Swarm of ${vs.length}`, LIST, vs))
      out.push(swarmVariant(`swarm-clear:${vs.length}`, `Swarm of ${vs.length}, clear only`, LIST, vs, { declineOnSplit: true, about: "Answers only when the vote is clear; a split is a decline, which the person would settle with keys." }))
    }
    return out
  }
  const options = variants()

  async function run() {
    const todo = options.filter((v) => chosen[v.id])
    if (!todo.length || !cases.length) return
    const ctl = new AbortController()
    stop.current = ctl
    let next = cards
    for (const v of todo) {
      setBusy(v.label)
      setProgress(0)
      const card = await runSuite(v, cases, { signal: ctl.signal, onRow: (_r, done) => setProgress(done) })
      if (ctl.signal.aborted) break
      recordTestRun(fromAgentScorecard(card, { agent: AGENT, question: QUESTION, models: modelsOfVariant(v.id, Object.keys(picked).filter((k) => picked[k]! > 0)) }))
      save(SENT_KEY, [...load<string[]>(SENT_KEY, []), card.at + card.variantId].slice(-200))
      next = trimHistory([card, ...next])
      setCards(next)
      setOpen(card.at + card.variantId)
    }
    save(CARDS_KEY, next)
    setBusy(null)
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
  const total = Object.values(picked).reduce((x, y) => x + y, 0)

  const best = cards.length ? cards.reduce((x, y) => (y.passRate > x.passRate ? y : x)) : null

  return (
    <LabFrame
      title="Agent bench"
      note="Ask different ways of answering the same lines, then score them. The question here is the Lists BIMBY's: which tool does this line mean? Nothing is written."
      back="/"
      backLabel="Agents desk"
      data-ui-name="Agent bench"
      data-ui-docs="components/Lab/Agents/README.md"
      right={
        <a className="lf-key" href="/lab/tests">
          All tests
        </a>
      }
    >
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Models" em={total ? `${total} voter${total === 1 ? "" : "s"}` : undefined}>
              {models === null && <p><Lamp state="wait" /> Looking for local models…</p>}
              {models?.length === 0 && <p>No local models found. The code baseline still runs.</p>}
              <ul className="ab-models">
                {models?.map((m) => (
                  <li key={m} className={picked[m] ? "is-on" : undefined}>
                    <Lamp state={picked[m] ? "on" : "off"} />
                    <code>{m}</code>
                    <span className="ab-step">
                      <button data-no95 type="button" aria-label={`fewer ${m}`} onClick={() => setPicked({ ...picked, [m]: Math.max(0, (picked[m] ?? 0) - 1) })}>−</button>
                      <b>{picked[m] ?? 0}</b>
                      <button data-no95 type="button" aria-label={`more ${m}`} onClick={() => setPicked({ ...picked, [m]: Math.min(10, (picked[m] ?? 0) + 1) })}>+</button>
                    </span>
                  </li>
                ))}
              </ul>
            </RailStep>

            <RailStep n={2} title="Variants to run" em={`${options.filter((v) => chosen[v.id]).length} of ${options.length}`}>
              <ul className="ab-variants">
                {options.map((v) => (
                  <li key={v.id}>
                    <label className="lf-switch">
                      <input type="checkbox" checked={!!chosen[v.id]} onChange={(e) => setChosen({ ...chosen, [v.id]: e.target.checked })} />
                      <span><b>{v.label}</b><small>{v.about}</small></span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="lf-row">
                <button data-no95 type="button" className="lf-key is-go" disabled={!!busy || !cases.length || !options.some((v) => chosen[v.id])} onClick={() => void run()}>
                  Run on {cases.length} lines
                </button>
                {busy && <button data-no95 type="button" className="lf-key" onClick={() => stop.current?.abort()}>Stop</button>}
              </div>
            </RailStep>

            <RailStep n={3} title="Lines" em={`${cases.length} of ${LISTS_CASES.length + mine.length}`}>
              <ul className="ab-cases">
                {[...LISTS_CASES, ...mine].map((c) => (
                  <li key={c.id} className={off[c.id] ? "is-off" : undefined}>
                    <input type="checkbox" aria-label={`use ${c.id}`} checked={!off[c.id]} onChange={(e) => setOff({ ...off, [c.id]: !e.target.checked })} />
                    <span className="ab-in">{c.input}{c.tags?.length ? <small>{c.tags.join(" · ")}</small> : null}</span>
                    <span className="lf-chip is-corn">{c.expect}</span>
                    {c.id.startsWith("mine-") ? <button data-no95 type="button" className="ab-x" aria-label={`remove ${c.id}`} onClick={() => dropCase(c.id)}>×</button> : <span />}
                  </li>
                ))}
              </ul>
              <div className="ab-add">
                <input value={draft.input} onChange={(e) => setDraft({ ...draft, input: e.target.value })} placeholder="A line a person might type" aria-label="New line" />
                <select value={draft.expect} onChange={(e) => setDraft({ ...draft, expect: e.target.value })} aria-label="Right tool">
                  {LIST.actions.map((x) => <option key={x}>{x}</option>)}
                </select>
                <input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="tags, comma" aria-label="Tags" />
                <button data-no95 type="button" className="lf-key" disabled={!draft.input.trim()} onClick={addCase}>Add line</button>
              </div>
            </RailStep>
          </>
        }
      >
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
            Pick models in 01 (the code baseline needs none), tick variants in 02, then Run. The last five runs of each variant are kept in this browser.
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
