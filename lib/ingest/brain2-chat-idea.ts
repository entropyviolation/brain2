/**
 * lib/ingest/brain2-chat-idea.ts — Product bug/idea lines in a Brain2-focused BIM chat
 *
 * A sitting on the work ("working on brain2… the eventual idea is… Hypersoftware") is a note on the
 * Brain2 item and operation, and on any other item the line names. It is not a new Inbox item.
 * A bug or a fix request ("must fix on iOS", "you should be better at chatting") is still a list item.
 */
import { runAsAction } from "@/lib/action-history"
import { makeNoteEntry } from "@/lib/item-notes"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { isOperation } from "@/lib/operations"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
type TranscriptLine = { text: string; aboutLine?: { text: string }; aboutCard?: string }

const ABOUT =
  /\b(?:brain2(?::|\b)|bim\s+chat|bim\s+app|phone\s+keyboard|keyboard\s+on\s+the\s+phone|iphone\s+app)\b/i
const IDEA =
  /\b(?:bug|broken|crash|fix|feature|idea|wish|should(?:n't| not)|keyboard|button|ui\b|ux\b|glitch|regression)\b/i
const FEELING = /\b(?:feeling|feel\s+(?:so|really|kind)|mood:|lonely|anxious|depressed|sad|tired\s+of\s+life)\b/i
/** A question about the app is answered by the `keys` or `self` lane, never filed as an idea (2026-12-04). */
const QUESTION = /\?\s*$|^(?:what|whats|what'?s|where|how|which|who|when|why|is there|are there|can you tell|do you know)\b/i

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/[?.!]+$/, "")

export function chatIsAboutBrain2(lines: readonly TranscriptLine[]): boolean {
  const bits = lines
    .slice(-14)
    .flatMap((l) => [l.text, l.aboutLine?.text, l.aboutCard].filter((x): x is string => !!x))
  return bits.some((t) => ABOUT.test(t))
}

export function isBrain2IdeaLine(text: string): boolean {
  const t = text.trim()
  if (t.length < 8 || t.length > 320 || t.includes("\n\n")) return false
  if (FEELING.test(t) || /^(log:|inbox:)/i.test(t)) return false
  if (/^brain2:/i.test(t)) return false
  // "what's the hotkey to pull up bim chat" matched on “keyboard” and became an Inbox item (2026-12-04).
  if (QUESTION.test(t)) return false
  return IDEA.test(t)
}

/** The line itself names the app or its phone surface, so no Brain2 chat is needed around it. */
const SELF_ABOUT = /\b(?:brain2|bim\s+chat|bim\s+app|iphone\s+app|ios\s+(?:app|interface|keyboard|build|version)|on\s+ios)\b/i
/** Wider than `IDEA` because the line names the app: "you should be better at chatting", "it erases everything". */
const SELF_IDEA =
  /\b(?:bug|broken|crash(?:es|ed)?|fix|feature|idea|wish|should|better\s+at|needs?\s+to|must|interface|keyboard|button|ui|ux|glitch|regression|eras(?:e|es|ed|ing)|restarts?|starts?\s+over|freez(?:e|es|ing)|lag(?:s|gy)?|slow)\b/i

/**
 * A bug or idea line that names the app itself ("MUST FIX ON IOS: dictation erases everything", "… about brain2 and the
 * iOS interface for bim chat, you should be better at chatting"). Filed in any chat. A feeling word does not stop it
 * here: "super sad" about a bug is still the bug. Added 2026-12-14 from the nightly loop (both had gone to a dump or
 * the day's must).
 */
export function isSelfNamedBrain2Idea(text: string): boolean {
  const t = text.trim()
  if (t.length < 8 || t.length > 400 || t.includes("\n\n")) return false
  if (/^(log:|inbox:|brain2\s*:)/i.test(t) || QUESTION.test(t)) return false
  // "put everything into brain2" names the app as a place to file, not a thing to fix.
  return SELF_ABOUT.test(t) && SELF_IDEA.test(t)
}

/**
 * A sitting or a vision, not a ticket. "Working on brain2… happy about how it's going… the eventual idea is…
 * modules being apps. Hypersoftware." The word "idea" in that sentence is the vision, not a bug to file.
 * "Working on brain2" alone is an activity, not a vision: as a cue it took whole lines that also held a wake time, a
 * plan or a countdown away from the `filing` and `yield` lanes (2026-12-21).
 */
const PROGRESS =
  /\b(?:how\s+it(?:'s| is)\s+going|my\s+vision|the\s+(?:eventual\s+|whole\s+|big\s+)?idea\s+is|modules?\s+being|hypersoftware)\b/i
/** A concrete bug or a fix request stays a Brain2 list item. */
const BUG =
  /\b(?:must\s+fix|broken|crash(?:es|ed|ing)?|eras(?:e|es|ed|ing)|glitch|regression|\bbug\b|fix\s+on|should(?:n't| not)?\s+be\s+better|needs?\s+to\s+(?:fix|be)|keyboard|button|\bui\b|\bux\b)\b/i

export function isBrain2ProgressNote(text: string): boolean {
  const t = text.trim()
  if (t.length < 12 || t.length > 2000 || t.includes("\n\n")) return false
  if (/^(log:|inbox:|brain2\s*:)/i.test(t) || QUESTION.test(t)) return false
  if (BUG.test(t)) return false
  if (!/\bbrain2\b/i.test(t) && !/\bhypersoftware\b/i.test(t)) return false
  return PROGRESS.test(t)
}

const SKIP_TYPE = new Set(["person", "claim", "note"])
/** A title this common is not a specific piece of the work. */
const GENERIC = new Set(
  "brain2 brain app apps idea ideas vision computer program module modules room living background music thing things work working note notes info item items list lists chat bim".split(" "),
)

function hostsOf(tasks: readonly Task[]): Task[] {
  const titled = tasks.filter((t) => !t.completed && /^brain\s*2$/i.test(itemTitle(t).trim()))
  const op = titled.find((t) => isOperation(t))
  const item = titled.find((t) => !isOperation(t))
  return [op, item].filter((t): t is Task => !!t)
}

/** Other items the line names by title, outside a parenthetical place ("in the living room"). Longest first. */
export function brain2RelatedItems(text: string, tasks: readonly Task[], hosts: readonly Task[]): Task[] {
  const bare = text.replace(/\([^)]*\)/g, " ")
  const hostIds = new Set(hosts.map((t) => t.id))
  const hits: Task[] = []
  for (const task of tasks) {
    if (task.completed || hostIds.has(task.id) || SKIP_TYPE.has(task.type ?? "")) continue
    const title = itemTitle(task).trim()
    if (title.length < 4 || title.length > 60 || GENERIC.has(title.toLowerCase())) continue
    const re = new RegExp(`\\b${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")
    if (re.test(bare)) hits.push(task)
  }
  hits.sort((a, b) => itemTitle(b).length - itemTitle(a).length)
  const kept: Task[] = []
  for (const task of hits) {
    const name = itemTitle(task).toLowerCase()
    if (kept.some((k) => itemTitle(k).toLowerCase().includes(name))) continue
    kept.push(task)
    if (kept.length >= 4) break
  }
  return kept
}

export interface Brain2NoteResult {
  text: string
  /** The operation, or the item, so chat can open it. */
  openId?: string
  undoLabel?: string
}

/**
 * Puts the line on the Brain2 operation and the Brain2 item, and a Brain2 note on each other item the line
 * names. Nothing new is captured. Null when the line is not this kind of note.
 */
export function noteBrain2Progress(text: string, now: Date): Brain2NoteResult | null {
  if (!isBrain2ProgressNote(text)) return null
  const said = text.trim()
  const tasks = useTaskStore.getState().tasks
  const hosts = hostsOf(tasks)
  const related = brain2RelatedItems(said, tasks, hosts)
  if (!hosts.length && !related.length) return { text: "No Brain2 item or operation to put that on." }
  const undoLabel = "BIM: note on Brain2"
  withItemWriteSource({ surface: "agent", name: "BIM" }, () =>
    runAsAction(undoLabel, () => {
      const store = useTaskStore.getState()
      const write = (task: Task, note: string) => {
        const entry = makeNoteEntry(note, { now })
        const fresh = store.tasks.find((t) => t.id === task.id)
        if (!entry || !fresh) return
        if ((fresh.noteLog ?? []).some((n) => n.text === entry.text && n.date === entry.date)) return
        store.updateTask({ ...fresh, noteLog: [...(fresh.noteLog ?? []), entry] })
      }
      for (const host of hosts) write(host, said)
      for (const task of related) write(task, `Brain2: ${said}`)
    }),
  )
  const also = related.map((t) => itemTitle(t))
  const where = hosts.length ? "Brain2" : also.shift()!
  const tail = also.length ? ` Also on ${also.join(", ")}.` : ""
  return { text: `Noted on ${where}.${tail}`, openId: (hosts[0] ?? related[0])!.id, undoLabel }
}

/** True when an open task on the brain2 list already has the same words. */
export function brain2IdeaDuplicate(text: string): boolean {
  const key = norm(text)
  const list = useTaskStore.getState().lists.find((l) => /^brain2$/i.test(l.name.trim()))
  if (!list) return false
  return useTaskStore
    .getState()
    .tasks.some((t) => !t.completed && t.lists?.includes(list.id) && norm(itemTitle(t)) === key)
}