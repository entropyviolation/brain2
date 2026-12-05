/**
 * components/BimChatTest/BimChatTest.tsx — The BIM chat test page
 *
 * One continuous chat: every line you ever sent BIM chat (every chat, Mac and iPhone, oldest first) with the reply it
 * got then. Hover a line for RERUN (today's BIM chat, sealed: the reply stacks under the old one as NEW) and
 * DESCRIBE OPTIMAL (a note on what BIM should have done). Select boxes feed EXPORT (Markdown or JSON) for an LLM.
 * The composer at the foot of the chat sends any line you type through the same sealed BIM chat; it stays on the page
 * and reruns like the others. Each rerun names its BIM build, and a line rerun on more than one build gets a
 * by-build table, so reruns compare across BIM chat changes. TAGS are your own labels on lines ("simple", "food"):
 * the tag row filters by them (any or all), and the selection bar adds or removes them on many lines at once.
 *
 * Reads and writes only `/api/bim-chat-test` (`scripts/bim-chat-test-api.mjs`). See `README.md` beside this file.
 */
"use client"

import "@/components/Bim/bim-ink.css"
import "./bim-chat-test.css"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { exportJson, exportMarkdown } from "@/lib/bim-chat-test/export"
import type { TestBuild, TestPair, TestPayload, TestReply, TestRerun } from "@/lib/bim-chat-test/types"
import { FILTERS, type PairFilter, type TagMode, allTags, buildLabel, byBuild, casesOf, filterPairs, rangeIds, rerunChanged, rerunTrace, splitTags, visiblePairs } from "@/lib/bim-chat-test/view"
import { requestBimGraph } from "@/lib/memory-graph/open"
import { ThoughtLine } from "./thought"

/**
 * The query is on purpose. A Brain2 server that predates this route answered it with a permanent (308) redirect to
 * `/api/bim-chat-test/`, a 404, and Chrome keeps that redirect after the server is restarted. A URL the browser
 * never saw cannot hit it.
 */
const API = "/api/bim-chat-test?v=2"
const LLM_KEY = "bim-chat-test-llm"

/**
 * The route answers JSON. HTML back means the server running Brain2 started before this route existed (the hub does
 * not reload its own files), so say that instead of a JSON parse error.
 */
async function readJsonRes(res: Response): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    if (/^\s*</.test(text)) throw new Error(STALE_SERVER)
    throw new Error(`the route answered ${res.status} with something that is not JSON`)
  }
}

const STALE_SERVER = "the server answered a web page, not the test route (404). The running Brain2 server may be older than this page: restart it (stop npm run dev and start it again), then try again."

const post = async (body: unknown) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  return (await readJsonRes(res)) as {
    ok: boolean
    error?: string
    rerun?: TestRerun
    pair?: TestPair
    worker?: TestPayload["worker"]
    note?: { optimal: string; at: string } | null
    tags?: Record<string, string[]>
    hidden?: string[]
    removed?: string[]
  }
}

const TAG_LIST_ID = "bct-tag-names"

/** One box for tags: commas split them, enter adds, esc closes. Suggests tags already in use. */
function TagInput({ onAdd, onRemove, onClose, placeholder, autoFocus }: { onAdd: (t: string[]) => void; onRemove?: (t: string[]) => void; onClose?: () => void; placeholder: string; autoFocus?: boolean }) {
  const [v, setV] = useState("")
  const add = () => {
    const t = splitTags(v)
    if (!t.length) return
    onAdd(t)
    setV("")
  }
  return (
    <span className="bct-tag-input">
      <input
        value={v}
        list={TAG_LIST_ID}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            add()
          }
          if (e.key === "Escape") onClose?.()
        }}
      />
      <button type="button" data-no95 className="bct-key bct-key--small" onClick={add} disabled={!v.trim()}>
        add
      </button>
      {onRemove ? (
        <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => (splitTags(v).length ? (onRemove(splitTags(v)), setV("")) : undefined)} disabled={!v.trim()}>
          remove
        </button>
      ) : null}
      {onClose ? (
        <button type="button" data-no95 className="bct-key bct-key--small" onClick={onClose}>
          done
        </button>
      ) : null}
    </span>
  )
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })
const date = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
/** Every stamp carries its date: these lines come from many days, and a rerun is never today. */
const stamp = (iso: string) => `${date(iso)} · ${time(iso)}`

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ThenBubble({ r, said, onGraph }: { r: TestReply; said: string; onGraph: (itemId: string | null) => void }) {
  return (
    <div className="bct-bubble bct-bubble--bim">
      <div className="bct-who">
        <span>BIM · then</span>
        <span className="bct-time" title={day(r.at)}>
          {stamp(r.at)}
        </span>
      </div>
      <div className="bct-text">{r.text}</div>
      <div className="bct-chips">
        {r.status && r.status !== "ok" ? <span className="bct-chip">{r.status}</span> : null}
        {r.general ? <span className="bct-chip">general, not from your data</span> : null}
        {r.readAs ? <span className="bct-chip">read as: {r.readAs}</span> : null}
        {r.cardKind ? <span className="bct-chip">drew a {r.cardKind}</span> : null}
        {r.feedback?.mark ? <span className={`bct-chip bct-chip--${r.feedback.mark === "up" ? "good" : "bad"}`}>{r.feedback.mark === "up" ? "thumbs up" : "thumbs down"}</span> : null}
      </div>
      {r.feedback?.comments?.length ? (
        <details className="bct-fb">
          <summary>
            feedback comment{r.feedback.comments.length === 1 ? "" : "s"} ({r.feedback.comments.length})
          </summary>
          <ul>
            {r.feedback.comments.map((c) => (
              <li key={c.at}>
                <span className="bct-time">{stamp(c.at)}</span> {c.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <ThoughtLine id={r.id} at={r.at} said={said} reply={r.text} route={r.route} readAs={r.readAs} evidence={r.evidence} traceId={r.traceId} onGraph={onGraph} />
    </div>
  )
}

function BuildChip({ b, current }: { b?: TestBuild; current?: TestBuild }) {
  const now = !!b && b.id === current?.id
  return (
    <span className={`bct-build${now ? " bct-build--now" : ""}`} title={b ? `BIM build ${b.code} (code hash of lib/)${b.commit ? `, commit ${b.commit}` : ""}${now ? ", the code on disk now" : ""}` : "ran before builds were kept"}>
      {b ? `build ${buildLabel(b)}` : "build ?"}
      {now ? " · now" : ""}
    </span>
  )
}

function NewBubble({ r, n, of, onDrop, current, newBuild, said, onGraph }: { r: TestRerun; n: number; of: number; onDrop: () => void; current?: TestBuild; newBuild: boolean; said: string; onGraph: (itemId: string | null) => void }) {
  const reply = r.reply
  // The sealed worker saved steps, not a Trace: rebuild it once for the strip and the sheet.
  const trace = useMemo(() => rerunTrace(r, said), [r, said])
  return (
    <div className={`bct-bubble bct-bubble--new${r.error ? " bct-bubble--fault" : ""}`}>
      <div className="bct-who">
        <span className="bct-new">NEW{of > 1 ? ` ${n}/${of}` : ""}</span>
        <span>
          BIM · now · {r.llm ? "LLM on" : "code only"} · {(r.ms / 1000).toFixed(1)}s{r.calls ? ` · ${r.calls} model call${r.calls === 1 ? "" : "s"}` : ""}
        </span>
        <BuildChip b={r.build} current={current} />
        {newBuild ? <span className="bct-chip bct-chip--shift">new build</span> : null}
        <span className="bct-time" title={`rerun · ${day(r.at)}`}>
          {stamp(r.at)}
        </span>
        <button type="button" className="bct-key bct-key--small bct-drop" data-no95 onClick={onDrop} title="Remove this rerun from the page">
          drop
        </button>
      </div>
      {r.error ? (
        <div className="bct-text">Rerun failed: {r.error}</div>
      ) : (
        <>
          <div className="bct-text">{reply?.text}</div>
          {reply?.more?.map((m, i) => (
            <div key={i} className="bct-text bct-more">
              {m}
            </div>
          ))}
          <div className="bct-chips">
            {reply?.status && reply.status !== "ok" ? <span className="bct-chip">{reply.status}</span> : null}
            {reply?.general ? <span className="bct-chip">general, not from your data</span> : null}
            {reply?.readAs ? <span className="bct-chip">read as: {reply.readAs}</span> : null}
            {reply?.choices?.map((c) => (
              <span key={c} className="bct-chip">
                {c}
              </span>
            ))}
          </div>
          {reply?.writes?.length ? (
            <div className="bct-writes">
              would have written (thrown away): {reply.writes.join(" · ")}
            </div>
          ) : null}
          {reply?.card ? (
            <details className="bct-fold">
              <summary>{reply.card.kind} card</summary>
              <pre>{reply.card.data}</pre>
            </details>
          ) : null}
        </>
      )}
      <ThoughtLine
        id={r.id}
        at={r.at}
        said={said}
        reply={r.error ? `Rerun failed: ${r.error}` : (reply?.text ?? "")}
        route={reply?.route}
        readAs={reply?.readAs}
        evidence={reply?.evidence}
        trace={trace}
        calls={r.calls}
        steps={r.steps?.length}
        wrote={reply?.writes}
        onGraph={onGraph}
      />
    </div>
  )
}

/** Reruns of one line side by side per BIM build: how often, which routes, how many different answers, how fast. */
function ByBuild({ reruns, current }: { reruns: TestRerun[]; current?: TestBuild }) {
  const rows = byBuild(reruns)
  return (
    <details className="bct-fold bct-builds" open={rows.length > 1}>
      <summary>
        by build · {rows.length} build{rows.length === 1 ? "" : "s"} · {reruns.length} reruns
      </summary>
      <table className="bct-build-table">
        <thead>
          <tr>
            <th>build</th>
            <th>runs</th>
            <th>routes</th>
            <th>answers</th>
            <th>median</th>
            <th>newest reply</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id || "none"}>
              <td>
                <BuildChip b={b.build} current={current} />
              </td>
              <td>
                {b.runs}
                {b.failed ? <span className="bct-fail"> · {b.failed} failed</span> : null}
              </td>
              <td>{b.routes.map((r) => `${r.route}${b.routes.length > 1 || r.n > 1 ? ` x${r.n}` : ""}`).join(", ") || "-"}</td>
              <td title="How many different replies this build gave. 1 means the same every time.">{b.replies}</td>
              <td>{b.medianS ? `${b.medianS}s` : "-"}</td>
              <td className="bct-build-last">{b.last}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

/** Type any line and send it through today's BIM chat in the sandbox. It stays on the page as a typed line. */
function Composer({ onSend, busy }: { onSend: (text: string, lastBim: string) => Promise<boolean>; busy: boolean }) {
  const [text, setText] = useState("")
  const [lastBim, setLastBim] = useState("")
  const [withLast, setWithLast] = useState(false)
  const send = async () => {
    if (!text.trim() || busy) return
    if (await onSend(text, withLast ? lastBim : "")) setText("")
  }
  return (
    <div className="bct-compose">
      <div className="bct-compose-head">
        <span className="bct-label">compose</span>
        <span className="bct-compose-note">a line of yours, through BIM chat as it is now, in the sealed sandbox</span>
        <span className="bct-gap" />
        <button type="button" data-no95 className={`bct-key bct-key--small${withLast ? " bct-key--on" : ""}`} onClick={() => setWithLast((v) => !v)} title="Give BIM a line of its own before yours, as context">
          + BIM before
        </button>
      </div>
      {withLast ? (
        <textarea
          className="bct-compose-input bct-compose-input--last"
          value={lastBim}
          rows={2}
          placeholder="BIM's line before yours (context, optional)"
          onChange={(e) => setLastBim(e.target.value)}
          aria-label="BIM's line before yours"
        />
      ) : null}
      <div className="bct-compose-row">
        <textarea
          className="bct-compose-input"
          value={text}
          rows={Math.min(6, Math.max(1, text.split("\n").length))}
          placeholder="type any line to send through BIM chat as it is now (sealed)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
          aria-label="Type a line to test"
        />
        <button type="button" data-no95 className="bct-key bct-key--primary bct-send" onClick={send} disabled={!text.trim() || busy}>
          send
        </button>
      </div>
      <span className="bct-hint">enter sends · shift+enter new line · the line stays here; rerun it after each BIM change to compare</span>
    </div>
  )
}

function OptimalNote({ text, editing, onEdit, onSave, onCancel }: { text?: string; editing: boolean; onEdit: () => void; onSave: (t: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text ?? "")
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) {
      setDraft(text ?? "")
      requestAnimationFrame(() => {
        ref.current?.scrollIntoView({ block: "nearest" })
        ref.current?.focus()
      })
    }
  }, [editing, text])
  if (!editing && !text?.trim()) return null
  return (
    <div className="bct-bubble bct-bubble--optimal">
      <div className="bct-who">
        <span className="bct-new bct-new--optimal">OPTIMAL</span>
        <span>what BIM should have done</span>
        {!editing ? (
          <button type="button" className="bct-key bct-key--small bct-drop" data-no95 onClick={onEdit}>
            edit
          </button>
        ) : null}
      </div>
      {editing ? (
        <>
          <textarea
            ref={ref}
            className="bct-note-input"
            value={draft}
            rows={Math.min(12, Math.max(3, draft.split("\n").length + 1))}
            placeholder="In a perfect world BIM would have…"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(draft)
              if (e.key === "Escape") onCancel()
            }}
          />
          <div className="bct-note-keys">
            <button type="button" className="bct-key" data-no95 onClick={() => onSave(draft)}>
              save
            </button>
            <button type="button" className="bct-key" data-no95 onClick={onCancel}>
              cancel
            </button>
            <span className="bct-hint">cmd+enter saves · esc cancels · empty removes</span>
          </div>
        </>
      ) : (
        <div className="bct-text">{text}</div>
      )}
    </div>
  )
}

export function BimChatTest() {
  const [data, setData] = useState<TestPayload | null>(null)
  const [error, setError] = useState("")
  const [signIn, setSignIn] = useState(false)
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<PairFilter>("all")
  const [llm, setLlm] = useState(true)
  const [withTags, setWithTags] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<TagMode>("any")
  const [tagging, setTagging] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [running, setRunning] = useState<Record<string, number>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [flash, setFlash] = useState("")
  const [batch, setBatch] = useState<{ done: number; of: number } | null>(null)
  const [confirm, setConfirm] = useState<string[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const stopBatch = useRef(false)
  const endRef = useRef<HTMLDivElement>(null)
  const findRef = useRef<HTMLInputElement>(null)
  const scrolled = useRef(false)
  /** The stream opens at the newest line; this says you have scrolled away from it. */
  const [away, setAway] = useState(false)

  const load = useCallback(() => {
    setError("")
    setSignIn(false)
    fetch(API)
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) setSignIn(true)
        return (await readJsonRes(r)) as unknown as TestPayload & { error?: string }
      })
      .then((d) => {
        if (!d.ok) return setError(d.error || "could not load")
        // A server that predates `hidden` sends none; the page still works.
        setData({ ...d, hidden: Array.isArray(d.hidden) ? d.hidden : [] })
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  useEffect(() => {
    setLlm(localStorage.getItem(LLM_KEY) !== "0")
    load()
  }, [load])

  useEffect(() => {
    if (data && !scrolled.current) {
      scrolled.current = true
      requestAnimationFrame(() => endRef.current?.scrollIntoView())
    }
  }, [data])

  const say = (s: string) => {
    setFlash(s)
    setTimeout(() => setFlash((f) => (f === s ? "" : f)), 3000)
  }

  const tags = useMemo(() => data?.tags ?? {}, [data])
  const tagRows = useMemo(() => allTags(tags), [tags])
  /** The lines deleted from this page: still in your chats, just not drawn here. */
  const visible = useMemo(() => (data ? visiblePairs(data.pairs, data.hidden) : []), [data])
  const shown = useMemo(
    () => filterPairs(visible, { q, filter, reruns: data?.reruns, notes: data?.notes, tags, withTags, tagMode }),
    [visible, q, filter, data, tags, withTags, tagMode],
  )
  /** The shown lines in day runs, so each day's label can stick over its own lines and no other day's. */
  const shownGroups = useMemo(() => {
    const out: { day: string; pairs: TestPair[] }[] = []
    for (const p of shown) {
      const d = day(p.at)
      const last = out[out.length - 1]
      if (last?.day === d) last.pairs.push(p)
      else out.push({ day: d, pairs: [p] })
    }
    return out
  }, [shown])

  /** The test page has no BIM key of its own: ask the app to open GRAPH on this item, then go there. */
  const openGraph = useCallback((itemId: string | null) => {
    requestBimGraph(itemId)
    const opened = window.open("/", "_blank")
    if (!opened) window.location.assign("/")
  }, [])

  useEffect(() => {
    if (!confirm) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirm(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirm])

  /** `/` puts the cursor in find, from anywhere on the page. Typing inside a box is left alone. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return
      e.preventDefault()
      findRef.current?.focus()
      findRef.current?.select()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const editTags = async (ids: string[], add: string[], remove: string[] = []) => {
    if (!ids.length) return
    try {
      const out = await post({ tag: { ids, add, remove } })
      if (!out.ok || !out.tags) return say(out.error === "unknown request" ? "restart Brain2 to get tags (the server is older than this page)" : out.error || "could not tag")
      const changed = out.tags
      setData((d) => {
        if (!d) return d
        const next = { ...(d.tags ?? {}) }
        for (const [id, list] of Object.entries(changed)) list.length ? (next[id] = list) : delete next[id]
        return { ...d, tags: next }
      })
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    }
  }

  const toggleTagFilter = (t: string) =>
    setWithTags((w) => (w.some((x) => x.toLowerCase() === t.toLowerCase()) ? w.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...w, t]))
  const shownIds = useMemo(() => shown.map((p) => p.id), [shown])

  const rerun = useCallback(
    async (id: string) => {
      setRunning((r) => ({ ...r, [id]: (r[id] ?? 0) + 1 }))
      setData((d) => (d && d.worker.state !== "ready" ? { ...d, worker: { state: "starting" } } : d))
      try {
        const out = await post({ rerun: { id, llm } })
        setData((d) => {
          if (!d) return d
          const next = { ...d, ...(out.worker ? { worker: out.worker } : {}) }
          if (out.rerun) next.reruns = { ...d.reruns, [id]: [...(d.reruns[id] ?? []), out.rerun] }
          return next
        })
        if (!out.rerun) say(out.error || "rerun failed")
      } catch (e) {
        say(e instanceof Error ? e.message : String(e))
      } finally {
        setRunning((r) => {
          const n = { ...r, [id]: (r[id] ?? 1) - 1 }
          if (n[id]! <= 0) delete n[id]
          return n
        })
      }
    },
    [llm],
  )

  const rerunTimes = async (id: string, n: number) => {
    for (let i = 0; i < n; i++) await rerun(id)
  }

  const [sending, setSending] = useState(false)
  const addTyped = async (text: string, lastBim: string): Promise<boolean> => {
    setSending(true)
    try {
      const out = await post({ add: { text, ...(lastBim.trim() ? { lastBim } : {}) } })
      if (!out.ok || !out.pair) {
        say(out.error === "unknown request" ? "restart Brain2 to type lines here (the server is older than this page)" : out.error || "could not add the line")
        return false
      }
      const pair = out.pair
      setData((d) => (d ? { ...d, pairs: [...d.pairs, pair] } : d))
      if (filter !== "all" && filter !== "typed") setFilter("all")
      setQ("")
      setWithTags([])
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end" }))
      void rerun(pair.id)
      return true
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setSending(false)
    }
  }

  const removeTyped = async (id: string) => {
    const out = await post({ remove: { id } })
    if (!out.ok) return say(out.error || "could not remove")
    setData((d) => {
      if (!d) return d
      const reruns = { ...d.reruns }
      const notes = { ...d.notes }
      const t = { ...(d.tags ?? {}) }
      delete reruns[id]
      delete notes[id]
      delete t[id]
      return { ...d, pairs: d.pairs.filter((p) => p.id !== id), reruns, notes, tags: t }
    })
    setSelected((s) => {
      const next = new Set(s)
      next.delete(id)
      return next
    })
  }

  const rerunSelected = async () => {
    const ids = casesOf(selected, visible, {}, {}).map((c) => c.pair.id)
    stopBatch.current = false
    setBatch({ done: 0, of: ids.length })
    for (let i = 0; i < ids.length && !stopBatch.current; i++) {
      await rerun(ids[i]!)
      setBatch({ done: i + 1, of: ids.length })
    }
    setBatch(null)
  }

  const saveNote = async (id: string, optimal: string) => {
    setEditing(null)
    const out = await post({ note: { id, optimal } })
    if (!out.ok) return say(out.error || "could not save")
    setData((d) => {
      if (!d) return d
      const notes = { ...d.notes }
      if (out.note) notes[id] = out.note
      else delete notes[id]
      return { ...d, notes }
    })
  }

  const drop = async (id: string, rerunId: string) => {
    const out = await post({ drop: { id, rerunId } })
    if (!out.ok) return say(out.error || "could not drop")
    setData((d) => (d ? { ...d, reruns: { ...d.reruns, [id]: (d.reruns[id] ?? []).filter((r) => r.id !== rerunId) } } : d))
  }

  /** Delete the lines in `confirm`: a typed line goes for good, a chat line is hidden from this page only. */
  const deleteSelected = async () => {
    const ids = confirm ?? []
    if (!ids.length) return
    setDeleting(true)
    try {
      const out = await post({ delete: { ids } })
      if (!out.ok) return say(out.error || "could not delete")
      const gone = new Set((out.removed as string[] | undefined) ?? [])
      setData((d) => {
        if (!d) return d
        const reruns = { ...d.reruns }
        const notes = { ...d.notes }
        const t = { ...(d.tags ?? {}) }
        for (const id of gone) {
          delete reruns[id]
          delete notes[id]
          delete t[id]
        }
        return { ...d, pairs: d.pairs.filter((p) => !gone.has(p.id)), hidden: (out.hidden as string[] | undefined) ?? d.hidden, reruns, notes, tags: t }
      })
      setSelected((s) => {
        const next = new Set(s)
        for (const id of ids) next.delete(id)
        return next
      })
      setConfirm(null)
      say(`deleted ${ids.length} line${ids.length === 1 ? "" : "s"} from this page`)
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    } finally {
      setDeleting(false)
    }
  }

  const restoreHidden = async () => {
    const ids = data?.hidden ?? []
    if (!ids.length) return
    try {
      const out = await post({ restore: { ids } })
      if (!out.ok) return say(out.error || "could not restore")
      setData((d) => (d ? { ...d, hidden: (out.hidden as string[] | undefined) ?? [] } : d))
      say(`restored ${ids.length} line${ids.length === 1 ? "" : "s"}`)
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    }
  }

  const toggle = (id: string, shift: boolean) => {
    setSelected((s) => {
      const next = new Set(s)
      const on = !s.has(id)
      const ids = shift && anchor ? rangeIds(shownIds, anchor, id) : [id]
      for (const x of ids.length ? ids : [id]) on ? next.add(x) : next.delete(x)
      return next
    })
    setAnchor(id)
  }

  const cases = () => (data ? casesOf(selected, visible, data.reruns, data.notes, tags) : [])
  const fileName = (ext: string) => `bim-chat-cases-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${ext}`

  const copyMd = async () => {
    const text = exportMarkdown(cases())
    const done = () => say(`copied ${selected.size} case${selected.size === 1 ? "" : "s"} as Markdown`)
    try {
      await navigator.clipboard.writeText(text)
      return done()
    } catch {
      // Some windows refuse the clipboard API; the old copy command still works there.
      const area = document.createElement("textarea")
      area.value = text
      area.style.position = "fixed"
      area.style.opacity = "0"
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand("copy")
      area.remove()
      if (ok) return done()
      say("the clipboard refused; use .md")
    }
  }

  const setLlmSaved = (v: boolean) => {
    setLlm(v)
    localStorage.setItem(LLM_KEY, v ? "1" : "0")
  }

  const worker = data?.worker
  const lamp = Object.keys(running).length ? "busy" : (worker?.state ?? "off")

  /** One line: your words, the reply then, every rerun under it, and its optimal note. */
  const renderPair = (p: TestPair) => {
    const reruns = data!.reruns[p.id] ?? []
    const note = data!.notes[p.id]?.optimal
    const busy = running[p.id] ?? 0
    const isSel = selected.has(p.id)
    const lineTags = tags[p.id] ?? []
    return (
      <section key={p.id} className={`bct-pair${isSel ? " bct-pair--sel" : ""}`}>
        <label className="bct-select" title="Select for export (shift-click selects a range)">
          <input
            type="checkbox"
            checked={isSel}
            onChange={() => {}}
            onClick={(e) => toggle(p.id, (e as React.MouseEvent).shiftKey)}
            aria-label="Select for export"
          />
        </label>
        <div className="bct-col">
          <div className="bct-you-row">
            <div className="bct-actions">
              <button type="button" data-no95 className="bct-key" onClick={() => rerun(p.id)} disabled={!!batch}>
                rerun
              </button>
              <button type="button" data-no95 className="bct-key" onClick={() => rerunTimes(p.id, 3)} disabled={!!batch} title="Rerun three times in a row, to see if it answers the same">
                x3
              </button>
              <button type="button" data-no95 className="bct-key" onClick={() => setTagging(p.id)}>
                tag
              </button>
              <button type="button" data-no95 className="bct-key" onClick={() => setEditing(p.id)}>
                describe optimal
              </button>
              {p.source === "typed" ? (
                <button type="button" data-no95 className="bct-key" onClick={() => removeTyped(p.id)} title="Remove this typed line and its reruns">
                  remove
                </button>
              ) : null}
            </div>
            <div className="bct-bubble bct-bubble--you">
              <div className="bct-who">
                <span>YOU</span>
                <span className="bct-time" title={day(p.at)}>
                  {stamp(p.at)}
                </span>
                <span className="bct-chat">
                  {p.chatTitle}
                  {p.device ? ` · ${p.device}` : ""}
                  {p.source === "deleted" ? " · deleted chat" : p.source === "export" ? " · older export" : ""}
                </span>
              </div>
              {p.aboutCard ? <div className="bct-about">re: {p.aboutCard}</div> : null}
              {p.lastBim && p.source === "typed" ? <div className="bct-about">after BIM: {p.lastBim}</div> : null}
              {lineTags.length || tagging === p.id ? (
                <div className="bct-tags">
                  {lineTags.map((t) => (
                    <span key={t} className="bct-tag">
                      <button type="button" data-no95 className="bct-tag-name" onClick={() => toggleTagFilter(t)} title="Show only lines with this tag">
                        {t}
                      </button>
                      <button type="button" data-no95 className="bct-tag-x" onClick={() => editTags([p.id], [], [t])} aria-label={`Remove tag ${t}`} title="Remove this tag">
                        x
                      </button>
                    </span>
                  ))}
                  {tagging === p.id ? <TagInput autoFocus placeholder="tags, commas between" onAdd={(t) => editTags([p.id], t)} onClose={() => setTagging(null)} /> : null}
                </div>
              ) : null}
              <div className="bct-text">{p.text}</div>
            </div>
          </div>
          {p.replies.length ? (
            p.replies.map((r) => <ThenBubble key={r.id} r={r} said={p.text} onGraph={openGraph} />)
          ) : p.source === "typed" ? null : (
            <div className="bct-bubble bct-bubble--bim bct-bubble--none">no reply kept</div>
          )}
          {reruns.map((r, i) => (
            <NewBubble
              key={r.id}
              r={r}
              n={i + 1}
              of={reruns.length}
              onDrop={() => drop(p.id, r.id)}
              current={data!.build}
              newBuild={i > 0 && (r.build?.id ?? "") !== (reruns[i - 1]!.build?.id ?? "")}
              said={p.text}
              onGraph={openGraph}
            />
          ))}
          {reruns.length > 1 ? <ByBuild reruns={reruns} current={data!.build} /> : null}
          {busy ? <div className="bct-bubble bct-bubble--new bct-bubble--wait">NEW · rerunning{busy > 1 ? ` (${busy})` : ""}…</div> : null}
          <OptimalNote text={note} editing={editing === p.id} onEdit={() => setEditing(p.id)} onSave={(t) => saveNote(p.id, t)} onCancel={() => setEditing(null)} />
        </div>
      </section>
    )
  }

  return (
    <div className="bct bim-ink">
      <header className="bct-head">
        <div className="bct-title">
          <h1>BIM CHAT TEST</h1>
          <span className="bct-sealed">sealed · nothing on this page changes Brain2</span>
          <span className="bct-gap" />
          <div className="bct-group bct-group--sandbox">
            <span className="bct-label">sandbox</span>
            <span className={`bct-lamp bct-lamp--${lamp}`} title={worker?.error || (worker?.vaultAt ? `vault copy from ${stamp(worker.vaultAt)}` : "")}>
              <i />
              {lamp === "busy" ? (worker?.state === "ready" ? "rerunning" : "starting (about 15 s)") : lamp === "ready" ? "ready" : lamp === "starting" ? "starting" : lamp === "error" ? "failed" : "off"}
            </span>
            {worker?.state === "ready" ? (
              <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => post({ worker: "stop" }).then((o) => o.worker && setData((d) => (d ? { ...d, worker: o.worker! } : d)))}>
                stop
              </button>
            ) : null}
          </div>
          {data ? <span className="bct-count">{shown.length === visible.length ? `${visible.length} lines` : `${shown.length} of ${visible.length} lines`}</span> : null}
        </div>
        <div className="bct-tools">
          <label className="bct-find">
            <span className="bct-label">
              find lines <kbd className="bct-kbd">/</kbd>
            </span>
            <input
              ref={findRef}
              className="bct-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="words, a chat, a route"
              title="Words match your line, the chat name, replies, routes, reruns and notes. Press / from anywhere."
              aria-label="Find"
              aria-keyshortcuts="/"
              onKeyDown={(e) => {
                if (e.key !== "Escape") return
                e.preventDefault()
                if (q) setQ("")
                else e.currentTarget.blur()
              }}
            />
          </label>
          <div className="bct-group">
            <span className="bct-label">show</span>
            <div className="bct-seg" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" data-no95 className={`bct-key${filter === f.id ? " bct-key--on" : ""}`} onClick={() => setFilter(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="bct-group">
            <span className="bct-label">reruns use</span>
            <div className="bct-seg" role="group" aria-label="Reruns use">
              <button type="button" data-no95 className={`bct-key${llm ? " bct-key--on" : ""}`} onClick={() => setLlmSaved(true)} title="Reruns use the local models, as BIM chat does with LLM on">
                LLM on
              </button>
              <button type="button" data-no95 className={`bct-key${!llm ? " bct-key--on" : ""}`} onClick={() => setLlmSaved(false)} title="Reruns use code lanes only">
                code only
              </button>
            </div>
          </div>
        </div>
        <datalist id={TAG_LIST_ID}>
          {tagRows.map((t) => (
            <option key={t.tag} value={t.tag} />
          ))}
        </datalist>
        {tagRows.length || data ? (
          <div className="bct-subrow">
            {tagRows.length ? (
              <div className="bct-tagbar" role="group" aria-label="Show lines tagged">
                <span className="bct-label">tags</span>
                {tagRows.map((t) => {
                  const on = withTags.some((x) => x.toLowerCase() === t.tag.toLowerCase())
                  return (
                    <button key={t.tag} type="button" data-no95 className={`bct-key bct-key--small bct-tagkey${on ? " bct-key--on" : ""}`} onClick={() => toggleTagFilter(t.tag)} title={on ? "Stop showing only this tag" : "Show only lines with this tag"}>
                      {t.tag} <span className="bct-tag-n">{t.n}</span>
                    </button>
                  )
                })}
                {withTags.length > 1 ? (
                  <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => setTagMode((m) => (m === "any" ? "all" : "any"))} title="Lines with any of the chosen tags, or with all of them">
                    {tagMode === "any" ? "any of them" : "all of them"}
                  </button>
                ) : null}
                {withTags.length ? (
                  <>
                    <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => setSelected(new Set([...selected, ...shownIds]))} title="Select every line these tags show, to export or rerun">
                      select these {shownIds.length}
                    </button>
                    <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => setWithTags([])}>
                      clear
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
            {data ? (
              <div className="bct-meta">
                {data.build ? (
                  <span>
                    BIM <b className="bct-meta-build">{buildLabel(data.build)}</b>
                    {data.worker.build && data.worker.build.id !== data.build.id && data.worker.state === "ready" ? " · code changed: the sandbox restarts on the next rerun" : ""}
                  </span>
                ) : null}
                <span>{visible.filter((p) => data.notes[p.id]?.optimal.trim()).length} optimal notes</span>
                <span>{visible.filter((p) => rerunChanged(p, data.reruns[p.id])).length} changed on rerun</span>
                {data.hidden.length ? (
                  <button type="button" data-no95 className="bct-key bct-key--small bct-restore" onClick={restoreHidden} title="Bring every line you deleted from this page back">
                    {data.hidden.length} deleted · restore
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="bct-stream-wrap">
        <div
          className="bct-stream bim-glass"
          role="log"
          aria-label="Every line sent to BIM chat"
          onScroll={(e) => {
            const el = e.currentTarget
            const next = el.scrollHeight - el.scrollTop - el.clientHeight > 240
            setAway((prev) => (prev === next ? prev : next))
          }}
        >
        {error ? (
          <div className="bct-empty">
            <p>Could not load: {error}</p>
            {signIn || !error.includes("older than this page") ? <p>This page reads your own chats, so it needs Brain2 signed in as you (the device owner).</p> : null}
            <button type="button" data-no95 className="bct-key" onClick={load}>
              try again
            </button>
          </div>
        ) : null}
        {!data && !error ? <div className="bct-empty">reading every chat…</div> : null}
        {data && !shown.length ? <div className="bct-empty">No lines match.</div> : null}
        {shownGroups.map((g) => (
          <div className="bct-daygroup" key={g.day}>
            <div className="bct-day">{g.day}</div>
            {g.pairs.map(renderPair)}
          </div>
        ))}
        <div ref={endRef} />
        </div>
        {away ? (
          <button
            type="button"
            data-no95
            className="bct-key bct-jump"
            title="Back to the newest line"
            onClick={() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })}
          >
            newest ↓
          </button>
        ) : null}
      </div>

      {data ? <Composer onSend={addTyped} busy={sending} /> : null}

      <footer className={`bct-foot${selected.size ? " bct-foot--on" : ""}`}>
        <div className="bct-foot-group bct-foot-group--pick">
          <span className="bct-count">{selected.size ? `${selected.size} selected` : "select lines to rerun, export or delete"}</span>
          <button type="button" data-no95 className="bct-key" onClick={() => setSelected(new Set([...selected, ...shownIds]))}>
            select shown
          </button>
          <button type="button" data-no95 className="bct-key" onClick={() => setSelected(new Set())} disabled={!selected.size}>
            clear
          </button>
        </div>
        {selected.size ? (
          <div className="bct-foot-group">
            <span className="bct-label">tags</span>
            <TagInput placeholder="tag selected" onAdd={(t) => editTags([...selected], t)} onRemove={(t) => editTags([...selected], [], t)} />
          </div>
        ) : null}
        <span className="bct-gap" />
        <div className="bct-foot-group">
          <span className="bct-label">run</span>
          {batch ? (
            <button type="button" data-no95 className="bct-key" onClick={() => (stopBatch.current = true)}>
              stop · {batch.done}/{batch.of}
            </button>
          ) : (
            <button type="button" data-no95 className="bct-key" onClick={rerunSelected} disabled={!selected.size}>
              rerun selected
            </button>
          )}
        </div>
        <div className="bct-foot-group">
          <span className="bct-label">export</span>
          <button type="button" data-no95 className="bct-key bct-key--primary" onClick={copyMd} disabled={!selected.size}>
            copy markdown
          </button>
          <button type="button" data-no95 className="bct-key" onClick={() => download(fileName("md"), exportMarkdown(cases()), "text/markdown")} disabled={!selected.size}>
            .md
          </button>
          <button type="button" data-no95 className="bct-key" onClick={() => download(fileName("json"), exportJson(cases()), "application/json")} disabled={!selected.size}>
            .json
          </button>
        </div>
        <div className="bct-foot-group">
          <span className="bct-label">delete</span>
          <button type="button" data-no95 className="bct-key bct-key--danger" onClick={() => setConfirm([...selected])} disabled={!selected.size || !!batch}>
            delete selected
          </button>
        </div>
        {flash ? <span className="bct-flash">{flash}</span> : null}
      </footer>

      {confirm ? <ConfirmDelete ids={confirm} pairs={data?.pairs ?? []} busy={deleting} onCancel={() => setConfirm(null)} onDelete={deleteSelected} /> : null}
    </div>
  )
}

/**
 * The "are you sure" before a delete. Chat lines are only hidden from this page; typed lines go for good. The
 * page never touches your chats, and it says so.
 */
function ConfirmDelete({ ids, pairs, busy, onCancel, onDelete }: { ids: string[]; pairs: TestPair[]; busy: boolean; onCancel: () => void; onDelete: () => void }) {
  const typed = pairs.filter((p) => ids.includes(p.id) && p.source === "typed").length
  const n = ids.length
  return (
    <div className="bct-scrim" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <section className="bct-ask" aria-label="Delete lines">
        <h2>
          delete {n} line{n === 1 ? "" : "s"}?
        </h2>
        <p>They disappear from this test page. Your chats are not touched: a line from a chat is hidden here, and you can bring it back.</p>
        {typed ? (
          <p className="bct-ask-warn">
            {typed === 1 ? "1 typed line goes" : `${typed} typed lines go`} for good, with {typed === 1 ? "its reruns and note" : "their reruns and notes"}.
          </p>
        ) : null}
        <p className="bct-ask-meta">{n === 1 ? "1 line is selected." : `${n} lines are selected.`}</p>
        <div className="bct-ask-keys">
          <button type="button" data-no95 className="bct-key" onClick={onCancel} disabled={busy} autoFocus>
            cancel
          </button>
          <button type="button" data-no95 className="bct-key bct-key--danger" onClick={onDelete} disabled={busy}>
            {busy ? "deleting…" : `delete ${n} line${n === 1 ? "" : "s"}`}
          </button>
        </div>
      </section>
    </div>
  )
}
