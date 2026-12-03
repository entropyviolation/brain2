/**
 * lib/learn-bimby/run.ts — The Learn BIMBY: a paste of what you learned, kept as items, links and facts
 *
 * Reached from the Google key on a chat line (`lookup.ts`) or a line that starts "learned:". One undo step writes:
 *   - a topic item on the **Learned** list, named for what you searched. Notes: the summary, your paste whole, and
 *     the search it came from. An item with the same name on that list gets the new notes instead.
 *   - one item per concept, with its gist as a note. A concept already in the vault by exact name (any list) is
 *     reused and gets the gist as a note. The topic links to each concept (`mentioned`), so the Links tab and BIM's
 *     graph walk from one to the other.
 *   - a told fact per concept ("what is X?" is answered from it, `bim-facts.ts`), and one for the topic summary.
 * The read is code (`read.ts`). With LLM on, a local model reads it too and the two are merged; a model that does
 * not answer in time leaves the code read.
 */
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { attachLatestUndoHooks, runAsAction } from "@/lib/action-history"
import { ensureCaptureTarget } from "@/lib/capture-target"
import { isClearedFromWork } from "@/lib/completion-status"
import { taskStoreMutators } from "@/lib/ingest/apply-capture"
import { factTokens, type Fact } from "@/lib/ingest/bim-facts"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { ItemNoteEntry, Task } from "@/lib/types"
import { googleUrl } from "./lookup"
import { mergeLearned, readLearned, type Learned } from "./read"

export const LEARNED_LIST = "Learned"

export type FactDraft = Omit<Fact, "id" | "toldAt">

export interface LearnDeps {
  tasks: () => readonly Task[]
  add: (t: Task) => void
  update: (t: Task) => void
  ensureList: (name: string) => { id: string; name: string }
  /** Keep these facts. Returns how to take them back out, for undo. */
  remember?: (facts: FactDraft[]) => { undo: () => void; redo: () => void } | null
  /** A local model read of the paste, or null. */
  modelRead?: (text: string, topic: string) => Promise<Partial<Learned> | null>
}

export interface LearnReply {
  text: string
  route: string
  /** The topic item, for the chat to open. */
  topicId: string
  undoLabel: string
}

const storeDeps: Omit<LearnDeps, "remember" | "modelRead"> = {
  tasks: () => useTaskStore.getState().tasks,
  add: (t) => useTaskStore.getState().addTask(t),
  update: (t) => useTaskStore.getState().updateTask(t),
  ensureList: (name) => {
    const made = ensureCaptureTarget({ category: name }, taskStoreMutators)
    const id = made.list?.id ?? made.listIds[0]!
    return useTaskStore.getState().lists.find((l) => l.id === id) ?? { id, name }
  },
}

const pad = (n: number) => String(n).padStart(2, "0")
let seq = 0
const uid = (p: string, now: Date) => `${p}_${now.getTime().toString(36)}_${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

function note(text: string, now: Date): ItemNoteEntry {
  return { id: uid("lb", now), date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, text }
}

function newItem(title: string, listId: string, now: Date, notes: ItemNoteEntry[]): Task {
  const base = { ...createScheduledTodoTask({ description: title, period: "day", date: now, tier: "A" }), createdAt: now }
  delete base.scheduledDate
  return { ...base, id: uid("learn", now), title, type: "item", scheduleable: false, lists: [listId], noteLog: notes }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The facts a read leaves in BIM's memory: one per concept, and the topic's summary. */
export function factsOf(learned: Learned): FactDraft[] {
  const out: FactDraft[] = []
  for (const c of learned.concepts) {
    const tokens = factTokens(c.name)
    if (tokens.length && c.gist) out.push({ kind: "note", label: c.name, tokens, text: `${c.name}: ${c.gist.replace(/[.!\s]+$/, "")}` })
  }
  const t = factTokens(learned.topic)
  if (t.length && learned.summary) out.push({ kind: "note", label: learned.topic, tokens: t, text: `${learned.topic}: ${learned.summary.replace(/[.!\s]+$/, "")}` })
  return out
}

/** File a read. Pure of models: give it a `Learned`. */
export function fileLearned(learned: Learned, raw: string, query: string, now: Date, deps: Partial<LearnDeps> = {}, how = "code"): LearnReply {
  const d = { ...storeDeps, ...deps }
  const label = `BIM: learned ${learned.topic.slice(0, 60)}`
  let topic!: Task
  let reused = false
  const made: string[] = []
  const had: string[] = []
  let kept: ReturnType<NonNullable<LearnDeps["remember"]>> = null
  const facts = factsOf(learned)

  runAsAction(label, () => {
    const list = d.ensureList(LEARNED_LIST)
    const live = d.tasks().filter((t) => !isClearedFromWork(t))
    const topicNotes = [
      ...(learned.summary ? [note(`Summary: ${learned.summary}`, now)] : []),
      note(raw.trim(), now),
      ...(query ? [note(`Looked up: ${query}\n${googleUrl(query)}`, now)] : []),
    ]
    const old = live.find((t) => (t.lists ?? []).includes(list.id) && same(itemTitle(t), learned.topic))
    topic = old ? { ...old, noteLog: [...(old.noteLog ?? []), ...topicNotes] } : newItem(learned.topic, list.id, now, topicNotes)
    reused = !!old

    const links = [...(topic.links ?? [])]
    for (const c of learned.concepts) {
      const there = live.find((t) => t.id !== topic.id && same(itemTitle(t), c.name))
      const gist = note(`From ${learned.topic}: ${c.gist}`, now)
      let id: string
      if (there) {
        d.update({ ...there, noteLog: [...(there.noteLog ?? []), gist] })
        id = there.id
        had.push(itemTitle(there))
      } else {
        const item = newItem(c.name, list.id, now, [gist])
        d.add(item)
        id = item.id
        made.push(c.name)
      }
      if (!links.some((l) => l.targetId === id)) links.push({ id: uid("lbl", now), relation: "mentioned", targetId: id })
    }
    topic = { ...topic, links }
    if (reused) d.update(topic)
    else d.add(topic)
    kept = d.remember?.(facts) ?? null
  })
  if (kept) {
    const k = kept as { undo: () => void; redo: () => void }
    attachLatestUndoHooks({ onUndo: k.undo, onRedo: k.redo })
  }

  const n = learned.concepts.length
  const out = [`Learned: ${learned.topic}.`]
  if (learned.summary) out.push(learned.summary)
  out.push("")
  out.push(reused ? `Added your paste to “${learned.topic}” on ${LEARNED_LIST}.` : `Kept “${learned.topic}” on ${LEARNED_LIST}, with your paste whole as its note.`)
  if (n) {
    out.push(`${n === 1 ? "1 concept" : `${n} concepts`} linked to it: ${learned.concepts.map((c) => c.name).join(", ")}.`)
    if (had.length) out.push(`Already items, now with a note from this: ${had.join(", ")}.`)
  }
  if (kept && facts.length) out.push(`In memory: ${facts.length === 1 ? "1 fact" : `${facts.length} facts`}. Ask me “what is ${learned.concepts[0]?.name ?? learned.topic}?” any time.`)
  out.push("", "Send undo to reverse it.")
  return {
    text: out.join("\n"),
    route: `LEARN · ${n} concept${n === 1 ? "" : "s"} · ${made.length} new · ${how}`,
    topicId: topic.id,
    undoLabel: label,
  }
}

/** Read a paste (code, and a model when given), then file it. */
export async function learnFrom(raw: string, query: string, now: Date, deps: Partial<LearnDeps> = {}): Promise<LearnReply> {
  const code = readLearned(raw, query)
  let model: Partial<Learned> | null = null
  if (deps.modelRead) {
    const slow = new Promise<null>((done) => setTimeout(() => done(null), 60_000))
    model = await Promise.race([deps.modelRead(raw, code.topic).catch(() => null), slow])
  }
  return fileLearned(mergeLearned(code, model), raw, query, now, deps, model ? "model + code" : "code")
}

/** The prompt and schema a local model reads a paste with. */
export const LEARN_PROMPT = {
  system:
    "The user pasted what they learned about a topic, often a search engine's AI summary. Pull out the ideas worth remembering. " +
    "concepts: the named ideas, terms, people, places or methods the text explains, each with a one-sentence gist in plain words, taken only from the text. " +
    "facts: standalone declarative sentences from the text worth keeping, each true without the others. summary: one or two sentences. " +
    "Never add anything the text does not say. No section words (Overview, Benefits, Examples) as concepts.",
  schema: {
    type: "object",
    properties: {
      summary: { type: "string" },
      concepts: { type: "array", items: { type: "object", properties: { name: { type: "string" }, gist: { type: "string" } }, required: ["name", "gist"] } },
      facts: { type: "array", items: { type: "string" } },
    },
    required: ["summary", "concepts", "facts"],
  },
}
