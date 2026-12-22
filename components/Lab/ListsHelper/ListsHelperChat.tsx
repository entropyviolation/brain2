/**
 * components/Lab/ListsHelper/ListsHelperChat.tsx — The Lists BIMBY's chat, shared by the lab and the Lists dialog
 *
 * Plans show counts, real rows and warnings before anything is written; a duplicate shows its items side by side.
 * The engine is `lib/lists-helper/`; this file only draws it and calls `step`.
 *
 * _2026-12-01:_ many saved chats. Each chat has a home list (`history.ts`); the WORKING IN picker moves to that
 * list's own chat, CHAT picks among saved ones, NEW starts a fresh one. A line handed in (`queued`) runs once in a
 * new chat. `onMinimize` adds the minimize key; the window host keeps this mounted while it waits on the dock.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowUp, Minus, Plus } from "lucide-react"
import { KeycapClose } from "@/components/keycap-close"
import { bimbyTurnRow } from "@/lib/agents/bimby-misses"
import { archive } from "@/lib/bim-flow/archive"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { isCloudModel } from "@/lib/bim-flow/cloud"
import { embedScores, ollamaCall } from "@/lib/bim-flow/ollama"
import { booksFromAsk } from "@/lib/lists-helper/books"
import { readJournal, writeJournal } from "@/lib/lists-helper/guard"
import { chatTitle, latestChatFor, loadChat, loadChats, newChatId, removeChat, saveChat, type ChatMeta, type Turn } from "@/lib/lists-helper/history"
import { listLabel, pickableLists } from "@/lib/lists-helper/membership"
import { browserPort } from "@/lib/lists-helper/port"
import { newSession, step, type Choice, type Reply, type Session } from "@/lib/lists-helper/session"
import { SOFT_TIMEOUT_MS, softParse, type SoftRead } from "@/lib/lists-helper/soft-parse"
import { taughtForm, teach, unteach } from "@/lib/lists-helper/taught"
import { helpWording } from "@/lib/lists-helper/tool-forms"
import { TOOLS } from "@/lib/lists-helper/tools"
import { useTaskStore } from "@/lib/task-store"
import "@/components/Bim/bim-ink.css"
import "@/components/Bim/console/bim-console.css"
import "./lists-helper-lab.css"

const GREETING: Turn = {
  id: 0,
  who: "helper",
  replies: [{ kind: "say", text: "Hi, I'm the Lists BIMBY. I find duplicates, make bulk list and item changes, and add prebuilt features like a semantic search bar or a hide button to a list's view, one plan at a time. Try one of these.", choices: [
    { label: "Find duplicates", text: "help me find and merge duplicate items" },
    { label: "What can you do?", text: "help" },
  ] }],
}

/** Sentences to start from, as quick keys under the box. They send at once; none writes without a plan. */
const QUICK = [
  { label: "duplicates", text: "help me find and merge duplicate items" },
  { label: "help", text: "help" },
  { label: "undo", text: "undo" },
] as const

/** Plans over this many items show the progress bar while they are written. */
const BAR_ABOVE = 25

/**
 * Read a line code missed. Only this person's own machines are asked: a cloud rung is left out, so a phone with no
 * Mac gets the closest guess by words. Null when even that fails, and the plain reply stands.
 */
async function readSoft(line: string, listId: string | undefined): Promise<SoftRead | null> {
  try {
    const port = browserPort()
    const ctx = { listId, now: port.now() }
    const taught = taughtForm(line)
    if (taught) return await softParse(port.world(), line, ctx, { model: null, taught })
    const signal = AbortSignal.timeout(SOFT_TIMEOUT_MS)
    const crew = await chatCrew()
    const ladder = (crew?.extract ?? []).filter((m) => !isCloudModel(m))
    const model = ladder.length ? { call: ollamaCall(ladder[0]!, signal), ladder } : null
    return await softParse(port.world(), line, ctx, { model, ...(model ? { embed: (q: string, texts: string[]) => embedScores(q, texts, signal) } : {}) })
  } catch {
    return null
  }
}

function clock(iso?: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

export type Phase = "read" | "plan" | "approve" | "apply" | "undo"

function phaseOf(session: Session, last?: Reply): Phase {
  if (session.pending) return "approve"
  if (session.review) return "plan"
  if (last?.kind === "result") return last.undoable ? "apply" : "undo"
  return "read"
}

function Keys({ choices, live, onPick }: { choices?: Choice[]; live: boolean; onPick: (text: string, fill?: boolean) => void }) {
  if (!choices?.length) return null
  return (
    <div className="bim-chips lh-keys">
      {choices.map((c) => (
        <span key={`${c.label}|${c.text}`} className="lh-keypair">
          <button type="button" data-no95 disabled={!live} className={`lh-key is-${c.tone ?? "plain"}${c.tone === "go" ? " is-primary" : ""}`} title={c.fill ? "Puts this in the box to change" : undefined} onClick={() => onPick(c.text, c.fill)}>
            {c.label}
          </button>
          {c.peek ? (
            <button type="button" data-no95 disabled={!live} className="lh-key is-mod lh-peek" title="See what is on this one before picking it" aria-label={`Details of ${c.label}`} onClick={() => onPick(c.peek!)}>
              Details
            </button>
          ) : null}
        </span>
      ))}
    </div>
  )
}

function ReplyView({ reply, live, onPick }: { reply: Reply; live: boolean; onPick: (text: string, fill?: boolean) => void }) {
  switch (reply.kind) {
    case "say":
      return (
        <div className="lh-say">
          <p>{reply.text}</p>
          <Keys choices={reply.choices} live={live} onPick={onPick} />
        </div>
      )
    case "answer":
      return (
        <div className="lh-say">
          <p>{reply.text}</p>
          {reply.rows?.length ? (
            <ul className="lh-rows">
              {reply.rows.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          ) : null}
          {reply.candidates?.length ? (
            <div className="bim-chips lh-cands">
              {reply.candidates.map((c) => (
                <span key={c.id} className="lh-keypair">
                  <button type="button" data-no95 disabled={!live} className="lh-cand" onClick={() => onPick(c.text)}>
                    <b>{c.label}</b>
                    <small>{[c.detail, c.id].filter(Boolean).join(" · ")}</small>
                  </button>
                  {c.peek ? (
                    <button type="button" data-no95 disabled={!live} className="lh-key is-mod lh-peek" title="See what is on this one before picking it" aria-label={`Details of ${c.label}`} onClick={() => onPick(c.peek!)}>
                      Details
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
          <Keys choices={reply.choices} live={live} onPick={onPick} />
        </div>
      )
    case "result":
      return (
        <div className="lh-result">
          <span className="lh-tick" aria-hidden="true">✓</span>
          <p>{reply.text}</p>
          {reply.undoable ? (
            <button type="button" data-no95 disabled={!live} className="lh-key is-mod" onClick={() => onPick("undo")}>
              Undo
            </button>
          ) : null}
        </div>
      )
    case "plan": {
      const p = reply.plan
      return (
        <article className="lh-plan" aria-label="Plan">
          <header>
            <span className="lh-badge">PLAN · nothing written yet</span>
            <h3>{p.title}</h3>
          </header>
          {p.summary.map((s, i) => (
            <p key={i} className="lh-sum">{s}</p>
          ))}
          <ul className="lh-impacts">
            {p.impacts.map((m, i) => (
              <li key={i}>
                <b>{m.count}</b>
                <span>{m.label}</span>
              </li>
            ))}
          </ul>
          {p.samples.length ? (
            <details open>
              <summary>{p.samples.length < p.total ? `First ${p.samples.length} of ${p.total}` : `All ${p.total}`}</summary>
              <ul className="lh-rows">
                {p.samples.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {p.warnings.length ? (
            <ul className="lh-warn">
              {p.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          ) : null}
          {p.oneTime ? <p className="lh-once">One time only. This is not a rule; it does not change anything later.</p> : null}
          <Keys choices={reply.choices} live={live} onPick={onPick} />
        </article>
      )
    }
    case "dup": {
      const { card } = reply
      return (
        <article className="lh-dup" aria-label="Possible duplicate">
          <header>
            <span className="lh-badge">DUPLICATE {card.index} OF {card.total}</span>
            <span className="lh-why">{card.group.why}</span>
          </header>
          <div className="lh-dup-items" style={{ gridTemplateColumns: `repeat(${Math.min(card.items.length, 3)}, minmax(0, 1fr))` }}>
            {card.items.map((it) => (
              <div key={it.id} className="lh-dup-item">
                <b>{it.title}</b>
                <small>{it.type} · added {it.created}</small>
                <small>{it.lists.length ? it.lists.join(", ") : "no list"}</small>
                <small>{it.filled} attribute {it.filled === 1 ? "value" : "values"}</small>
                <code title="Item id">{it.id}</code>
              </div>
            ))}
          </div>
          <p className="lh-once">Merging keeps every value from all of them in one item. You can undo it.</p>
          <Keys choices={reply.choices} live={live} onPick={onPick} />
        </article>
      )
    }
    case "trace":
      return (
        <details className="lh-trace" open>
          <summary>Thought process</summary>
          <ol>
            {reply.lines.map((l, i) => (
              <li key={i} className={`is-${l.step}`}>
                {l.text}
              </li>
            ))}
          </ol>
        </details>
      )
    case "help":
      return (
        <div className="lh-say">
          <p>I work from these tools. Anything that changes data shows a plan first.</p>
          <ul className="lh-rows">
            {TOOLS.map((t) => (
              <li key={t.name}>
                <b>{t.label}</b> — {t.does}
                {/* One wording from the tools' forms table (`tool-forms.ts`), so help and the parser agree. */}
                <span className="lh-try">Try: “{helpWording(t.name).split("\n")[0]}”</span>
              </li>
            ))}
          </ul>
        </div>
      )
  }
}

export interface ListsHelperChatProps {
  /** The list to start in: its latest chat opens, or a new one. Ignored when `chatId` is given. */
  initialListId?: string
  /** A controlled chat id (the window host). Without it the chat picks its own. */
  chatId?: string
  /** The home for a chat not saved yet. */
  home?: string
  /** Called to move to another chat (picker, NEW, WORKING IN). Without it the chat moves itself. */
  onChat?: (id: string, home: string | undefined) => void
  /** A line handed in from outside, run once in this chat as soon as it opens. */
  queued?: { chatId: string; line: string; from?: string }
  onQueuedTaken?: () => void
  onPhase?: (phase: Phase) => void
  example?: string
  onClose?: () => void
  onMinimize?: () => void
  /** Tells the host what to show on the dock: a short status. */
  onStatus?: (status: string) => void
}

export function ListsHelperChat(props: ListsHelperChatProps) {
  const [own, setOwn] = useState<{ id: string; home?: string }>(() => {
    const home = props.home ?? props.initialListId
    return { id: latestChatFor(home)?.id ?? newChatId(), home }
  })
  const id = props.chatId ?? own.id
  const home = props.chatId ? props.home : own.home
  const move = (next: string, nextHome: string | undefined) => (props.onChat ? props.onChat(next, nextHome) : setOwn({ id: next, home: nextHome }))
  return <ChatThread key={id} {...props} id={id} home={home} move={move} />
}

function ChatThread({ id, home, move, queued, onQueuedTaken, onPhase, example, onClose, onMinimize, onStatus }: ListsHelperChatProps & { id: string; home?: string; move: (id: string, home: string | undefined) => void }) {
  // Reopening a chat picks up where it left off. A plan that was waiting is not brought back.
  const [saved] = useState(() => loadChat(id))
  const [meta] = useState<ChatMeta>(() => ({ id, home: saved?.home ?? home, from: saved?.from ?? (queued?.chatId === id ? queued.from : undefined), created: saved?.created ?? new Date().toISOString() }))
  // A write that never finished (the window died mid-way) left its old values in the journal. Offer to put them back.
  const [cut] = useState(() => readJournal())
  const [session, setSession] = useState<Session>(() => {
    const earlier = (saved?.turns ?? []).flatMap((t) => (t.who === "you" && t.text ? [t.text] : []))
    const found = booksFromAsk(" ", earlier)
    return {
      ...newSession(),
      undo: [...(saved?.undo ?? []), ...(cut ? [{ label: cut.label, patches: cut.patches, rows: [], created: cut.created, tombstoned: [] }] : [])].slice(-5),
      listId: saved ? saved.listId : meta.home,
      ...(found ? { slate: { books: found.books, ...(found.listWords ? { listWords: found.listWords } : {}), ...(saved?.listId ? { listId: saved.listId } : {}) } } : {}),
    }
  })
  const [turns, setTurns] = useState<Turn[]>(() => {
    const base = saved?.turns ?? [GREETING]
    if (!cut) return base
    const n = base.reduce((m, t) => Math.max(m, t.id), 0) + 1
    return [...base, { id: n, who: "helper", replies: [{ kind: "say", text: `An earlier change ("${cut.label}") did not finish. ${cut.patches.length} items may be half-written. I kept their old values. Put them back, or keep what is there?`, choices: [{ label: "Put them back", text: "undo", tone: "go" }, { label: "Keep as is", text: "keep" }] }] }]
  })
  const [restored, setRestored] = useState(saved?.turns.length ?? 0)
  const [busy, setBusy] = useState<string | null>(null)
  const [text, setText] = useState("")
  const lists = useTaskStore((s) => s.lists)
  const folders = useTaskStore((s) => s.folders)
  const tail = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const seq = useRef((saved?.turns.reduce((m, t) => Math.max(m, t.id), 0) ?? 0) + 1)

  useEffect(() => {
    tail.current?.scrollIntoView({ block: "end" })
  }, [turns.length])

  // Names only: a light world (no tasks needed for labels), so the picker does not re-sort on every item edit.
  const named = useMemo(() => ({ tasks: [], lists, types: [], folders }), [lists, folders])
  const focusName = useMemo(() => (session.listId && lists.some((l) => l.id === session.listId) ? listLabel(named, session.listId) : undefined), [named, lists, session.listId])
  const last = turns[turns.length - 1]
  const phase = phaseOf(session, last?.replies?.[last.replies.length - 1])
  useEffect(() => onPhase?.(phase), [phase, onPhase])
  useEffect(() => writeJournal(null), [])
  // An untouched new chat is not saved, so opening and leaving does not pile up empty chats.
  const touched = turns.some((t) => t.who === "you")
  useEffect(() => {
    if (touched) saveChat(meta, turns, session)
  }, [touched, meta, turns, session])
  useEffect(() => { if (example !== undefined) setText(example) }, [example])
  useEffect(() => onStatus?.(busy ? `${busy}…` : session.pending ? "plan waiting" : session.review ? "duplicates waiting" : ""), [busy, session.pending, session.review, onStatus])
  const pickable = useMemo(() => pickableLists(named).sort((a, b) => a.name.localeCompare(b.name)), [named])
  // Saved chats for the picker: this list's first, then the others by list. Read again after each save.
  const chats = useMemo(() => loadChats(), [turns.length, id]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = chats.filter((c) => (c.home ?? "") === (meta.home ?? "") && c.id !== id)
  const others = chats.filter((c) => (c.home ?? "") !== (meta.home ?? ""))
  const homeName = (h?: string) => (h ? (lists.some((l) => l.id === h) ? listLabel(named, h) : "a list that is gone") : "No list")

  const run = async (line: string, working: string | null, lineTurn: number) => {
    let out: ReturnType<typeof step>
    let soft: SoftRead | null = null
    let miss: string | undefined
    try {
      out = step(session, line, browserPort())
      // Code found no shape. Nothing was written, so the same line can be read again from the same session.
      if (out.read === "none") {
        miss = out.read
        setBusy("Reading it again")
        soft = await readSoft(line, session.listId)
        if (soft) out = step(session, line, browserPort(), soft)
        setBusy(null)
      }
    } catch (error) {
      setBusy(null)
      out = { session, replies: [{ kind: "say", text: `Something went wrong and I stopped: ${error instanceof Error ? error.message : String(error)}. Check the item before trying again.` }] }
    }
    // One row per new request, so the miss rate can be counted (`npm run bimby:misses`). No words of the line.
    // `read` is what code made of it, so the miss rate stays comparable; `soft` is what the second reading made.
    const read = miss ?? out.read
    const second = miss ? (soft?.read ? (soft.read.intent.kind === "tool" ? soft.read.tool : "ask") : "none") : undefined
    if (read) archive("bimby-turn", bimbyTurnRow("lists-helper", id, lineTurn, read, session.listId, new Date(), second))
    if (out.verdict) out.verdict.ok ? teach(out.verdict.line, out.verdict.tool, out.verdict.form) : unteach(out.verdict.line)
    setSession(out.session)
    setTurns((t) => [...t, { id: seq.current++, who: "helper", replies: out.replies, at: new Date().toISOString() }])
    if (working) setBusy(null)
  }

  const send = (raw: string) => {
    const line = raw.trim()
    if (!line || busy) return
    const lineTurn = seq.current++
    setTurns((t) => [...t, { id: lineTurn, who: "you", text: line, at: new Date().toISOString() }])
    setText("")
    // A big approved plan: paint the progress bar first, then write, so the window never looks frozen.
    const big = session.pending && session.pending.plan.total > BAR_ABOVE && /^(yes|y|yep|yeah|confirm|approve|apply|do it|go ahead|go|ok|okay|sure)\b/i.test(line)
    const working = big ? session.pending!.plan.working ?? "Working" : null
    if (working) {
      setBusy(working)
      requestAnimationFrame(() => setTimeout(() => void run(line, working, lineTurn), 0))
    } else void run(line, null, lineTurn)
  }

  // A key either sends its line or puts it in the box to finish by hand.
  const pick = (line: string, fill?: boolean) => {
    if (!fill) return send(line)
    setText(line)
    box.current?.focus()
  }

  // A line handed in from outside runs once, here, in its own new chat.
  const took = useRef(false)
  useEffect(() => {
    if (took.current || !queued || queued.chatId !== id) return
    took.current = true
    onQueuedTaken?.()
    send(queued.line)
  }, [queued, id]) // eslint-disable-line react-hooks/exhaustive-deps

  const startOver = () => {
    removeChat(id)
    seq.current = 1
    setRestored(0)
    setTurns([GREETING])
    setSession({ ...newSession(), listId: meta.home })
  }

  const empty = turns.length <= 1

  return (
    <section className="lh-chat bim-crt bim-ink" aria-label="Chat">
      <div className="bim-crt-top">
        <div className="bim-glass bim-crt-plate">
          <span className={`bim-lamp${busy ? "" : " is-idle"}`} aria-hidden="true" />
          BIMBY
        </div>
        <span className="bim-crt-name">Lists BIMBY · plans first, then writes</span>
        {onMinimize ? (
          <button data-no95 type="button" className="bim-crt-min lh-min" title="Minimize (keeps this chat; move through lists, then open it from the dock)" aria-label="Minimize Lists BIMBY" onClick={onMinimize}>
            <Minus aria-hidden="true" />
          </button>
        ) : null}
        {onClose ? <KeycapClose className="bim-crt-x" label="Close Lists BIMBY" onClick={onClose} /> : null}
      </div>

      <div className="bim-mode lh-focus">
        <label className="bim-mode-label" htmlFor="lh-list">WORKING IN</label>
        <select
          id="lh-list"
          value={session.listId ?? ""}
          title="Each list keeps its own chat"
          onChange={(e) => {
            const next = e.target.value || undefined
            if (next === meta.home) return
            move(latestChatFor(next)?.id ?? newChatId(), next)
          }}
        >
          <option value="">no list (name one in each request)</option>
          {session.listId && !pickable.some((l) => l.id === session.listId) ? <option value={session.listId}>{focusName ?? session.listId}</option> : null}
          {pickable.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <label className="bim-mode-label" htmlFor="lh-chat-pick">CHAT</label>
        <select id="lh-chat-pick" className="lh-chat-pick" value={id} onChange={(e) => { const c = chats.find((x) => x.id === e.target.value); if (c) move(c.id, c.home) }}>
          <option value={id}>{touched ? chatTitle({ turns, from: meta.from }) : "New chat"}</option>
          {mine.length ? (
            <optgroup label={`Also in ${homeName(meta.home)}`}>
              {mine.map((c) => (
                <option key={c.id} value={c.id}>{chatTitle(c)}</option>
              ))}
            </optgroup>
          ) : null}
          {others.length ? (
            <optgroup label="Other lists">
              {others.map((c) => (
                <option key={c.id} value={c.id}>{`${homeName(c.home)} · ${chatTitle(c)}`}</option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <button type="button" data-no95 className="lh-new" disabled={!!busy || !touched} title="Start a new chat in this list; this one is kept" onClick={() => move(newChatId(), meta.home)}>
          <Plus aria-hidden="true" />
          NEW
        </button>
      </div>

      <div className="bim-glass bim-scroll lh-log" role="log" aria-live="polite">
        {turns.map((t, ti) =>
          t.who === "you" ? (
            <div key={t.id} className="bim-msg is-you">
              <span className="bim-msg-who">YOU {clock(t.at)}</span>
              <p className="bim-msg-text">{t.text}</p>
            </div>
          ) : (
            <div key={t.id} className="bim-msg is-bim lh-reply">
              <span className="bim-msg-who">BIMBY {clock(t.at)}</span>
              {t.replies?.map((r, i) => <ReplyView key={i} reply={r} live={ti === turns.length - 1 && ti >= restored && !busy} onPick={pick} />)}
            </div>
          ),
        )}
        {busy ? (
          <div className="bim-msg is-bim" role="status" aria-live="polite">
            <span className="bim-msg-who">BIMBY · {busy}…</span>
            <span className="bim-wait" aria-label="Working">
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : null}
        <div ref={tail} />
      </div>

      <form
        className="bim-compose"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <div className="bim-glass bim-well">
          <textarea
            ref={box}
            value={text}
            rows={2}
            aria-label="Message the Lists BIMBY"
            placeholder={session.pending ? 'Say "yes" to apply the plan, or cancel' : 'Try "help me find and merge duplicate items"'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send(text)
              }
            }}
          />
        </div>
        <div className="bim-send">
          <button type="submit" data-no95 className="is-primary" aria-label="Send" disabled={!text.trim() || !!busy}>
            <span className="bim-key-word">SEND ↵</span>
            <ArrowUp className="bim-key-icon" aria-hidden="true" />
          </button>
        </div>
      </form>

      <div className="bim-quick" aria-label="Quick commands">
        {QUICK.map((q) => (
          <button key={q.label} type="button" data-no95 disabled={!!busy} onClick={() => send(q.text)}>
            {q.label}
          </button>
        ))}
        <button type="button" data-no95 className="is-mod bim-quick-gap" disabled={!!busy || empty} onClick={startOver} title="Forget this chat">
          clear
        </button>
      </div>

      <div className="bim-foot">
        <span>Enter sends · Shift+Enter new line</span>
        <span>Code first · changes only after you approve</span>
      </div>
    </section>
  )
}
