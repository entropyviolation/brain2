/**
 * components/Operations/panels/OperationBimbyPanel.tsx — the operation's BIMBY tab
 *
 * A chat with a BIMBY that knows this whole operation: phases, parts and their
 * stages, every to-do, the work log and the notes (`lib/operation-bimby/`).
 * Ask it what phase you are on or what is left. Tell it what you finished
 * ("all drafts done, all mockups done (unknown times)") or worked on ("worked a
 * few hours yesterday, finished up the back") and it writes it: to-dos done
 * with how sure the time is, part stages, a work sitting on the log. A pasted
 * work log is filed as time blocks; a pasted plan is a card until File. Each
 * turn is one undo step, and its Undo key takes it back. When it is not sure,
 * it asks with tap answers.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { starterLines } from "@/lib/operation-bimby/answer"
import type { OpLine } from "@/lib/operation-bimby/ask"
import { askOperationBimby, lineId, liveWorld, loadThread, planPolishModel, saveThread } from "@/lib/operation-bimby/run"
import type { OpWorld } from "@/lib/operation-bimby/world"
import { applyPlanPaste } from "@/lib/plan-paste-bimby/apply"
import type { PlanBreakdown } from "@/lib/plan-paste-bimby/extract"
import { polishPlan } from "@/lib/plan-paste-bimby/polish"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { PlanPasteCard } from "./PlanPasteCard"
import "./operation-bimby.css"

export function OperationBimbyPanel({ operation }: { operation: Task }) {
  const [lines, setLines] = useState<OpLine[]>(() => loadThread(operation.id))
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [traceOpen, setTraceOpen] = useState<string | null>(null)
  const tasks = useTaskStore((s) => s.tasks)
  const world = useMemo<OpWorld | null>(() => liveWorld(operation.id), [operation.id, tasks]) // eslint-disable-line react-hooks/exhaustive-deps
  const byRef = useMemo(() => refTitles(world), [world])
  const screenRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => setLines(loadThread(operation.id)), [operation.id])
  useEffect(() => {
    const el = screenRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, busy])

  const linesRef = useRef(lines)
  linesRef.current = lines

  const keep = (next: OpLine[]) => {
    linesRef.current = next
    setLines(next)
    saveThread(operation.id, next)
  }

  /** Change one line from the newest lines, so a slow model pass never writes over a later turn. */
  const patchLatest = (id: string, fn: (line: OpLine) => OpLine) => keep(linesRef.current.map((l) => (l.id === id ? fn(l) : l)))

  /**
   * The model pass over a pasted plan (`lib/plan-paste-bimby/polish.ts`), one section at a time.
   * Items it adds are ticked once; items it unticks are unticked once, so your own ticks win after.
   */
  const polish = async (id: string, plan: PlanBreakdown) => {
    const model = await planPolishModel(operation.id)
    const offered = new Set(plan.items.map((i) => i.id))
    const unticked = new Set<string>()
    const answered = () => Boolean(linesRef.current.find((l) => l.id === id)?.planState)
    await polishPlan(plan, model, {
      stopped: answered,
      onStep: (next, untick) => {
        if (answered()) return
        const shown = model.why && next.polish ? { ...next, polish: { ...next.polish, note: model.why } } : next
        patchLatest(id, (line) => {
          const picked = new Set(line.planPicked ?? [])
          for (const item of next.items) {
            if (offered.has(item.id)) continue
            offered.add(item.id)
            picked.add(item.id)
          }
          for (const u of untick) {
            if (unticked.has(u)) continue
            unticked.add(u)
            picked.delete(u)
          }
          return { ...line, plan: shown, planPicked: next.items.filter((i) => picked.has(i.id)).map((i) => i.id) }
        })
      },
    })
  }

  const send = async (text: string) => {
    const said = text.trim()
    if (!said || busy) return
    const mine: OpLine = { id: lineId("you"), who: "you", text: said, at: new Date().toISOString() }
    const before = lines
    setLines([...before, mine])
    setDraft("")
    setBusy(true)
    try {
      const reply = await askOperationBimby({ operationId: operation.id, thread: before, said })
      keep([...before, mine, reply])
      if (reply.plan) void polish(reply.id, reply.plan)
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  const undo = (line: OpLine) => {
    if (!line.undoLabel || peekUndoLabel() !== line.undoLabel) return
    if (!undoLastAction()) return
    keep(lines.map((l) => (l.id === line.id ? { ...l, undone: true } : l)))
  }

  const patch = (id: string, change: Partial<OpLine>) => patchLatest(id, (l) => ({ ...l, ...change }))

  const fileplan = (line: OpLine) => {
    if (!line.plan || line.planState) return
    const { wrote, undoLabel } = applyPlanPaste(operation.id, line.plan, new Set(line.planPicked ?? []))
    patch(line.id, { planState: "filed", wrote: wrote.length ? wrote : ["Nothing new to file."], ...(undoLabel ? { undoLabel } : {}) })
  }

  const open = world ? world.todos.filter((t) => !t.done).length : 0
  const latestUndo = [...lines].reverse().find((l) => l.undoLabel && !l.undone)?.id

  return (
    <div className="ops-deck opb-deck">
      <div className="ops-deck-head">
        BIMBY
        <span className="ops-deck-tools">
          <span className="opb-count" title="What the BIMBY can read">
            {world ? `${world.todos.length} to-dos (${open} open) · ${world.phases.length} phases · ${world.parts.length} parts · ${world.work.length} sittings` : ""}
          </span>
          {lines.length ? (
            <button type="button" className="ops-keycap opb-small" data-no95="" onClick={() => keep([])}>
              Clear
            </button>
          ) : null}
        </span>
      </div>

      <div className="opb-screen" ref={screenRef} aria-live="polite">
        {!lines.length && world ? (
          <div className="opb-hello">
            <p>
              I know {world.title}: every to-do, phase, part and sitting. Ask where things stand, or tell me what you finished or worked on and I will mark it. A pasted work log is filed as time blocks. A pasted plan stays a card until you file it.
            </p>
            <div className="opb-choices">
              {starterLines(world).map((q) => (
                <button key={q} type="button" className="ops-keycap opb-small" data-no95="" onClick={() => void send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {lines.map((line) =>
          line.who === "you" ? (
            <p key={line.id} className="opb-line is-you">
              <span className="opb-who">You</span>
              {line.text}
            </p>
          ) : (
            <div key={line.id} className={`opb-line is-bimby${line.undone ? " is-undone" : ""}`}>
              <span className="opb-who">BIMBY</span>
              <p className="opb-text">{line.text}</p>
              {line.plan ? (
                <PlanPasteCard
                  plan={line.plan}
                  picked={line.planPicked ?? []}
                  state={line.planState}
                  busy={busy}
                  onPick={(ids) => patch(line.id, { planPicked: ids })}
                  onFile={() => fileplan(line)}
                  onDismiss={() => patch(line.id, { planState: "dismissed" })}
                />
              ) : null}
              {line.wrote?.length ? (
                <div className="opb-wrote" aria-label={line.undone ? "Undone" : "Written"}>
                  <span className="opb-wrote-head">{line.undone ? "Undone" : "Written"}</span>
                  {line.wrote.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </div>
              ) : null}
              {line.choices?.length && line.id === lines.at(-1)?.id ? (
                <div className="opb-choices">
                  {line.choices.map((c) => (
                    <button key={c.text} type="button" className="ops-keycap opb-small" data-no95="" disabled={busy} onClick={() => void send(c.text)}>
                      {c.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="opb-foot">
                {line.undoLabel && !line.undone ? (
                  <button
                    type="button"
                    className="ops-keycap opb-small"
                    data-no95=""
                    disabled={line.id !== latestUndo || peekUndoLabel() !== line.undoLabel}
                    title={line.id !== latestUndo || peekUndoLabel() !== line.undoLabel ? "Other changes came after this one. Use Undo in the app." : "Take back everything this turn wrote"}
                    onClick={() => undo(line)}
                  >
                    Undo
                  </button>
                ) : null}
                <button type="button" className="opb-trace-key" data-no95="" aria-expanded={traceOpen === line.id} onClick={() => setTraceOpen(traceOpen === line.id ? null : line.id)}>
                  {line.by === "model" ? (line.model ?? "model") : "code"}
                  {typeof line.ms === "number" ? ` · ${(line.ms / 1000).toFixed(1)}s` : ""}
                  {" · Trace"}
                </button>
              </div>
              {traceOpen === line.id ? (
                <div className="opb-trace">
                  <p>{line.thought || "No thought kept."}</p>
                  {line.cites?.map((ref) => (
                    <p key={ref}>
                      [{ref}] {byRef.get(ref) ?? "no longer there"}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ),
        )}
        {busy ? (
          <p className="opb-line is-wait">
            {(lines.at(-1)?.who === "you" && lines.at(-1)!.text.length > 400) ? "Reading the paste…" : `Reading ${world?.todos.length ?? 0} to-dos…`}
          </p>
        ) : null}
      </div>

      <form
        className="opb-ask"
        onSubmit={(event) => {
          event.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          ref={inputRef}
          className="ops-input opb-input"
          rows={2}
          value={draft}
          placeholder="Ask, tell it what you did, or paste a whole plan…"
          aria-label="Message the Operation BIMBY"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(draft)
            }
          }}
        />
        <button type="submit" className="ops-keycap is-primary" data-no95="" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
    </div>
  )
}

/** Ref → a short line, for the Trace. */
function refTitles(w: OpWorld | null): Map<string, string> {
  const m = new Map<string, string>()
  if (!w) return m
  for (const t of w.todos) m.set(t.ref, `${t.done ? "done" : "open"} · ${t.title}`)
  for (const p of w.phases) m.set(p.ref, `phase · ${p.title} (${p.state})`)
  for (const p of w.parts) m.set(p.ref, `part · ${p.title}, reached ${p.current || "nothing"}`)
  for (const x of w.work) m.set(x.ref, `sitting · ${x.date}, ${x.minutes} min`)
  for (const n of w.notes) m.set(n.ref, `note · ${n.date}: ${n.text.slice(0, 80)}`)
  return m
}
