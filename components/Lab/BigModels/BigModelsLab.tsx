/**
 * components/Lab/BigModels/BigModelsLab.tsx — Test BIG and compare the models BIM can ask
 *
 * Pick models, pick made-up messages with a known answer (or paste your own words), and run the reader BIM chat uses on
 * each one. The table says how long each took, how many known facts it found and what it made up. Use sets the model
 * BIG asks. Runs only on the key; nothing is saved. Engine: `lib/dump-bimby/deep-bench.ts`.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { CLOUD_FALLBACK_MODELS, CLOUD_MODES, CLOUD_MODE_HINT, isCloudModel, listCloudChatModels, useCloudModels } from "@/lib/bim-flow/cloud"
import { RESIDENT_MODEL } from "@/lib/bim-flow/ollama"
import { runBench, totals, type BenchRow } from "@/lib/dump-bimby/deep-bench"
import { DEEP_CASES } from "@/lib/dump-bimby/deep-cases"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`
/** Free-tier errors are long and carry an account id; the first sentence says what happened. */
const short = (e: string) => e.split(/ for model | in organization |\. /)[0]!.slice(0, 140)

export function BigModelsLab() {
  const { mode, model, setMode, setModel } = useCloudModels()
  const [cloud, setCloud] = useState<string[]>(CLOUD_FALLBACK_MODELS)
  const [keyed, setKeyed] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<string[]>([RESIDENT_MODEL, model])
  const [cases, setCases] = useState<string[]>([DEEP_CASES[0]!.id])
  const [own, setOwn] = useState("")
  const [rows, setRows] = useState<BenchRow[]>([])
  const [want, setWant] = useState(0)
  const [busy, setBusy] = useState(false)
  const stop = useRef<AbortController | null>(null)

  useEffect(() => {
    void listCloudChatModels().then((got) => {
      setKeyed(got.providers)
      if (got.models.length) setCloud(got.models)
    })
    return () => stop.current?.abort()
  }, [])

  const models = useMemo(() => [RESIDENT_MODEL, ...new Set([model, ...cloud].filter(isCloudModel))], [cloud, model])
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const table = totals(rows)
  const best = table.find((t) => t.of > 0 && !t.failed)

  async function run() {
    const texts = [...DEEP_CASES.filter((c) => cases.includes(c.id)), ...(own.trim() ? [{ id: "own", name: "Your words", text: own.trim() }] : [])]
    const chosen = models.filter((m) => picked.includes(m))
    if (!texts.length || !chosen.length) return
    const ctl = new AbortController()
    stop.current = ctl
    setRows([])
    setWant(texts.length * chosen.length)
    setBusy(true)
    await runBench(chosen, texts, (r) => setRows((all) => [...all, r]), ctl.signal)
    if (stop.current === ctl) setBusy(false)
  }

  const caseName = (id: string) => DEEP_CASES.find((c) => c.id === id)?.name ?? "Your words"
  const sendsOwn = !!own.trim() && picked.some(isCloudModel)

  return (
    <LabFrame title="Big models" note="Ask the same long message of several models. See how fast each is, what it finds and what it makes up.">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Models" em={`${picked.length} picked`}>
              <div style={{ maxHeight: 300, overflowY: "auto", display: "grid", gap: 4 }}>
                {models.map((m) => (
                  <label key={m} className="lf-switch">
                    <input type="checkbox" checked={picked.includes(m)} onChange={() => setPicked((p) => flip(p, m))} />
                    <span className="lf-wrap">{m}{m === RESIDENT_MODEL ? " (this computer)" : ""}</span>
                  </label>
                ))}
              </div>
              {keyed && !keyed.length ? <p>No cloud models listed. Sign in to Brain2, or add a key to .env.local.</p> : null}
            </RailStep>
            <RailStep n={2} title="Messages">
              {DEEP_CASES.map((c) => (
                <label key={c.id} className="lf-switch">
                  <input type="checkbox" checked={cases.includes(c.id)} onChange={() => setCases((p) => flip(p, c.id))} />
                  <span title={c.text}>{c.name} <span className="lf-dim">({c.want.length} known facts, made up)</span></span>
                </label>
              ))}
              <textarea value={own} onChange={(e) => setOwn(e.target.value)} rows={4} aria-label="Your own message" placeholder="Or paste your own long message" />
              {sendsOwn ? <p className="lf-small">Your words go to the cloud models you picked. Free tiers may keep what they read.</p> : null}
            </RailStep>
            <RailStep n={3} title="Run">
              <div className="lf-row">
                <button data-no95 type="button" className="lf-key is-go" disabled={busy || !picked.length || (!cases.length && !own.trim())} onClick={() => void run()}>Run</button>
                {busy ? <button data-no95 type="button" className="lf-key" onClick={() => { stop.current?.abort(); setBusy(false) }}>Stop</button> : null}
              </div>
            </RailStep>
            <RailStep n={4} title="BIG in chat" em={mode}>
              <div className="lf-row" role="radiogroup" aria-label="When BIM asks the big model">
                {CLOUD_MODES.map((m) => (
                  <button key={m} data-no95 type="button" role="radio" aria-checked={mode === m} className={`lf-key is-small${mode === m ? " is-go" : ""}`} onClick={() => setMode(m)}>{m}</button>
                ))}
              </div>
              <p>{CLOUD_MODE_HINT[mode]}. Now set to <code>{model}</code>.</p>
            </RailStep>
          </>
        }
      >
        <Plate
          lamp={busy ? "wait" : rows.length ? "on" : "off"}
          word={busy ? `${rows.length} of ${want}` : best ? best.model.split("/").pop() : rows.length ? "Done" : "Not run"}
          sub={busy ? "Reading. Each row lands as it is done." : best ? `Found the most: ${best.found} of ${best.of} known facts, ${secs(best.ms)} a message.` : "Pick models and messages, then Run."}
        />
        {table.length ? (
          <Sheet k="By model">
            <table className="lf-table">
              <thead><tr><th>Model</th><th>Found</th><th>Made up</th><th>Time</th><th>BIG</th></tr></thead>
              <tbody>
                {table.map((t) => (
                  <tr key={t.model}>
                    <td className="lf-wrap">{t.model}{t.failed ? <small>{t.failed} of {t.runs} failed</small> : null}</td>
                    <td className="lf-num">{t.of ? `${t.found} of ${t.of}` : "no known answer"}</td>
                    <td className="lf-num">{t.runs === t.failed ? "" : t.invented}</td>
                    <td className="lf-num">{t.ms ? secs(t.ms) : ""}</td>
                    <td>{!isCloudModel(t.model) ? "" : t.model === model ? "in use" : <button data-no95 type="button" className="lf-key is-small" onClick={() => setModel(t.model)}>Use</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        ) : null}
        {rows.map((r) => (
          <Sheet key={`${r.model}-${r.caseId}`} k={r.model} aside={`${caseName(r.caseId)} · ${secs(r.ms)}`}>
            {r.error ? <p className="lf-error">Did not finish: {short(r.error)}</p> : null}
            {r.missed.length && !r.error ? <p>Missed: {r.missed.join("; ")}.</p> : null}
            {r.invented.length ? <p className="lf-error">Made up: {r.invented.join("; ")}.</p> : null}
            <details>
              <summary>{r.items.length} things read{r.left ? `, ${r.left} sentence${r.left === 1 ? "" : "s"} left out` : ""}{r.dropped ? `, ${r.dropped} thrown out by the checks` : ""}</summary>
              <ul className="lf-list">
                {r.items.map((i, n) => (
                  <li key={n}><Lamp state={i.sure === "said" ? "on" : i.sure === "implied" ? "split" : "dim"} title={i.sure} /><span><b>{i.kind}</b> {i.about ? `${i.about}: ` : ""}{i.text} <span className="lf-dim">“{i.quote}”</span></span></li>
                ))}
              </ul>
            </details>
          </Sheet>
        ))}
        {!rows.length && !busy ? <p className="lf-empty"><b>Nothing run yet</b>The made-up messages have a known answer, so they show which model reads best. Your own words show how each one reads you.</p> : null}
      </LabCols>
    </LabFrame>
  )
}
