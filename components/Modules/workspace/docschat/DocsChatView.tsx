/**
 * DocsChatView — chat with one uploaded document (`docs-chat`).
 *
 * Upload a `.md` or `.pdf`, then ask questions. Each answer leans on passages
 * retrieved from the document (`lib/docschat/rag.ts`, hybrid BM25 + vectors)
 * and cites them by number; every citation scrolls the document pane to the
 * exact chunk and highlights it. The document stays open beside the chat, so
 * the passage is always there to check. The document and the conversation are
 * the module's own content, kept in `lib/docschat/store.ts`; the chunk index
 * is rebuilt in memory and never persisted.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useModulesStore, type ModuleInstance, type ModuleView } from "@/lib/modules-store"
import { renderMarkdown } from "@/components/Editor/markdown"
import { fileToPages } from "@/lib/docschat/ingest"
import { chunkOrdinal, DOCSCHAT_K, embedIndex, indexPages, retrieve, type DocIndex } from "@/lib/docschat/rag"
import { docsAsk, DocsOffline } from "@/lib/docschat/ask"
import type { Passage } from "@/lib/docschat/prompts"
import { useDocsChatStore } from "@/lib/docschat/store"
import type { ChatTurn, Citation } from "@/lib/docschat/types"
import "./docschat.css"

const SUPPORTED = ".md, .markdown, .txt, .pdf"

let counter = 0
function uid(): string {
  counter += 1
  return `turn-${Date.now().toString(36)}-${counter.toString(36)}`
}

const anchorFor = (chunkId: string) => `dc-chunk-${chunkOrdinal(chunkId)}`

/** One shared empty array so a selector never returns a fresh reference. */
const NO_TURNS: ChatTurn[] = []

/** A short, single-line excerpt for a citation chip and its list entry. */
function excerpt(text: string, len = 180): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > len ? `${flat.slice(0, len).trimEnd()}…` : flat
}

function Cap({
  children,
  onClick,
  primary,
  pressed,
  disabled,
  title,
}: {
  children: string
  onClick?: () => void
  primary?: boolean
  pressed?: boolean
  disabled?: boolean
  title?: string
}) {
  const cls = ["todo-cap", primary ? "is-primary" : "", pressed ? "is-mod" : ""].filter(Boolean).join(" ")
  return (
    <button type="button" className={cls} data-no95 onClick={onClick} disabled={disabled} aria-pressed={pressed || undefined} title={title}>
      <span>{children}</span>
    </button>
  )
}

export function DocsChatView({ view, module }: { view: ModuleView; module?: ModuleInstance }) {
  const updateModule = useModulesStore((s) => s.updateModule)
  const docId = view.config.docsChatDocId
  const doc = useDocsChatStore((s) => (docId ? s.docs[docId] : undefined))
  const turnsMap = useDocsChatStore((s) => s.turns)
  const turns = docId ? (turnsMap[docId] ?? NO_TURNS) : NO_TURNS
  const addDoc = useDocsChatStore((s) => s.addDoc)
  const removeDoc = useDocsChatStore((s) => s.removeDoc)
  const appendTurn = useDocsChatStore((s) => s.appendTurn)
  const clearTurns = useDocsChatStore((s) => s.clearTurns)

  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [uploadError, setUploadError] = useState("")
  const [reading, setReading] = useState(false)
  const [docOpen, setDocOpen] = useState(true)
  const [activeChunk, setActiveChunk] = useState<string | null>(null)
  const [indexed, setIndexed] = useState<"idle" | "indexing" | "ready" | "none">("idle")

  const logRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // The chunk index is rebuilt from the document's text, not persisted.
  const indexCache = useRef<{ docId: string; index: DocIndex } | null>(null)
  const index = useMemo(() => {
    if (!doc) return null
    if (indexCache.current?.docId === doc.id) return indexCache.current.index
    const built = indexPages(doc.id, doc.pages)
    indexCache.current = { docId: doc.id, index: built }
    return built
  }, [doc])

  useEffect(() => {
    if (!index) return
    let alive = true
    setIndexed("indexing")
    embedIndex(index)
      .then((n) => alive && setIndexed(n == null ? "none" : "ready"))
      .catch(() => alive && setIndexed("none"))
    return () => {
      alive = false
    }
  }, [index])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns, busy])

  function bindDoc(nextId: string) {
    if (!module) return
    const views = (module.views ?? []).map((v) =>
      v.id === view.id ? { ...v, config: { ...v.config, docsChatDocId: nextId } } : v,
    )
    updateModule(module.id, { views })
  }

  async function pick(file: File | undefined | null) {
    setUploadError("")
    if (!file) return
    if (!/\.(md|markdown|txt|pdf)$/i.test(file.name)) {
      setUploadError("This room reads .md, .markdown, .txt, and .pdf files.")
      return
    }
    setReading(true)
    try {
      const { name, kind, pages } = await fileToPages(file)
      const result = addDoc(name, kind, pages)
      if (result.error) {
        setUploadError(result.error)
        return
      }
      bindDoc(result.id)
    } catch {
      setUploadError("That file could not be read.")
    } finally {
      setReading(false)
    }
  }

  function jumpTo(citation: Citation) {
    setActiveChunk(citation.chunkId)
    document.getElementById(anchorFor(citation.chunkId))?.scrollIntoView({ behavior: "smooth", block: "start" })
    window.setTimeout(() => setActiveChunk(null), 2400)
  }

  async function send(text: string) {
    const question = text.trim()
    if (!question || !doc || !index || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError("")
    setDraft("")
    appendTurn(doc.id, { id: uid(), role: "user", text: question, citations: [], at: new Date().toISOString() })
    const history = turns.slice(-6).map((t) => ({ role: t.role, text: t.text }))
    try {
      const hits = await retrieve(index, question)
      const passages: Passage[] = hits.slice(0, DOCSCHAT_K).map((hit, i) => ({
        index: i + 1,
        chunkId: hit.chunk.id,
        page: hit.chunk.page,
        heading: hit.chunk.heading,
        text: hit.chunk.text,
      }))
      const answer = await docsAsk(question, history, passages)
      const citations: Citation[] = answer.citations
        .map((n) => passages[n - 1])
        .filter((p): p is Passage => Boolean(p))
        .map((p) => ({ chunkId: p.chunkId, page: p.page, heading: p.heading, text: p.text }))
      appendTurn(doc.id, { id: uid(), role: "assistant", text: answer.answer, citations, at: new Date().toISOString() })
    } catch (err) {
      const message =
        err instanceof DocsOffline
          ? "No local model is available to answer. Start Ollama (for example `ollama run llama3.2`), then ask again."
          : "The answer could not be retrieved. Try again."
      appendTurn(doc.id, { id: uid(), role: "assistant", text: message, citations: [], at: new Date().toISOString(), error: "model" })
      setError("model")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  function replaceDoc() {
    if (doc) {
      removeDoc(doc.id)
      bindDoc("")
    }
    fileRef.current?.click()
  }

  function removeCurrent() {
    if (!doc) return
    removeDoc(doc.id)
    bindDoc("")
  }

  if (!doc) {
    return (
      <div
        className="dc dc-empty"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void pick(e.dataTransfer.files?.[0])
        }}
      >
        <input ref={fileRef} type="file" accept={SUPPORTED} hidden onChange={(e) => void pick(e.target.files?.[0])} />
        <section className="dc-drop">
          <h2 className="dc-title">Chat with a document</h2>
          <p className="dc-quiet">Drop a .md or .pdf here, or choose one. It stays open beside the chat, and every answer cites the passages it used.</p>
          <div className="dc-row">
            <Cap primary disabled={reading} onClick={() => fileRef.current?.click()}>
              {reading ? "Reading…" : "Choose a file"}
            </Cap>
          </div>
          {uploadError ? <p className="dc-error" role="alert">{uploadError}</p> : null}
        </section>
      </div>
    )
  }

  return (
    <div className={`dc ${docOpen ? "" : "is-chat-only"}`}>
      <input ref={fileRef} type="file" accept={SUPPORTED} hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <section className="dc-doc">
        <header className="dc-head">
          <div className="dc-head-row">
            <h2 className="dc-title">{doc.name}</h2>
            <div className="dc-row">
              <Cap disabled={busy} onClick={replaceDoc}>New</Cap>
              <Cap onClick={removeCurrent}>Remove</Cap>
            </div>
          </div>
          <p className="dc-quiet">
            {doc.kind === "pdf" ? "PDF" : "Markdown"} · {doc.pages.length} page{doc.pages.length === 1 ? "" : "s"}
            {indexed === "indexing" ? " · indexing…" : indexed === "ready" ? " · semantic search ready" : indexed === "none" ? " · keyword search" : ""}
          </p>
        </header>
        <div className="dc-doc-scroll">
          {index?.chunks.map((chunk) => {
            const active = activeChunk === chunk.id
            return (
              <section key={chunk.id} id={anchorFor(chunk.id)} className={`dc-chunk${active ? " is-active" : ""}`}>
                <p className="dc-kicker">
                  p.{chunk.page}
                  {chunk.heading ? ` · ${chunk.heading}` : ""}
                </p>
                {doc.kind === "markdown" ? (
                  <div className="dc-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(chunk.text) }} />
                ) : (
                  <p className="dc-text">{chunk.text}</p>
                )}
              </section>
            )
          })}
        </div>
      </section>

      <section className="dc-chat">
        <header className="dc-head">
          <div className="dc-head-row">
            <h2 className="dc-title">Chat</h2>
            <div className="dc-row">
              <Cap pressed={docOpen} title="Show or hide the document" onClick={() => setDocOpen((v) => !v)}>
                Doc
              </Cap>
              {turns.length ? (
                <Cap disabled={busy} onClick={() => clearTurns(doc.id)}>Clear</Cap>
              ) : null}
            </div>
          </div>
          <p className="dc-quiet">Answers are grounded in this document and cite their passages.</p>
        </header>
        <div ref={logRef} className="dc-log">
          {turns.length === 0 ? (
            <div className="dc-suggest">
              <p className="dc-quiet">Ask anything about this document.</p>
              <div className="dc-row">
                <Cap onClick={() => void send("Summarize this document.")}>Summarize it</Cap>
                <Cap onClick={() => void send("What are the main points?")}>Main points</Cap>
                <Cap onClick={() => void send("What does it say about the key terms?")}>Key terms</Cap>
              </div>
            </div>
          ) : null}
          {turns.map((turn) => (
            <Turn key={turn.id} turn={turn} onJump={jumpTo} />
          ))}
          {busy ? <p className="dc-quiet dc-thinking">Thinking…</p> : null}
          {error === "model" ? <p className="dc-error">The model did not answer. See the note above.</p> : null}
        </div>
        <div className="dc-compose">
          <textarea
            className="dc-field"
            value={draft}
            placeholder={busy ? "Answering…" : "Ask about this document…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                void send(draft)
              }
            }}
          />
          <div className="dc-row dc-compose-row">
            <Cap primary disabled={busy || !draft.trim()} onClick={() => void send(draft)}>
              {busy ? "Answering…" : "Send"}
            </Cap>
          </div>
        </div>
      </section>
    </div>
  )
}

function Turn({ turn, onJump }: { turn: ChatTurn; onJump: (citation: Citation) => void }) {
  if (turn.role === "user") {
    return (
      <div className="dc-bubble is-me">
        <span className="dc-who">You</span>
        <p className="dc-text">{turn.text}</p>
      </div>
    )
  }
  return (
    <div className="dc-bubble">
      <span className="dc-who">Document</span>
      <p className="dc-text">{turn.text}</p>
      {turn.citations.length ? (
        <ul className="dc-cites">
          {turn.citations.map((cite, i) => (
            <li key={`${cite.chunkId}-${i}`}>
              <button type="button" className="dc-cite" onClick={() => onJump(cite)} title="Jump to this passage">
                <span className="dc-cite-n">[{i + 1}]</span>
                <span className="dc-cite-body">
                  <span className="dc-kicker">
                    p.{cite.page}
                    {cite.heading ? ` · ${cite.heading}` : ""}
                  </span>
                  <span className="dc-cite-text">{excerpt(cite.text)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
