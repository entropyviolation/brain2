/**
 * components/ItemDetail/chrome/ItemExpertKey.tsx — The Item Expert BIMBY: a key and its chat panel
 *
 * A word key in the window-key row (popup) or the fascia (page). It opens a
 * chat with a BIMBY that knows this one item: every attribute, note, resource,
 * link and history line (`lib/item-expert-bimby/`). Each answer shows the facts
 * it used as source chips, and a Trace with the model's thought. Read only:
 * the expert never writes to the item.
 *
 * The panel is portaled into the item window (`.id95-dialog`, else `.id95`) so it
 * sits inside the dialog's focus lock and over the tabs, not over the page.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { starterQuestions, type ExpertLine } from "@/lib/item-expert-bimby/ask"
import type { ItemFact } from "@/lib/item-expert-bimby/facts"
import { askItemExpert, liveFacts, loadThread, saveThread } from "@/lib/item-expert-bimby/run"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { cn } from "@/lib/utils"
import "./item-expert.css"

export function ItemExpertKey({ task, className }: { task: Task; className?: string }) {
  const [open, setOpen] = useState(false)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const keyRef = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    const el = keyRef.current
    setHost((el?.closest(".id95-dialog") ?? el?.closest(".id95")) as HTMLElement | null)
  }, [])

  // A different item closes the panel; its own thread loads on the next open.
  useEffect(() => setOpen(false), [task.id])

  return (
    <>
      <button
        ref={keyRef}
        type="button"
        className={cn("id-expert-key", open && "is-on", className)}
        data-no95=""
        aria-pressed={open}
        aria-label="Ask the Item Expert"
        title="Ask the Item Expert: a BIMBY that knows everything about this item"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        <span className="id-expert-lamp" aria-hidden />
        <span className="id-expert-word">Expert</span>
      </button>
      {open && host ? createPortal(<ItemExpertPanel task={task} onClose={close} />, host) : null}
    </>
  )
}

function ItemExpertPanel({ task, onClose }: { task: Task; onClose: () => void }) {
  const [lines, setLines] = useState<ExpertLine[]>(() => loadThread(task.id))
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [traceOpen, setTraceOpen] = useState<number | null>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const title = itemTitle(task) || "this item"
  // Read the facts from the draft, so unsaved edits count too.
  const facts = useMemo<ItemFact[]>(() => liveFacts(task), [task])
  const byId = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts])
  const starters = useMemo(() => starterQuestions(facts), [facts])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])
  // Esc closes this panel, not the item window. The dialog hears Esc on the document in the capture
  // phase, so the panel listens one step earlier, on the window.
  useEffect(() => {
    const onEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener("keydown", onEsc, true)
    return () => window.removeEventListener("keydown", onEsc, true)
  }, [onClose])
  useEffect(() => {
    const el = screenRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, busy])

  const send = async (text: string) => {
    const said = text.trim()
    if (!said || busy) return
    const mine: ExpertLine = { who: "you", text: said, at: new Date().toISOString() }
    const before = lines
    const withMine = [...before, mine]
    setLines(withMine)
    setDraft("")
    setBusy(true)
    const reply = await askItemExpert({ item: task, thread: before, said, facts })
    const next = [...withMine, reply]
    setLines(next)
    saveThread(task.id, next)
    setBusy(false)
    inputRef.current?.focus()
  }

  return (
    <section
      className="id-expert-panel"
      role="dialog"
      aria-label={`Item Expert for ${title}`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <header className="id-expert-head">
        <span className="id-expert-plate">Item Expert</span>
        <span className="id-expert-count" title="Facts the expert can read">
          {facts.length} facts
        </span>
        <span className="id-expert-spacer" />
        {lines.length ? (
          <button
            type="button"
            className="id-expert-small-key"
            data-no95=""
            onClick={() => {
              setLines([])
              saveThread(task.id, [])
            }}
          >
            Clear
          </button>
        ) : null}
        <button type="button" className="id-expert-small-key" data-no95="" aria-label="Close the Item Expert" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="id-expert-screen" ref={screenRef} aria-live="polite">
        {!lines.length ? (
          <div className="id-expert-hello">
            <p>
              I know {title}: its {summary(facts)}. Ask me anything about it.
            </p>
            <div className="id-expert-starters">
              {starters.map((q) => (
                <button key={q} type="button" className="id-expert-starter" data-no95="" onClick={() => void send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {lines.map((line, i) =>
          line.who === "you" ? (
            <p key={i} className="id-expert-line is-you">
              <span className="id-expert-who">You</span>
              {line.text}
            </p>
          ) : (
            <div key={i} className="id-expert-line is-expert">
              <span className="id-expert-who">Expert</span>
              <p className="id-expert-text">{line.text}</p>
              {line.cites?.length ? (
                <div className="id-expert-cites" aria-label="Sources">
                  {line.cites.map((id) => {
                    const f = byId.get(id)
                    return (
                      <span key={id} className="id-expert-cite" title={f ? `${f.section} · ${f.label}: ${f.text}` : id}>
                        <b>{id}</b> {f ? f.label : "gone"}
                      </span>
                    )
                  })}
                </div>
              ) : null}
              <button
                type="button"
                className="id-expert-trace-key"
                data-no95=""
                aria-expanded={traceOpen === i}
                onClick={() => setTraceOpen(traceOpen === i ? null : i)}
              >
                {line.by === "model" ? (line.model ?? "model") : "code"}
                {typeof line.ms === "number" ? ` · ${(line.ms / 1000).toFixed(1)}s` : ""}
                {" · Trace"}
              </button>
              {traceOpen === i ? (
                <div className="id-expert-trace">
                  {line.thought ? <p>{line.thought}</p> : <p>No thought kept.</p>}
                  {line.cites?.map((id) => {
                    const f = byId.get(id)
                    return f ? (
                      <p key={id} className="id-expert-trace-fact">
                        [{id}] {f.section} · {f.label}: {f.text}
                      </p>
                    ) : null
                  })}
                </div>
              ) : null}
            </div>
          ),
        )}
        {busy ? <p className="id-expert-line is-wait">Reading {facts.length} facts…</p> : null}
      </div>

      <form
        className="id-expert-ask"
        onSubmit={(event) => {
          event.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          ref={inputRef}
          className="id-expert-input"
          rows={2}
          value={draft}
          placeholder={`Ask about ${title}…`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(draft)
            }
          }}
        />
        <button type="submit" className="id-expert-send" data-no95="" disabled={busy || !draft.trim()}>
          Ask
        </button>
      </form>
    </section>
  )
}

/** "4 attributes, 3 notes and 2 links", from the sections that have something. */
function summary(facts: readonly ItemFact[]): string {
  const n = (s: ItemFact["section"]) => facts.filter((f) => f.section === s && f.text !== "(empty)").length
  const parts = [
    [n("Attributes"), "attribute"],
    [n("Notes"), "note"],
    [n("Resources"), "resource"],
    [n("Links"), "link"],
    [n("History"), "history line"],
  ]
    .filter(([c]) => (c as number) > 0)
    .map(([c, w]) => `${c} ${w}${c === 1 ? "" : "s"}`)
  if (!parts.length) return "title and lists"
  if (parts.length === 1) return parts[0]!
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
}
