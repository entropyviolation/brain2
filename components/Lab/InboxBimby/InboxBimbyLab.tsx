/**
 * components/Lab/InboxBimby/InboxBimbyLab.tsx — Try the Inbox BIMBY on an idea
 *
 * Pick one of your Inbox ideas, or type a new one, and see where it would go: the lists to file under, the items it
 * repeats, and the questions that would make it clear. A dry run of `helpTask`: nothing is filed or merged.
 * The real keys are on the Inbox foot. Engine: `lib/inbox-bimby/`.
 */
"use client"

import { useMemo, useState } from "react"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { embedScores, ollamaCall } from "@/lib/bim-flow/ollama"
import { helpTask } from "@/lib/inbox-bimby/suggest"
import type { HelperSuggestion } from "@/lib/inbox-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"

export function InboxBimbyLab() {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const ideas = useMemo(() => tasks.filter((t) => t.stage === "inbox").slice(-40).reverse(), [tasks])
  const [id, setId] = useState("")
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<HelperSuggestion | null>(null)
  const [err, setErr] = useState("")

  async function go() {
    const picked = ideas.find((t) => t.id === id)
    // A typed idea is a throwaway Task shape that is never stored.
    const task = (picked ?? ({ id: "lab-typed", title: typed.trim(), stage: "inbox" } as unknown as Task))
    if (!picked && !typed.trim()) return
    setBusy(true)
    setErr("")
    try {
      const crew = await chatCrew().catch(() => null)
      setResult(
        await helpTask({
          task,
          tasks,
          lists,
          call: crew ? ollamaCall(crew.main) : null,
          ladder: crew?.pick ?? [],
          embed: (q, texts) => embedScores(q, texts),
        }),
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The suggestion failed.")
    }
    setBusy(false)
  }

  return (
    <LabFrame title="Inbox BIMBY" note="Where does this idea go? Pool, pick, clean. A dry run: nothing is filed or merged. The real keys are on the Inbox foot.">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="An idea" em={`${ideas.length} newest`}>
              <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Inbox idea">
                <option value="">Type one below, or choose an Inbox idea…</option>
                {ideas.map((t) => (
                  <option key={t.id} value={t.id}>{(t.title || t.description || "").slice(0, 80)}</option>
                ))}
              </select>
              <textarea value={typed} onChange={(e) => setTyped(e.target.value)} rows={3} placeholder="Or type an idea" aria-label="Typed idea" disabled={Boolean(id)} />
            </RailStep>
            <RailStep n={2} title="Ask">
              <button data-no95 type="button" className="lf-key is-go" disabled={busy || (!id && !typed.trim())} onClick={() => void go()}>{busy ? "Working…" : "Ask"}</button>
            </RailStep>
          </>
        }
      >
        {err && <Plate lamp="dim" word="Failed" sub={err} />}
        {busy && <Plate lamp="wait" word="Reading" sub="Pooling lists and close items." />}
        {!busy && !result && !err && (
          <div className="lf-empty">
            <b>Nothing asked yet.</b>
            Choose or type an idea in 01, then press Ask.
          </div>
        )}

        {result && (
          <>
            <Plate
              lamp={result.files.length ? "on" : "dim"}
              word={result.title || "Untitled"}
              sub={`by ${result.by}${result.model ? ` · ${result.model}` : ""}${result.fallback ? ` · ${result.fallback}` : ""}`}
              right={<><b>{result.files.length}</b><span>lists fit</span></>}
            />
            <Sheet k="File under">
              {result.files.length === 0 ? <p className="lf-dim">No list fits.</p> : (
                <ul className="lf-list">
                  {result.files.map((f) => (
                    <li key={f.listId}><span className="lf-chip is-sea">{Math.round(f.sure * 100)}%</span><span><b>{f.name}</b>: {f.why}</span></li>
                  ))}
                </ul>
              )}
            </Sheet>
            <Sheet k="Repeats or sits close to">
              {result.matches.length === 0 ? <p className="lf-dim">Nothing close.</p> : (
                <ul className="lf-list">
                  {result.matches.map((m) => (
                    <li key={m.id}><span className="lf-chip is-corn">{m.relation}</span><span><b>{m.name}</b> <small className="lf-dim">{m.where} · {Math.round(m.sure * 100)}%</small>: {m.why}</span></li>
                  ))}
                </ul>
              )}
            </Sheet>
            {result.questions.length > 0 && (
              <Sheet k="Questions that would make it clear">
                <ul className="lf-list">{result.questions.map((q) => (<li key={q}>{q}</li>))}</ul>
              </Sheet>
            )}
          </>
        )}
      </LabCols>
    </LabFrame>
  )
}
