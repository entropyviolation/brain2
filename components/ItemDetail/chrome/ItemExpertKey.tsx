/**
 * components/ItemDetail/chrome/ItemExpertKey.tsx — The Item Expert BIMBY: a key and its chat panel
 *
 * A word key in the window-key row (popup) or the fascia (page). It opens a
 * chat with a BIMBY that knows this one item: every attribute, note, resource,
 * link and history line (`lib/item-expert-bimby/`). On a person with a saved
 * number, a question about texts also reads that person's texts. Each answer shows the facts
 * it used as source chips, and a Trace with the model's thought. The expert
 * writes only what the person ticks on a proposal card: a dated note, new or
 * finished steps, an attribute, a list or tag to add or take off, a folder to
 * watch, or a link to another item,
 * made new when you name someone or something that is not in the vault yet
 * (`lib/item-expert-bimby/apply.ts`).
 * The thread syncs through the hub on open, after each turn, and every 20 s
 * while open, so the Mac app and the iPhone app show the same chat.
 *
 * The panel is portaled into the item window (`.id95-dialog`, else `.id95`) so it
 * sits inside the dialog's focus lock and over the tabs, not over the page.
 */
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { starterQuestions, type ExpertLine } from "@/lib/item-expert-bimby/ask"
import { asksAboutTexts, personTextHandles } from "@/lib/item-expert-bimby/text-tools"
import type { ItemFact } from "@/lib/item-expert-bimby/facts"
import { applyProposals } from "@/lib/item-expert-bimby/apply"
import { folderBridge } from "@/lib/item-expert-bimby/folder-watch"
import { proposalLine, type ExpertProposal } from "@/lib/item-expert-bimby/propose"
import { askItemExpert, clearThread, liveFacts, loadThread, saveThread, syncThread } from "@/lib/item-expert-bimby/run"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { cn } from "@/lib/utils"
import { KeycapClose } from "@/components/keycap-close"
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
  const [busyNote, setBusyNote] = useState("Reading…")
  const [traceOpen, setTraceOpen] = useState<number | null>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const title = itemTitle(task) || "this item"
  // Read the facts from the draft, so unsaved edits count too.
  const facts = useMemo<ItemFact[]>(() => liveFacts(task), [task])
  const byId = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts])
  const starters = useMemo(() => starterQuestions(facts), [facts])
  const busyRef = useRef(false)
  busyRef.current = busy

  // One thread on every device: take the hub's merge on open and every 20 s while open.
  useEffect(() => {
    let live = true
    const pull = () => {
      if (busyRef.current) return
      void syncThread(task.id).then((t) => {
        if (live && t && !busyRef.current) setLines(t.lines)
      })
    }
    pull()
    const every = window.setInterval(pull, 20_000)
    return () => {
      live = false
      window.clearInterval(every)
    }
  }, [task.id])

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
    setBusyNote(asksAboutTexts(said) && personTextHandles(task).length ? "Reading their texts…" : `Reading ${facts.length} facts…`)
    setBusy(true)
    const reply = await askItemExpert({ item: task, thread: before, said, facts })
    const next = [...withMine, reply]
    setLines(next)
    saveThread(task.id, next)
    setBusy(false)
    inputRef.current?.focus()
    void syncThread(task.id)
  }

  /** Apply the ticked proposals on line `i`; the rest are dismissed. */
  const decide = (i: number, picks: ExpertProposal[] | null, opts: { backfill?: boolean; penId?: string } = {}) => {
    const line = lines[i]
    if (!line?.proposals) return
    const result = picks?.length ? applyProposals(task.id, picks, opts) : { ok: true, message: "Dismissed." }
    if (!result.ok) return result.message
    const chosen = new Map((picks ?? []).map((p) => [p.id, p]))
    const now = new Date().toISOString()
    const nextLine: ExpertLine = {
      ...line,
      editedAt: now,
      proposals: line.proposals.map((p) => (p.state && p.state !== "open" ? p : chosen.has(p.id) ? { ...chosen.get(p.id)!, state: "applied" as const } : { ...p, state: "dismissed" as const })),
      thought: [line.thought, result.message].filter(Boolean).join(" "),
    }
    const next = lines.map((l, j) => (j === i ? nextLine : l))
    setLines(next)
    saveThread(task.id, next)
    void syncThread(task.id)
    return result.message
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
              clearThread(task.id)
              void syncThread(task.id)
            }}
          >
            Clear
          </button>
        ) : null}
        <KeycapClose className="id-expert-close" label="Close the Item Expert" onClick={onClose} />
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
              {line.proposals?.length ? <ProposalCard key={`p-${line.id ?? i}`} proposals={line.proposals} onDecide={(picks, opts) => decide(i, picks, opts)} /> : null}
              {line.cites?.length ? (
                <div className="id-expert-cites" aria-label="Sources">
                  {line.cites.map((id) => {
                    const f = byId.get(id) ?? line.sources?.find((s) => s.id === id)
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
                    const f = byId.get(id) ?? line.sources?.find((s) => s.id === id)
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
        {busy ? <p className="id-expert-line is-wait">{busyNote}</p> : null}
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

/**
 * What the expert offers to write: each line ticked by default, note and step
 * words editable, a folder with its pen and how far back to count. Apply writes
 * the ticked ones in one undo step; Dismiss writes nothing. Once decided, the
 * card shows what was written and what was not.
 */
function ProposalCard({
  proposals,
  onDecide,
}: {
  proposals: ExpertProposal[]
  onDecide: (picks: ExpertProposal[] | null, opts: { backfill?: boolean; penId?: string }) => string | undefined
}) {
  const open = proposals.filter((p) => !p.state || p.state === "open")
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(open.filter((p) => !p.unsure).map((p) => p.id)))
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [ons, setOns] = useState<Record<string, string>>({})
  const [backfill, setBackfill] = useState(false)
  const pens = useTimeTrackingStore((s) => s.scopes.find((sc) => sc.id === "activity")?.pens ?? [])
  const [penId, setPenId] = useState(() => pens.find((p) => /\b(work|design|project|making|studio)\b/i.test(p.name))?.id ?? "")
  const [said, setSaid] = useState("")
  const hasFolder = open.some((p) => p.kind === "watch_folder")
  const mac = !!folderBridge()

  if (!open.length) {
    return (
      <div className="id-expert-proposals is-done" aria-label="What the expert wrote">
        {proposals.map((p) => (
          <p key={p.id} className={cn("id-expert-proposal-done", p.state === "applied" ? "is-applied" : "is-dismissed")}>
            {p.state === "applied" ? "Written" : "Not written"}: {proposalLine(p)}
          </p>
        ))}
      </div>
    )
  }

  const pick = () =>
    open
      .filter((p) => ticked.has(p.id))
      .map((p) => ({ ...p, ...(texts[p.id] != null ? { text: texts[p.id]! } : {}), ...(ons[p.id] != null ? { on: ons[p.id] || undefined } : {}) }))

  return (
    <div className="id-expert-proposals" aria-label="Changes the expert offers">
      <span className="id-expert-proposals-head">File on the item</span>
      {open.map((p) => (
        <div key={p.id} className="id-expert-proposal">
          <label className="id-expert-proposal-row">
            <input
              type="checkbox"
              checked={ticked.has(p.id)}
              onChange={(event) => {
                const next = new Set(ticked)
                if (event.target.checked) next.add(p.id)
                else next.delete(p.id)
                setTicked(next)
              }}
            />
            <span>{proposalLine(p)}</span>
          </label>
          {p.why?.map((w) => (
            <p key={w} className="id-expert-proposal-note is-under">
              {w}
            </p>
          ))}
          {p.kind === "note" || p.kind === "seen" ? (
            <>
              {p.kind === "note" ? (
                <textarea className="id-expert-proposal-text" rows={3} value={texts[p.id] ?? p.text} onChange={(event) => setTexts({ ...texts, [p.id]: event.target.value })} />
              ) : (
                <input className="id-expert-proposal-text" value={texts[p.id] ?? p.text} onChange={(event) => setTexts({ ...texts, [p.id]: event.target.value })} aria-label="What happened" />
              )}
              {p.kind === "seen" || p.on || p.onWhy?.length ? (
                <div className="id-expert-proposal-when">
                  <label className="id-expert-proposal-row">
                    <span>{p.kind === "seen" ? "Saw them on" : "Happened on"}</span>
                    <input type="date" value={ons[p.id] ?? p.on ?? ""} onChange={(event) => setOns({ ...ons, [p.id]: event.target.value })} />
                    {p.loose ? <span className="id-expert-proposal-by">month only — the 1st until you set the day</span> : null}
                    {p.onBy && !p.loose ? <span className="id-expert-proposal-by">{p.onBy === "said" ? "from your words" : p.onBy === "data" ? "from your data" : "model's pick"}</span> : null}
                  </label>
                  {p.onWhy?.map((w) => (
                    <p key={w} className="id-expert-proposal-note">
                      {w}
                    </p>
                  ))}
                </div>
              ) : null}
            </>
          ) : p.kind === "add_step" || p.kind === "link" || p.kind === "fact" ? (
            <input className="id-expert-proposal-text" value={texts[p.id] ?? p.text} onChange={(event) => setTexts({ ...texts, [p.id]: event.target.value })} aria-label={p.kind === "link" ? "Name of the other item" : p.kind === "fact" ? "Standing note" : "Step"} />
          ) : null}
        </div>
      ))}
      {hasFolder ? (
        <div className="id-expert-proposal-folder">
          <label>
            Pen{" "}
            <select value={penId} onChange={(event) => setPenId(event.target.value)}>
              <option value="">No Tracking block, time log only</option>
              {pens.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="id-expert-proposal-row">
            <input type="checkbox" checked={backfill} onChange={(event) => setBackfill(event.target.checked)} />
            <span>Also count saves from the last 30 days</span>
          </label>
          {!mac ? <p className="id-expert-proposal-note">Folders are read by the Mac app. It starts counting the next time it is open.</p> : null}
        </div>
      ) : null}
      <div className="id-expert-proposal-keys">
        <button
          type="button"
          className="id-expert-small-key"
          data-no95=""
          disabled={!ticked.size}
          onClick={() => setSaid(onDecide(pick(), { backfill, penId: penId || undefined }) ?? "")}
        >
          Apply
        </button>
        <button type="button" className="id-expert-small-key" data-no95="" onClick={() => setSaid(onDecide(null, {}) ?? "")}>
          Dismiss
        </button>
        {said ? <span className="id-expert-proposal-said">{said}</span> : null}
      </div>
    </div>
  )
}
