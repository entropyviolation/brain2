/**
 * lib/reference-bimby/run.ts — The Notes BIMBY in BIM chat: keep a paste, answer from it, attach it to items
 *
 * A pasted page ("how can i make the ollama server run on my macbook 24/7 …" and its answer) is kept word for word
 * as a Doc in Docs → BIM NOTES. Nothing is logged and no tracking is read from it. Later, "what were the options for
 * keeping my mac always on?" finds the note by its words and the Doc Ask BIMBY answers from its paragraphs (the
 * main chat model, or the best paragraphs in code with LLM off). "Attach that to Brain2" links the doc to the item
 * and puts the note on the item's Notes log.
 *
 * Two lanes: `notes` (early: keep, attach, list, forget, and a follow-up on the note just used) and `notes-ask`
 * (late: a cold question, only when a note covers it well). Never throws.
 */
"use client"

import { askDoc } from "@/lib/doc-ask-bimby/run"
import { docFacts, type DocAskLine } from "@/lib/doc-ask-bimby/ask"
import { getPersistedDoc, previewDocBody, putPersistedDoc, taskToPersistedDoc } from "@/lib/doc-persist"
import { bodyToEditorHtml } from "@/lib/doc-html"
import { findItemsNamed } from "@/lib/item-show-bimby/run"
import { itemTitle } from "@/lib/item-utils"
import { makeNoteEntry } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { runAsAction } from "@/lib/action-history"
import { NOTE_ATTR, NOTE_TYPE_ID } from "@/lib/note-types"
import { withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { coverage, isQuestion, pasteMarkdown, questionOf, readNotAbout, readNotesAsk, strongMatch, titleOf, type NotesAsk } from "./read"
import { readLastAsk } from "@/lib/ops-bimby/last"
import { namedIn } from "@/lib/ops-bimby/ask"
import { isOperation } from "@/lib/operations"

/** The Docs folder kept notes go in. */
export const NOTES_FOLDER = "BIM NOTES"
/** Marks a doc as a kept note BIM answers from. Its value is where it came from. */
export const KEPT_ATTR = "keptFrom"
/** The paste word for word, so the phone and the Mac read the same note (the doc body is kept per device). */
export const KEPT_TEXT_ATTR = "keptText"
const KEPT_TEXT_MAX = 16_000

/** "Remember this" alone waits this long for the paste. */
export const PASTE_WAIT_MS = 15 * 60_000
/** "Attach that to …" means the note kept within this long. */
export const ATTACH_MS = 30 * 60_000
/** A question right after a note was kept or used may lean on it ("and option b?"). */
export const FOLLOW_MS = 10 * 60_000

export interface NotesReply {
  text: string
  route: string
  /** After a "that note is not about X" fix: the question to ask again of the other lanes. */
  reask?: string
  choices?: { label: string; text: string }[]
  evidence?: string[]
  /** The note's doc, drawn as an item card on keep. */
  show?: { title: string; itemIds: string[] }
}

type Touch = { docId: string; at: number; kind: "keep" | "answer" }
let last: Touch | null = null
let waiting: { at: number; target?: string } | null = null
const threads = new Map<string, DocAskLine[]>()

/** Names a kept note is not about, said by you after a wrong answer ("that's not brain2"). Lower case. */
export const NOT_ABOUT_ATTR = "keptNotAbout"
/** What you said a kept note is about instead ("the tide clock app"). */
export const ABOUT_ATTR = "keptAbout"

/** True when you said this note is not about a name the question says. */
export function noteRuledOut(note: Pick<Task, "attributes">, question: string): boolean {
  const not = note.attributes?.[NOT_ABOUT_ATTR]
  if (!Array.isArray(not) || !not.length) return false
  const q = ` ${question.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ")} `
  return not.some((n) => typeof n === "string" && n && q.includes(` ${n.toLowerCase()} `))
}

/** When you last worked on something is in Tracking, never in what a page says (`lib/ops-bimby/last.ts`). */
const asksWhenWorked = (question: string) => !!readLastAsk(question)

/** Notes kept in BIM chat in the last `ms`, oldest first ("add all this to it"). */
export function notesKeptWithin(ms: number, now: Date, all: readonly Task[] = tasks()): Task[] {
  return keptNotes(all)
    .filter((n) => now.getTime() - new Date(n.createdAt).getTime() <= ms)
    .reverse()
}

export function resetNotesForTests(): void {
  last = null
  waiting = null
  threads.clear()
}

const tasks = (): Task[] => withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat"))

/** Every kept note BIM answers from, newest first. */
export function keptNotes(all: readonly Task[] = tasks()): Task[] {
  return all
    .filter((t) => t.type === NOTE_TYPE_ID && typeof t.attributes?.[KEPT_ATTR] === "string" && !t.completed)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()

/** The note's words: the paste when kept, else the doc body. */
export function noteText(doc: Task): string {
  const kept = doc.attributes?.[KEPT_TEXT_ATTR]
  return typeof kept === "string" && kept ? kept : plain(doc.body ?? "")
}

const dayOf = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })

const say = (text: string, route: string, extra: Partial<NotesReply> = {}): NotesReply => ({ text, route: `NOTES · ${route} · code`, ...extra })

// ---------------------------------------------------------------- keep

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Items the paste names by title (never a doc, never a done item), longest title first, plus Brain2, up to 3. */
export function itemsNamedIn(body: string, all: readonly Task[] = tasks()): Task[] {
  const out: Task[] = []
  const seen = new Set<string>()
  const add = (t: Task) => {
    const key = itemTitle(t).toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(t)
  }
  const named = all
    .filter((t) => t.type !== NOTE_TYPE_ID && !t.completed)
    .filter((t) => {
      const title = itemTitle(t)
      return title.length >= 4 && title.length <= 40 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(title)}(?![\\p{L}\\p{N}])`, "iu").test(body)
    })
    .sort((a, b) => itemTitle(b).length - itemTitle(a).length)
  for (const t of named) add(t)
  // Brain2 is where most of what gets pasted is for, so it is always one tap away.
  const brain2 = all.find((t) => t.type !== NOTE_TYPE_ID && !t.completed && /^brain2$/i.test(itemTitle(t)))
  if (brain2) add(brain2)
  return out.slice(0, 3)
}

function keepNote(body: string, now: Date, target: string | undefined): NotesReply {
  const title = titleOf(body)
  const question = questionOf(body)
  const html = bodyToEditorHtml(pasteMarkdown(body))
  const id = `doc_note_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const doc: Task = {
    id,
    description: title,
    type: NOTE_TYPE_ID,
    stage: "list",
    createdAt: now,
    completed: false,
    lists: [],
    body: previewDocBody(html),
    attributes: {
      [NOTE_ATTR.status]: "evergreen",
      [NOTE_ATTR.folder]: NOTES_FOLDER,
      [NOTE_ATTR.updatedAt]: now.toISOString(),
      ...(question ? { [NOTE_ATTR.summary]: question } : {}),
      [KEPT_ATTR]: "bim-chat",
      [KEPT_TEXT_ATTR]: body.slice(0, KEPT_TEXT_MAX),
    },
    links: [],
    tags: ["docs", "bim-note"],
  }
  withItemWriteSource({ surface: "agent", name: "Notes BIMBY" }, () => runAsAction("BIM: keep note", () => useTaskStore.getState().addTask(doc)))
  void putPersistedDoc(taskToPersistedDoc(doc, html)).catch(() => {})
  last = { docId: id, at: now.getTime(), kind: "keep" }
  waiting = null

  const lines = [`Kept “${title}” word for word in Docs → ${NOTES_FOLDER}. Nothing was logged.`]
  let attached: string | null = null
  if (target) {
    const hit = findItemsNamed(target, tasks().filter((t) => t.id !== id && t.type !== NOTE_TYPE_ID))
    if (hit.length === 1) attached = attachNote(doc, hit[0]!, now)
    else lines.push(hit.length ? `More than one item is called ${target}. Say “attach that to …” with the full name.` : `I don't have an item called ${target}. Say “attach that to …” with another name.`)
  }
  if (attached) lines.push(`On ${attached}'s Notes too.`)
  const offer = attached ? [] : itemsNamedIn(body, tasks().filter((t) => t.id !== id))
  lines.push("Ask me about it any time, in any words.")
  if (!attached) lines.push(offer.length ? "Attach it to an item?" : "Say “attach that to <item>” to put it on an item's Notes.")
  return say(lines.join("\n"), attached ? "kept + attached" : "kept", {
    show: { title, itemIds: [id] },
    ...(offer.length ? { choices: offer.map((t) => ({ label: `Attach to ${itemTitle(t)}`, text: `attach that to ${itemTitle(t)}` })) } : {}),
    evidence: [`Kept ${body.length.toLocaleString("en-US")} characters as a doc in ${NOTES_FOLDER}`, ...(question ? [`Answers: ${question}`] : [])],
  })
}

// ---------------------------------------------------------------- attach

const NOTE_ON_ITEM_MAX = 4000

/** Links the doc to the item (`about`) and puts the note on the item's Notes log. Returns the item's title. */
export function attachNote(doc: Task, item: Task, now: Date): string {
  const title = itemTitle(item)
  const text = noteText(doc)
  const body = text.length > NOTE_ON_ITEM_MAX ? `${text.slice(0, NOTE_ON_ITEM_MAX)}…\n(The rest is in Docs → ${NOTES_FOLDER}.)` : text
  const entry = makeNoteEntry(`${itemTitle(doc)}\n\n${body}`, { now })
  withItemWriteSource({ surface: "agent", name: "Notes BIMBY" }, () =>
    runAsAction("BIM: attach note", () => {
      const store = useTaskStore.getState()
      const freshDoc = store.tasks.find((t) => t.id === doc.id) ?? doc
      if (!(freshDoc.links ?? []).some((l) => l.targetId === item.id)) {
        store.updateTask({ ...freshDoc, links: [...(freshDoc.links ?? []), { id: `ln_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, relation: "about", targetId: item.id }] })
      }
      const freshItem = useTaskStore.getState().tasks.find((t) => t.id === item.id) ?? item
      if (entry) store.updateTask({ ...freshItem, noteLog: [...(freshItem.noteLog ?? []), entry] })
    }),
  )
  return title
}

/** The note "that" means: the one just kept or used, else the newest kept in the last half hour. */
function recentNote(now: Date): Task | null {
  const notes = keptNotes()
  if (last && now.getTime() - last.at <= ATTACH_MS) {
    const hit = notes.find((n) => n.id === last!.docId)
    if (hit) return hit
  }
  const newest = notes[0]
  return newest && now.getTime() - new Date(newest.createdAt).getTime() <= ATTACH_MS ? newest : null
}

function bestNote(words: string, notes: readonly Task[]): Task | null {
  let best: { note: Task; score: number } | null = null
  for (const note of notes) {
    const c = coverage(words, { title: itemTitle(note), text: noteText(note) })
    if (c.hits && (!best || c.score > best.score)) best = { note, score: c.score }
  }
  return best?.note ?? null
}

function attach(ask: Extract<NotesAsk, { kind: "attach" }>, text: string, now: Date): NotesReply | null {
  const note = ask.source ? bestNote(ask.source, keptNotes()) : recentNote(now)
  if (!note) return null // "add that to Ada" with no note about: not ours.
  const items = tasks().filter((t) => t.type !== NOTE_TYPE_ID)
  const hit = findItemsNamed(ask.target, items)
  const strict = /^\W*(?:\w+[,\s]+)*?attach\b/i.test(text)
  if (!hit.length) return strict ? say(`I don't have an item called ${ask.target}. If it is under another name, say that name.`, "attach miss") : null
  if (hit.length > 1) {
    return say(`A few items match “${ask.target}”. Which one?`, "attach which", {
      choices: hit.slice(0, 4).map((t) => ({ label: itemTitle(t), text: `attach that to ${itemTitle(t)}` })),
    })
  }
  const title = attachNote(note, hit[0]!, now)
  last = { docId: note.id, at: now.getTime(), kind: last?.kind ?? "keep" }
  return say(`Attached “${itemTitle(note)}” to ${title}: it is on ${title}'s Notes, and the doc links to it.`, "attached", {
    evidence: [`Note: ${itemTitle(note)}`, `Item: ${title}`],
  })
}

// ---------------------------------------------------------------- answer

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

async function noteHtml(note: Task): Promise<string> {
  try {
    const rec = await getPersistedDoc(note.id)
    if (rec?.body) return rec.body
  } catch {
    /* no IndexedDB here (tests, a worker): read the kept words */
  }
  const kept = note.attributes?.[KEPT_TEXT_ATTR]
  return typeof kept === "string" && kept ? bodyToEditorHtml(pasteMarkdown(kept)) : (note.body ?? "")
}

/** One answer from one note, by the Doc Ask BIMBY. LLM off: its best paragraphs, in code. */
/** "The paragraphs do not mention …", no paragraph cited, or the code outline for words no paragraph has. */
const NOT_MENTIONED =
  /\b(?:do(?:es)?\s*n[o']?t|never)\s+(?:mention|say|cover|talk\s+about|include|contain|address|discuss)|\bno\s+(?:mention|information|info)\b|\bnot\s+(?:mentioned|covered|in\s+(?:the|this|your)\s+note)\b/i
export function notCovered(line: { text: string; cites?: string[]; thought?: string }): boolean {
  if (NOT_MENTIONED.test(line.text)) return true
  if (/no paragraph matches your words/i.test(line.thought ?? "")) return true
  return !(line.cites ?? []).length
}

async function answerFrom(note: Task, question: string, now: Date, llm: boolean): Promise<NotesReply | null> {
  const title = itemTitle(note)
  const html = await noteHtml(note)
  const facts = docFacts(html)
  const thread = threads.get(note.id) ?? []
  const line = await askDoc({ title, html, facts, thread, said: question, ...(llm ? {} : { model: { call: null, ladder: [] } }) })
  // The note does not cover the line: say nothing, so the other lanes read it. 2026-12-13: a told medicine
  // line was answered with "the paragraphs do not mention it".
  if (notCovered(line)) return null
  if (!llm && line.by === "code") line.thought = (line.thought ?? "").replace(/^No local model answered\.\s*/, "LLM is off. ")
  threads.set(note.id, [...thread, { who: "you" as const, text: question, at: now.toISOString() }, line].slice(-12))
  last = { docId: note.id, at: now.getTime(), kind: "answer" }
  const cited = (line.cites ?? []).map((id) => facts.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f)
  const by = line.by === "model" && line.model ? line.model : "code"
  return {
    text: `${line.text}\n\nFrom your note “${title}”, kept ${dayOf(note.createdAt)}.`,
    route: `NOTES · answer · ${by}`,
    evidence: [
      `Note: ${title} (Docs → ${NOTES_FOLDER}, kept ${dayOf(note.createdAt)})`,
      ...cited.map((f) => `${f.id}: ${clip(f.text, 180)}`),
      ...(line.thought ? [`Thought: ${clip(line.thought, 240)}`] : []),
    ],
  }
}

/**
 * Keep your word on the note: it is not about `notAbout` (never answered from for a question naming it again), and,
 * when you said what it is about and that is an operation, it goes on that operation's Notes. One undo step. The
 * question it wrongly answered is handed back (`reask`) so the other lanes can answer it.
 */
function ruleOut(note: Task, fix: { notAbout: string; about: string | null }, now: Date): NotesReply {
  const title = itemTitle(note)
  const thread = threads.get(note.id) ?? []
  const question = [...thread].reverse().find((l) => l.who === "you")?.text
  const ops = tasks().filter((t) => isOperation(t) && !t.completed)
  const op = fix.about ? (namedIn(fix.about, ops, itemTitle)?.op ?? null) : null
  const label = `BIM: note not about ${fix.notAbout}`
  runAsAction(label, () =>
    withItemWriteSource({ surface: "bim", name: "Notes BIMBY" }, () => {
      const fresh = useTaskStore.getState().tasks.find((x) => x.id === note.id)
      if (!fresh) return
      const prior = Array.isArray(fresh.attributes?.[NOT_ABOUT_ATTR]) ? (fresh.attributes![NOT_ABOUT_ATTR] as string[]) : []
      const notAbout = [...new Set([...prior, fix.notAbout.toLowerCase()])]
      useTaskStore.getState().updateTask({
        ...fresh,
        attributes: { ...(fresh.attributes ?? {}), [NOT_ABOUT_ATTR]: notAbout, ...(fix.about ? { [ABOUT_ATTR]: op ? itemTitle(op) : fix.about } : {}) },
      })
    }),
  )
  if (op) attachNote(useTaskStore.getState().tasks.find((x) => x.id === note.id) ?? note, op, now)
  last = null
  threads.delete(note.id)
  const about = op ? itemTitle(op) : fix.about
  return say(
    [
      `Got it: “${title}” is ${about ? `about ${about}, ` : ""}not ${fix.notAbout}. I won't answer ${fix.notAbout} questions from it again.`,
      ...(op ? [`It is on ${itemTitle(op)}'s Notes now, linked to the doc.`] : fix.about ? [`I have no operation called ${fix.about}, so it stays a loose note.`] : []),
    ].join("\n"),
    "ruled out",
    { evidence: [`Note: ${title}`, `Not about: ${fix.notAbout}`, ...(about ? [`About: ${about}`] : [])], ...(question ? { reask: question } : {}) },
  )
}

/** "and option b?", "what about the heat?", "explain more": after a note was kept or used, a question may lean on it. */
const LEANS = /^(?:and|so|but|what about|how about|explain|tell me more|more|go on|say more|which|why)\b/i

/** The `notes` lane: keep, wait for a paste, attach, list, forget, and a question about the note just used. */
export async function tryNotes(
  text: string,
  now: Date,
  opts: { llm?: boolean; isVerb?: (t: string) => boolean; /** A page another lane files (a flight booking): never kept unasked. */ notPaste?: (t: string) => boolean } = {},
): Promise<NotesReply | null> {
  const t = text.trim()
  if (!t) return null
  const isVerb = opts.isVerb ?? (() => false)

  if (waiting && now.getTime() - waiting.at > PASTE_WAIT_MS) waiting = null
  if (waiting) {
    if (/^(?:cancel|never\s*mind|nvm|stop|skip|no|nope|forget it)\.?$/i.test(t)) {
      waiting = null
      return say("Okay, nothing kept.", "cancelled")
    }
    if (isVerb(t) || (isQuestion(t) && t.length < 200)) waiting = null
    else if (t.length >= 20) return keepNote(t.replace(/^["“]\s*|\s*["”]$/g, ""), now, waiting.target)
  }

  const ask = readNotesAsk(t)
  if (ask && !(ask.kind === "keep" && !ask.said && (isVerb(t) || opts.notPaste?.(t)))) {
    switch (ask.kind) {
      case "keep":
        return keepNote(ask.body, now, ask.target)
      case "wait":
        waiting = { at: now.getTime(), ...(ask.target ? { target: ask.target } : {}) }
        return say("Paste it as your next message and I'll keep it word for word. (cancel to stop)", "waiting")
      case "attach": {
        const done = attach(ask, t, now)
        if (done) return done
        break
      }
      case "list": {
        const notes = keptNotes()
        if (!notes.length) return say("No kept notes yet. Paste a page, or say “remember this:” and paste it.", "list")
        const all = tasks()
        const on = (n: Task) => (n.links ?? []).map((l) => all.find((x) => x.id === l.targetId)).filter((x): x is Task => !!x).map(itemTitle)
        return say(
          [`Kept notes (${notes.length}), in Docs → ${NOTES_FOLDER}:`, ...notes.slice(0, 20).map((n) => `• ${itemTitle(n)}, ${dayOf(n.createdAt)}${on(n).length ? ` · on ${on(n).join(", ")}` : ""}`)].join("\n"),
          "list",
          { show: { title: "BIM notes", itemIds: notes.slice(0, 20).map((n) => n.id) } },
        )
      }
      case "forget": {
        const note = ask.words ? bestNote(ask.words, keptNotes()) : recentNote(now)
        if (!note) return say(ask.words ? `I have no kept note about ${ask.words}.` : "Which note? Say “forget the note about …”.", "forget")
        const fresh = useTaskStore.getState().tasks.find((x) => x.id === note.id)
        if (fresh) {
          const attrs = { ...(fresh.attributes ?? {}) }
          delete attrs[KEPT_ATTR]
          runAsAction("BIM: forget note", () => useTaskStore.getState().updateTask({ ...fresh, attributes: attrs }))
        }
        if (last?.docId === note.id) last = null
        return say(`I won't answer from “${itemTitle(note)}” anymore. The doc stays in Docs → ${NOTES_FOLDER}; delete it there to remove it.`, "forgot")
      }
    }
  }

  // "That's not even brain2, that's the tide clock app": the answer just given came from the wrong note.
  if (last?.kind === "answer" && now.getTime() - last.at <= FOLLOW_MS) {
    const fix = readNotAbout(t)
    const note = fix ? keptNotes().find((n) => n.id === last!.docId) : null
    if (fix && note) return ruleOut(note, fix, now)
  }

  // A question that leans on the note just kept or used.
  if (last && now.getTime() - last.at <= FOLLOW_MS && isQuestion(t) && !isVerb(t) && !asksWhenWorked(t)) {
    const note = keptNotes().find((n) => n.id === last!.docId)
    if (note && !noteRuledOut(note, t)) {
      const c = coverage(t, { title: itemTitle(note), text: noteText(note) })
      if (c.hits >= 1 || (last.kind === "answer" && LEANS.test(t))) return answerFrom(note, t, now, !!opts.llm)
    }
  }
  return null
}

/** The `notes-ask` lane: a question a kept note covers well ("what were the options for keeping my mac always on?"). */
export async function askNotes(text: string, now: Date, opts: { llm?: boolean } = {}): Promise<NotesReply | null> {
  const t = text.trim()
  if (!isQuestion(t) || asksWhenWorked(t)) return null
  const notes = keptNotes()
  if (!notes.length) return null
  let best: { note: Task; score: number } | null = null
  for (const note of notes) {
    if (noteRuledOut(note, t)) continue
    const c = coverage(t, { title: itemTitle(note), text: noteText(note) })
    if (!strongMatch(t, c)) continue
    if (!best || c.score > best.score) best = { note, score: c.score }
  }
  return best ? answerFrom(best.note, t, now, !!opts.llm) : null
}
