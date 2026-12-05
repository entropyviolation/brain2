/**
 * lib/doc-ask-bimby/digest-run.ts — Writing a page's digest, and keeping it
 *
 * `runDigest` walks the digest tree (`digest.ts`) part by part, then group by
 * group, and asks the main chat model for each note that is missing. The calls
 * are `background`: they wait while BIM chat or a Doc Ask question is running,
 * and only one background call runs at a time across windows. Each note is
 * saved as soon as it is written, so a stop (closing the panel, Pause, a down
 * model) loses at most the call in flight, and the next run picks up there.
 *
 * Kept per document on this device: localStorage `brain2-doc-ask-digests`,
 * the 12 most recently touched documents. A secret page is never digested
 * while chat secrets are off (the panel does not offer it).
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { persistKey } from "@/lib/storage-keys"
import type { DocFact } from "./ask"
import { checkNote, DIGEST_SCHEMA, digestProgress, digestTree, mergePrompt, partPrompt, treeKeys, type DigestNotes } from "./digest"

export const DOC_DIGESTS_KEY = persistKey("doc-ask-digests")
export const MAX_DIGESTS = 12
/** Abort reason for a stop that should pick up again when the panel next opens (closing it, switching page). */
export const DIGEST_RESUME = "resume-later"
/** Calls in a row that may fail before the run stops. */
const FAILS_TO_STOP = 3

export interface StoredDigest {
  notes: DigestNotes
  model?: string
  /** True while a run is meant to be going: a run cut by a reload picks up when the panel opens again. */
  running?: boolean
  at: string
}

function readAll(): Record<string, StoredDigest> {
  try {
    const raw = localStorage.getItem(DOC_DIGESTS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

export function loadDigest(docId: string): StoredDigest {
  const d = readAll()[docId]
  return d && typeof d === "object" && d.notes && typeof d.notes === "object" ? d : { notes: {}, at: "" }
}

export function saveDigest(docId: string, digest: StoredDigest | null): void {
  try {
    const all = readAll()
    if (digest) all[docId] = { ...digest, at: new Date().toISOString() }
    else delete all[docId]
    const keep = Object.entries(all)
      .sort((a, b) => (b[1].at ?? "").localeCompare(a[1].at ?? ""))
      .slice(0, MAX_DIGESTS)
    localStorage.setItem(DOC_DIGESTS_KEY, JSON.stringify(Object.fromEntries(keep)))
  } catch {
    // Storage full or off: the notes live while the panel is open.
  }
}

export interface DigestStep {
  done: number
  total: number
  /** Average time per call written this run, for an estimate. */
  msPerCall?: number
  /** The last error, when a call failed. */
  error?: string
}

export type DigestEnd = "ready" | "stopped" | "failed"

/** Writes the missing notes. Never throws. */
export async function runDigest(input: {
  docId: string
  title: string
  facts: readonly DocFact[]
  signal?: AbortSignal
  onStep?: (step: DigestStep, notes: DigestNotes) => void
  /** For tests; the default is the main chat model, as a background call. */
  model?: { call: ModelCall; name: string } | null
}): Promise<{ end: DigestEnd; error?: string }> {
  const { docId, facts, signal } = input
  const title = input.title.trim() || "this document"
  const tree = digestTree(facts)
  const stored = loadDigest(docId)
  // Notes for parts that are no longer in the page go.
  const live = new Set(treeKeys(tree))
  const notes: DigestNotes = Object.fromEntries(Object.entries(stored.notes).filter(([k]) => live.has(k)))
  let model = input.model
  if (model === undefined) {
    const crew = await chatCrew().catch(() => null)
    model = crew ? { call: ollamaCall(crew.main, signal, { fresh: true, background: true }), name: crew.main } : null
  }
  const save = (running: boolean) => saveDigest(docId, { notes, model: model?.name ?? stored.model, running, at: "" })
  if (!model) {
    save(false)
    return { end: "failed", error: "No local model answered." }
  }
  save(true)

  let fails = 0
  let error: string | undefined
  let spent = 0
  let calls = 0
  const step = () => {
    const p = digestProgress(tree, notes)
    input.onStep?.({ done: p.done, total: p.total, msPerCall: calls ? spent / calls : undefined, error }, notes)
  }
  step()
  for (const [level, nodes] of tree.entries()) {
    for (const [j, node] of nodes.entries()) {
      if (signal?.aborted) {
        save(signal.reason === DIGEST_RESUME)
        return { end: "stopped" }
      }
      if (notes[node.key]) continue
      if (node.children?.some((k) => !notes[k])) continue // A part below failed; the next run tries again.
      const prompt = level === 0 ? partPrompt(title, facts, node, j + 1, nodes.length) : mergePrompt(title, facts, node, notes)
      const started = Date.now()
      try {
        const note = checkNote(await model.call({ ...prompt, schema: DIGEST_SCHEMA, maxTokens: 260, temperature: 0.2 }))
        if (!note) throw new Error("empty note")
        notes[node.key] = note
        spent += Date.now() - started
        calls++
        fails = 0
        error = undefined
        save(true)
      } catch (e) {
        if (signal?.aborted) {
          save(signal.reason === DIGEST_RESUME)
          return { end: "stopped" }
        }
        error = e instanceof Error ? e.message : String(e)
        if (++fails >= FAILS_TO_STOP) {
          save(false)
          step()
          return { end: "failed", error }
        }
      }
      step()
    }
  }
  const ready = digestProgress(tree, notes).ready
  save(false)
  return ready ? { end: "ready" } : { end: "failed", error: error ?? "Some parts were not summed." }
}
