/**
 * components/Docs/doc-ask-panel.tsx — Chat with the open document (the Doc Ask BIMBY)
 *
 * The **Ask** key in the title row opens this panel beside the page. Ask about
 * the document; the answer comes from its own paragraphs and names the ones it
 * used. A paragraph key (`P3`) scrolls the page to it and marks it for a
 * moment. **Trace** shows who answered, how long it took, the model's thought
 * and the cited paragraphs in full. Logic: `lib/doc-ask-bimby/`.
 */
"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { X } from "lucide-react"
import { docBlocks, docFacts, starterQuestions, type DocAskLine } from "@/lib/doc-ask-bimby/ask"
import { askDoc, docAskLineId, loadDocThread, saveDocThread } from "@/lib/doc-ask-bimby/run"

const CITE_PAINT = "docs-ask-cite"
/** Kept here, not in the .css file: the build's CSS parser rejects `::highlight()`. */
const CITE_CSS = `::highlight(${CITE_PAINT}){background-color:rgba(70,120,110,.28)}`

type HighlightRegistry = { set: (k: string, v: unknown) => void; delete: (k: string) => void }
type HighlightCtor = new (...ranges: Range[]) => unknown

/** Scroll the live page to paragraph `id` ("P3") and mark it for two seconds. */
function showParagraph(id: string) {
  const surface = document.querySelector(".docs95 .docs-surface")
  const n = Number(id.replace(/^P/i, "")) - 1
  if (!surface || !(n >= 0)) return
  const el = docBlocks(surface)[n]
  if (!el) return
  el.scrollIntoView({ block: "center", behavior: "smooth" })
  const reg = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights
  const Highlight = (globalThis as { Highlight?: HighlightCtor }).Highlight
  if (!reg || !Highlight) return
  const range = document.createRange()
  range.selectNodeContents(el)
  reg.set(CITE_PAINT, new Highlight(range))
  window.setTimeout(() => reg.delete(CITE_PAINT), 2200)
}

export function DocAskPanel({
  docId,
  title,
  html,
  secret,
  onClose,
}: {
  docId: string
  title: string
  /** The page as it stands, unsaved keystrokes included. */
  html: string
  /** Secret page with chat secrets off: code answers only. */
  secret: boolean
  onClose: () => void
}) {
  const [lines, setLines] = useState<DocAskLine[]>([])
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [traceOpen, setTraceOpen] = useState<number | null>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const facts = useMemo(() => docFacts(html), [html])
  const byId = useMemo(() => new Map(facts.map((f) => [f.id, f])), [facts])
  const starters = useMemo(() => starterQuestions(facts), [facts])
  const name = title.trim() || "this document"

  useEffect(() => {
    setLines(loadDocThread(docId))
    setTraceOpen(null)
    inputRef.current?.focus()
  }, [docId])

  useEffect(() => {
    const el = screenRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines.length, busy])

  const send = async (text: string) => {
    const said = text.trim()
    if (!said || busy) return
    const you: DocAskLine = { id: docAskLineId(), who: "you", text: said, at: new Date().toISOString() }
    const withYou = [...lines, you]
    setLines(withYou)
    setDraft("")
    setBusy(true)
    const reply = await askDoc({ title: name, html, thread: lines, said, secret, facts })
    const next = [...withYou, reply]
    setLines(next)
    saveDocThread(docId, next)
    setBusy(false)
    inputRef.current?.focus()
  }

  return (
    <section className="docs-ask" role="complementary" aria-label={`Ask about ${name}`}>
      <style>{CITE_CSS}</style>
      <header className="docs-ask-head">
        <span className="docs-ask-plate">Ask this doc</span>
        <span className="docs-ask-count" title="Paragraphs the BIMBY can read">
          {facts.length} paragraphs
        </span>
        <span className="docs-ask-spacer" />
        {lines.length ? (
          <button
            type="button"
            className="docs-ask-key"
            data-no95
            onClick={() => {
              setLines([])
              saveDocThread(docId, [])
            }}
          >
            Clear
          </button>
        ) : null}
        <button type="button" className="docs-ask-key" data-no95 aria-label="Close Ask" title="Close" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </header>

      <div className="docs-ask-screen" ref={screenRef} aria-live="polite">
        {!lines.length ? (
          <div className="docs-ask-hello">
            <p>
              I have read {name}: {facts.length} {facts.length === 1 ? "paragraph" : "paragraphs"}.
              {secret ? " It is secret and chat secrets are off, so answers come from code, not a model." : ""}
            </p>
            <div className="docs-ask-starters">
              {starters.map((q) => (
                <button key={q} type="button" className="docs-ask-starter" data-no95 onClick={() => void send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {lines.map((line, i) =>
          line.who === "you" ? (
            <p key={line.id ?? i} className="docs-ask-line is-you">
              <span className="docs-ask-who">You</span>
              {line.text}
            </p>
          ) : (
            <div key={line.id ?? i} className="docs-ask-line is-bimby">
              <span className="docs-ask-who">Doc</span>
              <p className="docs-ask-text">{line.text}</p>
              {line.cites?.length ? (
                <div className="docs-ask-cites" aria-label="Paragraphs used">
                  {line.cites.map((id) => {
                    const f = byId.get(id)
                    return (
                      <button
                        key={id}
                        type="button"
                        className="docs-ask-cite"
                        data-no95
                        title={f ? `${f.heading ? `${f.heading} · ` : ""}${f.text}` : `${id} is no longer in the page`}
                        disabled={!f}
                        onClick={() => showParagraph(id)}
                      >
                        {id}
                      </button>
                    )
                  })}
                </div>
              ) : null}
              <button
                type="button"
                className="docs-ask-trace-key"
                data-no95
                aria-expanded={traceOpen === i}
                onClick={() => setTraceOpen(traceOpen === i ? null : i)}
              >
                {line.by === "model" ? (line.model ?? "model") : "code"}
                {typeof line.ms === "number" ? ` · ${(line.ms / 1000).toFixed(1)}s` : ""}
                {" · Trace"}
              </button>
              {traceOpen === i ? (
                <div className="docs-ask-trace">
                  {line.read ? <p className="docs-ask-trace-read">{line.read}</p> : null}
                  <p>{line.thought || "No thought kept."}</p>
                  {line.cites?.map((id) => {
                    const f = byId.get(id)
                    return f ? (
                      <p key={id} className="docs-ask-trace-fact">
                        [{id}] {f.heading ? `${f.heading} · ` : ""}
                        {f.text}
                      </p>
                    ) : null
                  })}
                </div>
              ) : null}
            </div>
          ),
        )}
        {busy ? <p className="docs-ask-line is-wait">Reading {facts.length} paragraphs…</p> : null}
      </div>

      <form
        className="docs-ask-form"
        onSubmit={(event) => {
          event.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          ref={inputRef}
          className="docs-ask-input"
          rows={2}
          value={draft}
          placeholder={`Ask about ${name}…`}
          aria-label={`Ask about ${name}`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(draft)
            } else if (event.key === "Escape") {
              event.preventDefault()
              onClose()
            }
          }}
        />
        <button type="submit" className="docs-ask-send" data-no95 disabled={busy || !draft.trim()}>
          Ask
        </button>
      </form>
    </section>
  )
}
