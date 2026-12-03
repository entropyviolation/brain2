/**
 * components/Lab/CriticBimby/CriticBimbyLab.tsx — Try the Critic BIMBY on a plan line
 *
 * Type a plan sentence, read it with the plain rules, and see the second look: the free checks, or the model layer
 * when a critic model is installed. Also: the gold-plan bench, qualifying a model, and the ledger of what people did
 * with past warnings, on the shared `LabFrame`: setup rail left, verdict plate and findings right. Writes nothing except the bench result the Critic already stores per device (`qualifyModel`).
 * Engine: `lib/critic-bimby/`.
 */
"use client"

import { useEffect, useState } from "react"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { benchCases, caseHit, formatBench, scoreBench, type BenchCase } from "@/lib/critic-bimby/bench"
import { gateFor } from "@/lib/critic-bimby/gate"
import { loadLedger, rates } from "@/lib/critic-bimby/ledger"
import { qualifyModel } from "@/lib/critic-bimby/qualify"
import { critiqueWithModel, HOST, traceLines } from "@/lib/critic-bimby/run"
import type { Critique } from "@/lib/critic-bimby/types"
import { critiquePlan } from "@/lib/critic-bimby/verdict"
import { PLAN_EXAMPLE, parseByRules } from "@/lib/plan-bimby/parse"
import type { PlanDraft } from "@/lib/plan-bimby/types"
import { recordTestRun } from "@/lib/test-runs/record"
import { fromCriticBench, type CriticCaseInput } from "@/lib/test-runs/sources"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet, type LampState } from "../LabFrame"


/** One judged gold case in the test store's shape: the exact line, the fault put in, what was found. */
function criticCase(c: BenchCase, cr: Critique, ms: number): CriticCaseInput {
  return {
    name: c.name,
    fault: c.fault,
    line: c.draft.source,
    expect: c.expect,
    hit: caseHit(c, cr),
    findings: cr.findings,
    verdict: cr.verdict,
    ms,
    model: cr.model,
    hops: cr.hops,
    draftRows: c.draft.items.map((i) => i.title),
  }
}

export function CriticBimbyLab() {
  const [line, setLine] = useState<string>(PLAN_EXAMPLE.text)
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [critique, setCritique] = useState<Critique | null>(null)
  const [ladder, setLadder] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [benchText, setBenchText] = useState("")
  const [qualMsg, setQualMsg] = useState("")
  const [ledgerRates, setLedgerRates] = useState<ReturnType<typeof rates> | null>(null)

  useEffect(() => {
    void chatCrew().then((c) => setLadder(c?.critic ?? [])).catch(() => setLadder([]))
    setLedgerRates(rates(loadLedger()))
  }, [])

  function read(): PlanDraft {
    const r = parseByRules(line)
    const d: PlanDraft = { ...r, source: line, by: "rules" }
    setDraft(d)
    return d
  }

  function checkFree() {
    const d = read()
    setCritique(critiquePlan(d))
  }

  async function checkModel() {
    const d = read()
    setBusy(true)
    const crew = await chatCrew().catch(() => null)
    const c = await critiqueWithModel({ draft: d, call: crew ? ollamaCall(crew.main) : null, ladder: crew?.critic ?? [], force: true }).catch(() => critiquePlan(d))
    setCritique(c)
    setBusy(false)
  }

  /** The free bench, by rules: every gold plan and injected fault, each case kept in the test store. */
  function freeBench() {
    const began = Date.now()
    const cases = benchCases()
    const kept: CriticCaseInput[] = []
    const critiques = cases.map((c) => {
      const t = performance.now()
      const cr = critiquePlan(c.draft)
      kept.push(criticCase(c, cr, Math.round(performance.now() - t)))
      return cr
    })
    recordTestRun(fromCriticBench(kept, { at: new Date(began).toISOString(), ms: Date.now() - began }))
    setBenchText(formatBench(scoreBench(cases, critiques)))
  }

  async function qualify() {
    const model = ladder[0]
    if (!model) return
    setBusy(true)
    setQualMsg(`Running the bench on ${model}…`)
    try {
      const began = Date.now()
      const kept: CriticCaseInput[] = []
      const q = await qualifyModel(ollamaCall(model, undefined, { fresh: true }), model, (done, total) => setQualMsg(`${model}: ${done}/${total}`), (c, cr) => kept.push(criticCase(c, cr, cr.ms)))
      recordTestRun(fromCriticBench(kept, { model, at: new Date(began).toISOString(), ms: Date.now() - began }))
      setQualMsg(`${model}: ${q.result.ready ? "passed" : "did not pass"}`)
    } catch {
      setQualMsg(`${model}: the bench failed to run`)
    }
    setBusy(false)
  }

  const gate = ladder[0] ? gateFor(HOST, ladder[0]) : null
  const lamp: Record<Critique["verdict"], LampState> = { pass: "on", warn: "split", fail: "dim" }

  return (
    <LabFrame title="Critic BIMBY" note="The second look at a plan. It says what does not match your words and never edits or writes.">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="A plan line">
              <textarea value={line} onChange={(e) => setLine(e.target.value)} rows={4} aria-label="Plan line" />
              <div className="lf-row">
                <button data-no95 type="button" className="lf-key is-go" disabled={busy || !line.trim()} onClick={checkFree}>Check (free)</button>
                <button data-no95 type="button" className="lf-key" disabled={busy || !line.trim()} onClick={() => void checkModel()}>With a model</button>
              </div>
            </RailStep>
            <RailStep n={2} title="Critic model" em={ladder.length ? `${ladder.length} in the ladder` : "none"}>
              {ladder[0] ? (
                <ul className="lf-list">
                  {ladder.map((m, i) => (
                    <li key={m}><Lamp state={i === 0 ? (gate?.ready ? "on" : "split") : "off"} /> <code>{m}</code></li>
                  ))}
                </ul>
              ) : (
                <p>No critic model found. Start Ollama to qualify one.</p>
              )}
              {gate && <p>Stored gate for {ladder[0]}: {gate.ready ? "ready" : "not ready"} ({gate.at.slice(0, 10)})</p>}
            </RailStep>
            <RailStep n={3} title="Bench">
              <div className="lf-row">
                <button data-no95 type="button" className="lf-key" onClick={freeBench}>Run the free bench</button>
                <button data-no95 type="button" className="lf-key" disabled={busy || !ladder[0]} onClick={() => void qualify()}>Qualify {ladder[0] ?? "a model"}</button>
              </div>
              {qualMsg && <p>{qualMsg}</p>}
            </RailStep>
            <RailStep n={4} title="Ledger" em="this device">
              {ledgerRates && ledgerRates.total > 0 ? (
                <p>
                  {ledgerRates.total} plans · {ledgerRates.catches} catches · {ledgerRates.misses} misses · {ledgerRates.falseAlarms} false alarms
                  {ledgerRates.catchRate !== null ? ` · catch rate ${Math.round(ledgerRates.catchRate * 100)}%` : ""}
                  {ledgerRates.falseAlarmRate !== null ? ` · false alarms ${Math.round(ledgerRates.falseAlarmRate * 100)}% of fails` : ""}
                </p>
              ) : (
                <p>Nothing yet. Plans made with the Plan BIMBY fill it.</p>
              )}
            </RailStep>
          </>
        }
      >
        {!critique && !draft && !benchText && (
          <div className="lf-empty">
            <b>Nothing checked yet.</b>
            Write a plan line in 01, then press Check. The free check reads it by rules; a model adds the second look when one is installed.
          </div>
        )}

        {critique && (
          <Plate
            lamp={lamp[critique.verdict]}
            word={critique.verdict}
            sub={`${critique.findings.length} finding${critique.findings.length === 1 ? "" : "s"} · trust ${critique.trust}${critique.model ? ` · ${critique.model}` : ""}`}
            right={<><b className={critique.verdict === "pass" ? undefined : "is-split"}>{critique.ms} ms</b><span>{critique.skipped ?? ""}</span></>}
          />
        )}

        {critique && critique.findings.length > 0 && (
          <Sheet k="Findings">
            <table className="lf-table">
              <thead><tr><th>Kind</th><th>Strength</th><th>Why</th></tr></thead>
              <tbody>
                {critique.findings.map((f, i) => (
                  <tr key={i}>
                    <td><span className={`lf-chip ${f.strength === "certain" ? "is-corn is-strong" : "is-corn"}`}>{f.kind}</span></td>
                    <td>{f.strength} <small>by {f.by}</small></td>
                    <td>{f.reason}{f.quote ? <small>“{f.quote}”</small> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        )}

        {draft && (
          <Sheet k="Read by the rules" aside={`${draft.items.length} rows`}>
            <ul className="lf-list">
              {draft.items.map((i) => (
                <li key={i.id}>{i.title}{i.minutes ? <span className="lf-dim"> · {i.minutes} min</span> : null}{i.link ? <span className="lf-chip is-sea">link {i.link.kind}</span> : null}</li>
              ))}
              {draft.remarks.map((r) => (
                <li key={r} className="lf-dim">aside: {r}</li>
              ))}
            </ul>
          </Sheet>
        )}

        {critique && (
          <Sheet k="Trace">
            <ul className="lf-list lf-small lf-dim">
              {traceLines(critique).map((t) => (<li key={t}>{t}</li>))}
            </ul>
          </Sheet>
        )}

        {benchText && (
          <Sheet k="Free bench">
            <pre>{benchText}</pre>
          </Sheet>
        )}
      </LabCols>
    </LabFrame>
  )
}
