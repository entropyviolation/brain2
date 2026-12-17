/**
 * lib/doc-ask-bimby/run.ts — One turn with the Doc Ask BIMBY, and its saved threads
 *
 * Asks the local model the way BIM chat finds it (`chatCrew`, `ollamaCall`),
 * temperature 0.3. No model, a model error, or a bad reply gives the code
 * answer, with the reason in the Trace. A secret page gets only the code
 * answer while chat secrets are off.
 *
 * Threads are kept per document on this device (localStorage
 * `brain2-doc-ask-threads`), 40 lines each, and a copy is posted to `/api/bimby-threads` for the nightly loop.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { pushSideThread } from "@/lib/bimby-side-sync"
import { persistKey } from "@/lib/storage-keys"
import type { DigestNotes } from "./digest"
import { checkReply, DOC_ASK_SCHEMA, docAskPrompt, docFacts, scriptAnswer, type DocAskLine, type DocFact } from "./ask"

export const DOC_ASK_THREADS_KEY = persistKey("doc-ask-threads")
export const MAX_DOC_THREAD = 40

export interface DocAskModel {
  call: ModelCall | null
  ladder: string[]
}

async function liveModel(): Promise<DocAskModel> {
  const crew = await chatCrew().catch(() => null)
  return crew ? { call: ollamaCall(crew.main, undefined, { fresh: true }), ladder: [crew.main] } : { call: null, ladder: [] }
}

const lineId = () => `da-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** One answer. Never throws: a down model gives the code answer, with the reason in `thought`. */
export async function askDoc(input: {
  title: string
  html: string
  thread: readonly DocAskLine[]
  said: string
  /** True when the page is secret and chat secrets are off: no model sees it. */
  secret?: boolean
  facts?: readonly DocFact[]
  /** The page's digest notes, when it has some (`digest-run.ts`). */
  digest?: DigestNotes
  model?: DocAskModel
}): Promise<DocAskLine> {
  const started = Date.now()
  const title = input.title.trim() || "this document"
  const facts = input.facts ?? docFacts(input.html)
  const at = () => new Date().toISOString()
  const code = (why: string): DocAskLine => {
    const r = scriptAnswer(facts, input.said, input.thread)
    return { id: lineId(), who: "bimby", text: r.answer, cites: r.cites, thought: `${why} ${r.thought}`.trim(), by: "code", ms: Date.now() - started, at: at() }
  }
  if (input.secret) return code("This document is secret and chat secrets are off, so no model saw it.")
  if (!facts.length) return code("")
  const model = input.model ?? (await liveModel())
  if (!model.call || !model.ladder.length) return code("No local model answered.")
  const { system, user, read } = docAskPrompt(title, facts, input.thread, input.said, input.digest)
  let why = ""
  for (const name of model.ladder) {
    try {
      const raw = await model.call({ model: name, system, user, schema: DOC_ASK_SCHEMA, maxTokens: 900, temperature: 0.3 })
      const c = checkReply(raw, facts)
      if (c.ok) return { id: lineId(), who: "bimby", text: c.value.answer, cites: c.value.cites, thought: c.value.thought, read, by: "model", model: name, ms: Date.now() - started, at: at() }
      why = `${name}: ${c.why}.`
    } catch (error) {
      why = `${name}: ${error instanceof Error ? error.message : String(error)}.`
    }
  }
  return code(why)
}

// ---------------------------------------------------------------- threads

function readAll(): Record<string, DocAskLine[]> {
  try {
    const raw = localStorage.getItem(DOC_ASK_THREADS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

export function loadDocThread(docId: string): DocAskLine[] {
  const lines = readAll()[docId]
  const kept = Array.isArray(lines) ? lines.filter((l) => l && typeof l.text === "string" && (l.who === "you" || l.who === "bimby")) : []
  if (kept.length) pushSideThread("doc-ask", docId, kept)
  return kept
}

export function saveDocThread(docId: string, lines: readonly DocAskLine[]): void {
  try {
    const all = readAll()
    if (lines.length) all[docId] = lines.slice(-MAX_DOC_THREAD)
    else delete all[docId]
    localStorage.setItem(DOC_ASK_THREADS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the thread lives while the panel is open.
  }
  pushSideThread("doc-ask", docId, lines)
}

export { lineId as docAskLineId }
