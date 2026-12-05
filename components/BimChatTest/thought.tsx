/**
 * components/BimChatTest/thought.tsx — The thought strip, the evidence fold and the Thought sheet on the test page
 *
 * The same two clicks as BIM chat: a reply's route chip is a key that opens a strip (each stage as a lamp,
 * the model calls, what was written), and **open full thought ⇱** opens the whole turn (`ThoughtPopup`). A
 * then reply reads its Trace from this device; a rerun has no Trace object here, so `rerunTrace` rebuilds
 * one from the steps the sealed worker saved. Evidence folds the same way too: rows as node bullets, a ◎
 * key on a row that names an item, and **view evidence and thought ⇱**.
 *
 * `onGraph` is the page's own: the test page has no BIM key, so it asks the app to open GRAPH (`requestBimGraph`).
 */
"use client"

import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { getTrace } from "@/lib/agents/trace-store"
import type { Trace } from "@/lib/agents/trace"
import { useSecretsShown, maskSecrets } from "@/lib/secrets-store"
import { itemTitle } from "@/lib/item-utils"
import { nameIndex, namedIn } from "@/lib/memory-graph/build"
import { useTaskStore } from "@/lib/task-store"
import { ThoughtPopup } from "@/components/Bim/thought-popup"
import type { BimLine } from "@/lib/ingest/bim-chat"

export type ThoughtLineProps = {
  id: string
  at: string
  /** Your line, the turn's input. */
  said: string
  reply: string
  route?: string
  readAs?: string
  evidence?: string[]
  /** A Trace kept on this device (a reply then). */
  traceId?: string
  /** A rebuilt Trace (a rerun), when there is no `traceId`. */
  trace?: Trace
  /** For the strip when only steps are known. */
  calls?: number
  steps?: number
  wrote?: string[]
  onGraph: (itemId: string | null) => void
}

/**
 * The route chip, the strip it opens, the evidence fold, and the Thought sheet. The sheet is the console's own
 * component, so the lamps, the prompt and output blocks and the evidence read the same on both pages.
 */
export function ThoughtLine({ id, at, said, reply, route, readAs, evidence, traceId, trace: given, calls, steps, wrote, onGraph }: ThoughtLineProps) {
  const [strip, setStrip] = useState(false)
  const [sheet, setSheet] = useState(false)
  const shown = useSecretsShown("chat")
  // As in BIM chat, the Trace is read only once the strip or the sheet is open: a long stream stays cheap.
  const trace = useMemo(
    () => (strip || sheet ? (given ? maskSecrets(given, shown) : traceId ? maskSecrets(getTrace(traceId), shown) : undefined) : undefined),
    [given, traceId, shown, strip, sheet],
  )
  const stages = trace ? trace.events.filter((e) => !e.parent || !trace.events.some((p) => p.id === e.parent)) : []
  const line: BimLine = {
    id,
    at,
    who: "bim",
    text: reply,
    ...(route ? { route } : {}),
    ...(readAs ? { readAs } : {}),
    ...(evidence?.length ? { evidence } : {}),
    ...(traceId ? { traceId } : {}),
  }
  const modelCalls = trace?.cost.calls ?? calls ?? 0
  const stepCount = trace?.events.length ?? steps ?? 0
  const written = trace?.result.wrote ?? wrote ?? []

  return (
    <>
      {route || traceId || given ? (
        <button type="button" data-no95 className="bct-route bct-route-key" aria-expanded={strip} title="How BIM got here: the stages it went through, in order" onClick={() => setStrip((v) => !v)}>
          <span aria-hidden="true">{strip ? "▾" : "▸"}</span> {route ?? "thought"}
        </button>
      ) : null}
      {strip ? (
        <div className="bct-thought-strip">
          {stages.length ? (
            <ol aria-label="Stages in order">
              {stages.map((e, i) => (
                <li key={e.id ?? i} className={`is-${e.status}`} title={e.note ?? e.status}>
                  <i aria-hidden="true" />
                  {e.actor}
                </li>
              ))}
            </ol>
          ) : (
            <p>{traceId && !trace ? "Trace no longer on this device." : "No trace kept for this line."}</p>
          )}
          {trace || calls || steps ? (
            <p className="bct-thought-cost">
              {modelCalls ? `${modelCalls} model call${modelCalls === 1 ? "" : "s"}` : "code only"} · {stepCount} steps ·{" "}
              {written.length ? `wrote ${written.join(", ")}` : "wrote nothing"}
            </p>
          ) : null}
          <div className="bct-thought-keys">
            <button type="button" data-no95 title="Open the whole turn: what you said, the route, the prompts and what was written" onClick={() => setSheet(true)}>
              open full thought ⇱
            </button>
            <button type="button" data-no95 title="Open BIM's memory graph, centered here, in the app" onClick={() => onGraph(null)}>
              graph ⇱
            </button>
          </div>
        </div>
      ) : null}
      {evidence?.length ? <EvidenceFold rows={evidence} onThought={() => setSheet(true)} onGraph={onGraph} /> : null}
      {sheet ? (
        // A line sits in a `content-visibility` pair, which would make a fixed sheet sit inside it: portal to the
        // page root, where the ink and the faces are set (not `body`, which inherits neither).
        createPortal(
          <div className="bct-thought-wrap">
            <ThoughtPopup line={line} said={said} trace={trace} onClose={() => setSheet(false)} />
          </div>,
          document.querySelector(".bct") ?? document.body,
        )
      ) : null}
    </>
  )
}

/**
 * The rows an answer read. A row that names an item gets a ◎ key that opens GRAPH on it (names are matched
 * only while the fold is open); the fold's last key opens the Thought sheet with the evidence in it.
 */
function EvidenceFold({ rows, onThought, onGraph }: { rows: string[]; onThought: () => void; onGraph: (itemId: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const tasks = useTaskStore((s) => (open ? s.tasks : null))
  const index = useMemo(() => (tasks ? nameIndex(tasks) : []), [tasks])
  return (
    <details className="bct-ev" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        evidence · {rows.length} row{rows.length === 1 ? "" : "s"}
      </summary>
      <ul>
        {rows.map((row, i) => {
          const named = open ? namedIn(row, index, 2) : []
          return (
            <li key={i}>
              <span>{row}</span>
              {named.map((id) => (
                <button key={id} type="button" data-no95 className="bct-ev-node" title="Walk this in the graph" onClick={() => onGraph(id)}>
                  ◎ {itemTitle(tasks?.find((t) => t.id === id)) || "item"}
                </button>
              ))}
            </li>
          )
        })}
      </ul>
      <button type="button" data-no95 className="bct-ev-all" title="Open the evidence and the whole thought" onClick={onThought}>
        view evidence and thought ⇱
      </button>
    </details>
  )
}
