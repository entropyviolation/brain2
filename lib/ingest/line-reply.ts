/**
 * lib/ingest/line-reply.ts — The Line Reply BIMBY: a chat line sent as a reply to one earlier line
 *
 * Right-click any line in BIM chat (yours or BIM's) and pick **Reply to**. The well shows the line, and the next
 * line you send carries it (`useLineReply` → `useBimChatStore.send` → `sendToBim({ line })`).
 *
 * What it does today:
 *   - **A to-do the line made.** "need to find another usb-c to usb-c" was filed as "To do today: find another usb-c
 *     to usb-c". A reply to either line, "found one, headphones charging now", ticks that to-do off now and keeps
 *     your words on it as a dated note. "never mind, don't need it" takes it off To Do (not deleted) with the note.
 *     "doesn't need to be today, attach $99/year, add to expenses" keeps it a to-do, unschedules today, sets the
 *     price, and puts it on that list. Done or dropped is read in code; with LLM on, an unsure read asks the small model once.
 *   - **An "Open loop:" cue.** Reply "I did", "sent it yesterday", or similar: the loop is marked done (`loop-reply.ts`)
 *     and matching to-dos close. Before 2026-12-17, "I did" alone did not count as done and loops had no model gate.
 *   - **Anything else** goes through the chat as usual, with the quoted line as what it answers (`lastBim`).
 *
 * The quoted line and the line it pairs with (your line's reply, or the line BIM's reply answered) are both read,
 * so either side of the exchange works.
 */
import { create } from "zustand"
import { taskScheduledOnDay } from "@/lib/date-utils"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { localDayKey } from "@/lib/reviews-store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { finishTodo } from "./apply-todos"
import { applyTodoAmend, readTodoAmend } from "./todo-amend"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { cueBody } from "./loop-reply-read"
import { closeLoopByWord, replyStillOn, replyToLoop } from "./loop-reply"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "bim", name: "line reply filing" } as const

export interface LineRef {
  id: string
  who: "you" | "bim"
  text: string
}

/** The line the next one you send replies to. In memory: a reload forgets it. Sending clears it. */
export const useLineReply = create<{ target: LineRef | null; set: (t: LineRef | null) => void }>()((set) => ({
  target: null,
  set: (target) => set({ target }),
}))

/** A short quote of a line for the well and the "re:" tag. */
export function quoteOf(text: string, max = 70): string {
  const one = text.replace(/\s+/g, " ").trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

export type Resolution = "done" | "dropped"

/** The first line of a recap (`lib/recap-bimby/render.ts`): "Yesterday, Monday, Nov 30: 215 rows from 11 sources". */
export const RECAP_HEAD = /^[^:\n]{3,40}: \d+ rows? from \d+ sources?\b/
/** Past this, a quoted line is too long to match a To Do by its words. */
const LONG_LINE = 600

/** Model yes/no when code is unsure. Returns null when it cannot tell or no model answered. */
export type ResolveGate = (reply: string, todo: string) => Promise<Resolution | "neither" | null>

export interface LineReplyResult {
  text: string
  route: string
  /** The to-do it changed. */
  taskId?: string
}

/** `trackingItemId()` in `lib/tracking-lists.ts`: the list item that mirrors a Tracking row. */
const TRACKING_MIRROR = "tracking-entry-"
/** "Done", "never mind", "found one" are short. A longer line, or one that opens a list, adds to the thing. */
const GATE_MAX = 160
const LIST_OPEN = /^\s*(?:[\^*•\-–]|\d+[.)]\s|also\b|and\b|plus\b|add\b)/i

const NOT_DONE = /\b(not yet|didn'?t|did not|couldn'?t|could not|can'?t find|cannot find|haven'?t|have not|still (need|looking|have to)|no luck|nope)\b/i
const DROPPED = /\b(never ?mind|nvm|don'?t need|do not need|no longer need|not needed|no need|forget (it|that)|scrap (it|that)|cancel(led)? (it|that)|skip (it|that))\b/i
/**
 * A hedge or a report of talk is never a done in code. On 2026-12-17 "lol that's funny because I think i did mention
 * that to a coding agent today" read "i did" as done, closed the loop and merged 48 to-dos. Such a line goes to the
 * model gate, or on as an ordinary line.
 */
const HEDGE = /\b(i think|i guess|maybe|probably|not sure|i believe|might have|may have|kind of|kinda|sort of|mention(ed)?|told|said|asked|talked)\b|\?/i
const DONE =
  /\b(found|got (one|it|a|an|them)|bought|ordered|picked (it )?up|grabbed|done|did (it|that)|I did(?=\s*(?:[.!,;]|$|\s+(?:it|that|already|yesterday|today|this|last)\b))|finished|fixed|sorted|handled|took care|completed|solved|called|booked|paid|sent|returned|cleaned|washed|dropped (it )?off|checked off|all set)\b|^(yes|yep|yup|ok|okay)\b.{0,12}$/i

/** Done, dropped, or unsure, from the words alone. */
export function readResolution(reply: string): Resolution | null {
  const t = reply.trim()
  if (DROPPED.test(t)) return "dropped"
  if (NOT_DONE.test(t)) return null
  if (HEDGE.test(t)) return null
  if (DONE.test(t)) return "done"
  return null
}

/** To-do names a reply line shows ("To do today: X", "To do: X", "On Next Actions: X", "Next actions · General: X"). */
export function todoNamesIn(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split("\n")) {
    const m = /^(?:To do today|To do|Next actions · [^:]+|On [^:]{1,40}):\s*(.+?)\.?$/i.exec(raw.trim())
    if (m?.[1]) out.push(m[1].trim())
  }
  return out
}

const STOP = new Set("a an the to of for and or my i me need needs want have has get go do some another one it this that on in at by with from".split(" "))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim()
const words = (s: string) => norm(s).split(" ").filter((w) => w && !STOP.has(w))

/**
 * The open to-do the quoted lines are about. A name BIM said back wins; else the open task whose title words are
 * mostly in the quoted text (at least two words, or one word that is the whole title). Today's To Do first.
 */
export function findTodo(texts: string[], now = new Date(), tasks: Task[] = useTaskStore.getState().tasks): Task | null {
  // A Tracking log's mirror item ("Logged: …") is never a To Do. On 2026-12-02 a reply adding more ideas to a
  // logged line took that log's mirror "Off To Do" (route REPLY · to-do dropped · model).
  // A Self-claim ("Asked to: send the forms", kept by the Loop keeper) is a belief, never a To Do: on 2026-12-14 a
  // reply to an open loop cue ticked the claim off and left the real to-dos open.
  const open = tasks.filter((t) => !t.completed && !t.hiddenFromTodo && t.type !== CLAIM_TYPE_ID && !t.id.startsWith(TRACKING_MIRROR) && itemTitleOrUntitled(t, "").trim())
  const names = texts.flatMap(todoNamesIn).map(norm)
  const rank = (t: Task) => (taskScheduledOnDay(t, now) ? 1 : 0)
  // Newest first among equals: the one the line just filed.
  const byNewest = [...open].reverse()
  for (const name of names) {
    const hit = byNewest.filter((t) => norm(itemTitleOrUntitled(t)) === name).sort((a, b) => rank(b) - rank(a))[0]
    if (hit) return hit
  }
  // A long line (a recap, a list read back) holds the words of many tasks; only a name it says back counts there.
  const said = new Set(texts.filter((t) => t.length <= LONG_LINE).flatMap(words))
  let best: { task: Task; score: number } | null = null
  for (const task of byNewest) {
    const title = words(itemTitleOrUntitled(task))
    if (!title.length) continue
    const hits = title.filter((w) => said.has(w)).length
    const share = hits / title.length
    if (share < 0.6 || (hits < 2 && title.length > 1)) continue
    const score = share + hits * 0.01 + rank(task) * 0.001
    if (!best || score > best.score) best = { task, score }
  }
  return best?.task ?? null
}

function clock(d: Date): string {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

function noteOn(task: Task, text: string, now: Date): void {
  const fresh = useTaskStore.getState().tasks.find((t) => t.id === task.id) ?? task
  const hh = String(now.getHours()).padStart(2, "0")
  const mm = String(now.getMinutes()).padStart(2, "0")
  const entry = { id: `note-${now.getTime().toString(36)}`, date: localDayKey(now), time: `${hh}:${mm}`, text }
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask({ ...fresh, noteLog: [entry, ...(fresh.noteLog ?? [])] }))
}

/**
 * Read a reply against the quoted line. Returns null when it changes nothing, so the line goes on through the chat.
 * `pair` is the other side of the exchange (your line's reply, or the line BIM's reply answered).
 */
export async function replyToLine(text: string, ref: LineRef & { pair?: string }, now = new Date(), gate?: ResolveGate): Promise<LineReplyResult | null> {
  // A reply to a recap is a correction to that day (the Recap BIMBY), never a To Do the recap happens to quote.
  if (RECAP_HEAD.test(ref.text) || RECAP_HEAD.test(ref.pair ?? "")) return null
  // A reply to an "Open loop:" cue closes the loop and the to-dos that are its errand (`loop-reply.ts`).
  const cue = [ref.text, ref.pair ?? ""].find((t) => cueBody(t))
  if (cue) {
    // "close this", "never mind", "not a loop": the loop closes and no To Do is touched.
    const shut = closeLoopByWord(text, cue, now)
    if (shut) return shut
    let how: Resolution | null = readResolution(text)
    let by = "code"
    const loopLabel = cueBody(cue) ?? cue
    if (!how && gate && !NOT_DONE.test(text) && text.trim().length <= GATE_MAX && !LIST_OPEN.test(text)) {
      const asked = await gate(text, loopLabel).catch(() => null)
      if (asked === "done") {
        how = "done"
        by = "model"
      }
    }
    const closed = replyToLoop(text, cue, now, how)
    if (closed) return { ...closed, route: closed.route.replace("· code", `· ${by}`) }
    const kept = replyStillOn(text, cue, now, how === "done")
    if (kept) return kept
  }
  const task = findTodo([ref.text, ref.pair ?? ""].filter(Boolean), now)
  if (!task) return null
  const name = itemTitleOrUntitled(task)
  // A reply to a cue never amends some other to-do the cue's words happen to match.
  const amend = cue ? null : readTodoAmend(text)
  if (amend) {
    const out = applyTodoAmend(task, amend, text, now)
    return { text: out.lines.join("\n"), route: "REPLY · to-do amended · code", taskId: task.id }
  }
  let how: Resolution | null = readResolution(text)
  let by = "code"
  if (!how && gate && !NOT_DONE.test(text) && text.trim().length <= GATE_MAX && !LIST_OPEN.test(text)) {
    const asked = await gate(text, name).catch(() => null)
    if (asked === "done" || asked === "dropped") {
      how = asked
      by = "model"
    }
  }
  if (!how) return null
  if (how === "done") {
    finishTodo(task.id, now, false, now)
    noteOn(task, text, now)
    return { text: `Done: ${name} · ${clock(now)}\nNoted on it: ${text}`, route: `REPLY · to-do done · ${by}`, taskId: task.id }
  }
  const fresh = useTaskStore.getState().tasks.find((t) => t.id === task.id) ?? task
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask({ ...fresh, hiddenFromTodo: true }))
  noteOn(task, text, now)
  return { text: `Off To Do: ${name}\nNoted on it: ${text}`, route: `REPLY · to-do dropped · ${by}`, taskId: task.id }
}
