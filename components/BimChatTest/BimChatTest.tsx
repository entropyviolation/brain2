/**
 * components/BimChatTest/BimChatTest.tsx — The BIM chat test page
 *
 * One continuous chat: every line you ever sent BIM chat (every chat, Mac and iPhone, oldest first) with the reply it
 * got then. Hover a line for RERUN (today's BIM chat, sealed: the reply stacks under the old one as NEW) and
 * DESCRIBE OPTIMAL (a note on what BIM should have done). Select boxes feed EXPORT (Markdown or JSON) for an LLM.
 *
 * Reads and writes only `/api/bim-chat-test` (`scripts/bim-chat-test-api.mjs`). See `README.md` beside this file.
 */
"use client"

import "@/components/Bim/bim-ink.css"
import "./bim-chat-test.css"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { exportJson, exportMarkdown } from "@/lib/bim-chat-test/export"
import type { TestPair, TestPayload, TestReply, TestRerun, TestStep } from "@/lib/bim-chat-test/types"
import { FILTERS, type PairFilter, casesOf, filterPairs, rangeIds, rerunChanged } from "@/lib/bim-chat-test/view"

const API = "/api/bim-chat-test"
const LLM_KEY = "bim-chat-test-llm"

const post = async (body: unknown) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  return (await res.json()) as { ok: boolean; error?: string; rerun?: TestRerun; worker?: TestPayload["worker"]; note?: { optimal: string; at: string } | null }
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" })
const stamp = (iso: string) => `${day(iso)} ${time(iso)}`

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Steps({ steps }: { steps: TestStep[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? steps : steps.filter((s) => s.status !== "pass" || s.depth > 0)
  return (
    <details className="bct-fold">
      <summary>
        steps · {steps.length}
      </summary>
      <div className="bct-steps">
        <button type="button" className="bct-key bct-key--small" data-no95 onClick={() => setAll((v) => !v)}>
          {all ? "hide gates that passed" : `show all ${steps.length}`}
        </button>
        {shown.map((s, i) => (
          <div key={i} className={`bct-step bct-step--${s.status}`} style={{ paddingLeft: `${s.depth * 14}px` }}>
            <span className="bct-step-actor">{s.actor}</span>
            <span className="bct-step-meta">
              {s.kind} · {s.status} · {s.ms}ms{s.model ? ` · ${s.model}` : ""}
            </span>
            {s.note ? <div className="bct-step-note">{s.note}</div> : null}
            {s.data ? (
              <details className="bct-fold bct-fold--inner">
                <summary>data</summary>
                <pre>{s.data}</pre>
              </details>
            ) : null}
          </div>
        ))}
      </div>
    </details>
  )
}

function Evidence({ rows }: { rows: string[] }) {
  return (
    <details className="bct-fold">
      <summary>evidence · {rows.length}</summary>
      <ul className="bct-evidence">
        {rows.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
    </details>
  )
}

function ThenBubble({ r }: { r: TestReply }) {
  return (
    <div className="bct-bubble bct-bubble--bim">
      <div className="bct-who">
        <span>BIM · then</span>
        <span className="bct-time">{time(r.at)}</span>
      </div>
      <div className="bct-text">{r.text}</div>
      <div className="bct-chips">
        {r.route ? <span className="bct-route">{r.route}</span> : null}
        {r.status && r.status !== "ok" ? <span className="bct-chip">{r.status}</span> : null}
        {r.general ? <span className="bct-chip">general, not from your data</span> : null}
        {r.readAs ? <span className="bct-chip">read as: {r.readAs}</span> : null}
        {r.cardKind ? <span className="bct-chip">drew a {r.cardKind}</span> : null}
      </div>
      {r.evidence?.length ? <Evidence rows={r.evidence} /> : null}
    </div>
  )
}

function NewBubble({ r, n, of, onDrop }: { r: TestRerun; n: number; of: number; onDrop: () => void }) {
  const reply = r.reply
  return (
    <div className={`bct-bubble bct-bubble--new${r.error ? " bct-bubble--fault" : ""}`}>
      <div className="bct-who">
        <span className="bct-new">NEW{of > 1 ? ` ${n}/${of}` : ""}</span>
        <span>
          BIM · now · {r.llm ? "LLM on" : "code only"} · {(r.ms / 1000).toFixed(1)}s{r.calls ? ` · ${r.calls} model call${r.calls === 1 ? "" : "s"}` : ""}
        </span>
        <span className="bct-time" title={`rerun ${stamp(r.at)}`}>
          {time(r.at)}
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
            {reply?.route ? <span className="bct-route">{reply.route}</span> : null}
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
          {reply?.evidence?.length ? <Evidence rows={reply.evidence} /> : null}
          {r.steps?.length ? <Steps steps={r.steps} /> : null}
        </>
      )}
    </div>
  )
}

function OptimalNote({ text, editing, onEdit, onSave, onCancel }: { text?: string; editing: boolean; onEdit: () => void; onSave: (t: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text ?? "")
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) {
      setDraft(text ?? "")
      requestAnimationFrame(() => ref.current?.focus())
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
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<PairFilter>("all")
  const [llm, setLlm] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [running, setRunning] = useState<Record<string, number>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [flash, setFlash] = useState("")
  const [batch, setBatch] = useState<{ done: number; of: number } | null>(null)
  const stopBatch = useRef(false)
  const endRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)

  useEffect(() => {
    setLlm(localStorage.getItem(LLM_KEY) !== "0")
    fetch(API)
      .then((r) => r.json())
      .then((d: TestPayload & { error?: string }) => (d.ok ? setData(d) : setError(d.error || "could not load")))
      .catch((e) => setError(String(e)))
  }, [])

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

  const shown = useMemo(() => (data ? filterPairs(data.pairs, { q, filter, reruns: data.reruns, notes: data.notes }) : []), [data, q, filter])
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
        say(String(e))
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

  const rerunSelected = async () => {
    const ids = data ? casesOf(selected, data.pairs, {}, {}).map((c) => c.pair.id) : []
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

  const cases = () => (data ? casesOf(selected, data.pairs, data.reruns, data.notes) : [])
  const fileName = (ext: string) => `bim-chat-cases-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${ext}`

  const copyMd = async () => {
    try {
      await navigator.clipboard.writeText(exportMarkdown(cases()))
      say(`copied ${selected.size} case${selected.size === 1 ? "" : "s"} as Markdown`)
    } catch {
      say("the clipboard refused; use download")
    }
  }

  const setLlmSaved = (v: boolean) => {
    setLlm(v)
    localStorage.setItem(LLM_KEY, v ? "1" : "0")
  }

  const worker = data?.worker
  const lamp = Object.keys(running).length ? "busy" : (worker?.state ?? "off")

  let lastDay = ""
  return (
    <div className="bct bim-ink">
      <header className="bct-head">
        <div className="bct-title">
          <h1>BIM CHAT TEST</h1>
          <span className="bct-sealed">sealed · nothing on this page changes Brain2</span>
        </div>
        <div className="bct-bar">
          <input className="bct-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="find words, a chat, a route" aria-label="Find" />
          <div className="bct-seg" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" data-no95 className={`bct-key${filter === f.id ? " bct-key--on" : ""}`} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="bct-seg" role="group" aria-label="Reruns use">
            <button type="button" data-no95 className={`bct-key${llm ? " bct-key--on" : ""}`} onClick={() => setLlmSaved(true)} title="Reruns use the local models, as BIM chat does with LLM on">
              LLM on
            </button>
            <button type="button" data-no95 className={`bct-key${!llm ? " bct-key--on" : ""}`} onClick={() => setLlmSaved(false)} title="Reruns use code lanes only">
              code only
            </button>
          </div>
          <span className={`bct-lamp bct-lamp--${lamp}`} title={worker?.error || (worker?.vaultAt ? `vault copy from ${stamp(worker.vaultAt)}` : "")}>
            <i />
            {lamp === "busy" ? (worker?.state === "ready" ? "rerunning" : "starting sandbox (about 15 s)") : lamp === "ready" ? "sandbox ready" : lamp === "starting" ? "starting sandbox" : lamp === "error" ? "sandbox failed" : "sandbox off"}
          </span>
          {worker?.state === "ready" ? (
            <button type="button" data-no95 className="bct-key bct-key--small" onClick={() => post({ worker: "stop" }).then((o) => o.worker && setData((d) => (d ? { ...d, worker: o.worker! } : d)))}>
              stop
            </button>
          ) : null}
        </div>
        {data ? (
          <div className="bct-count">
            {shown.length === data.pairs.length ? `${data.pairs.length} lines` : `${shown.length} of ${data.pairs.length} lines`} · {Object.keys(data.notes).length} optimal notes ·{" "}
            {data.pairs.filter((p) => rerunChanged(p, data.reruns[p.id])).length} changed on rerun
          </div>
        ) : null}
      </header>

      <main className="bct-stream bim-glass">
        {error ? <div className="bct-empty">Could not load: {error}</div> : null}
        {!data && !error ? <div className="bct-empty">reading every chat…</div> : null}
        {data && !shown.length ? <div className="bct-empty">No lines match.</div> : null}
        {shown.map((p: TestPair) => {
          const d = day(p.at)
          const divider = d !== lastDay
          lastDay = d
          const reruns = data!.reruns[p.id] ?? []
          const note = data!.notes[p.id]?.optimal
          const busy = running[p.id] ?? 0
          const isSel = selected.has(p.id)
          return (
            <Fragment key={p.id}>
              {divider ? <div className="bct-day">{d}</div> : null}
              <section className={`bct-pair${isSel ? " bct-pair--sel" : ""}`}>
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
                      <button type="button" data-no95 className="bct-key" onClick={() => setEditing(p.id)}>
                        describe optimal
                      </button>
                    </div>
                    <div className="bct-bubble bct-bubble--you">
                      <div className="bct-who">
                        <span>YOU</span>
                        <span className="bct-time" title={stamp(p.at)}>
                          {time(p.at)}
                        </span>
                        <span className="bct-chat">
                          {p.chatTitle}
                          {p.device ? ` · ${p.device}` : ""}
                          {p.source === "deleted" ? " · deleted chat" : p.source === "export" ? " · older export" : ""}
                        </span>
                      </div>
                      {p.aboutCard ? <div className="bct-about">re: {p.aboutCard}</div> : null}
                      <div className="bct-text">{p.text}</div>
                    </div>
                  </div>
                  {p.replies.length ? p.replies.map((r) => <ThenBubble key={r.id} r={r} />) : <div className="bct-bubble bct-bubble--bim bct-bubble--none">no reply kept</div>}
                  {reruns.map((r, i) => (
                    <NewBubble key={r.id} r={r} n={i + 1} of={reruns.length} onDrop={() => drop(p.id, r.id)} />
                  ))}
                  {busy ? <div className="bct-bubble bct-bubble--new bct-bubble--wait">NEW · rerunning{busy > 1 ? ` (${busy})` : ""}…</div> : null}
                  <OptimalNote text={note} editing={editing === p.id} onEdit={() => setEditing(p.id)} onSave={(t) => saveNote(p.id, t)} onCancel={() => setEditing(null)} />
                </div>
              </section>
            </Fragment>
          )
        })}
        <div ref={endRef} />
      </main>

      <footer className={`bct-foot${selected.size ? " bct-foot--on" : ""}`}>
        <span className="bct-count">{selected.size ? `${selected.size} selected` : "select lines to export"}</span>
        <button type="button" data-no95 className="bct-key" onClick={() => setSelected(new Set([...selected, ...shownIds]))}>
          select shown
        </button>
        <button type="button" data-no95 className="bct-key" onClick={() => setSelected(new Set())} disabled={!selected.size}>
          clear
        </button>
        <span className="bct-gap" />
        {batch ? (
          <button type="button" data-no95 className="bct-key" onClick={() => (stopBatch.current = true)}>
            stop · {batch.done}/{batch.of}
          </button>
        ) : (
          <button type="button" data-no95 className="bct-key" onClick={rerunSelected} disabled={!selected.size}>
            rerun selected
          </button>
        )}
        <button type="button" data-no95 className="bct-key bct-key--primary" onClick={copyMd} disabled={!selected.size}>
          copy markdown
        </button>
        <button type="button" data-no95 className="bct-key" onClick={() => download(fileName("md"), exportMarkdown(cases()), "text/markdown")} disabled={!selected.size}>
          .md
        </button>
        <button type="button" data-no95 className="bct-key" onClick={() => download(fileName("json"), exportJson(cases()), "application/json")} disabled={!selected.size}>
          .json
        </button>
        {flash ? <span className="bct-flash">{flash}</span> : null}
      </footer>
    </div>
  )
}
