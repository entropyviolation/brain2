/**
 * lib/ops-bimby/ask.ts — Questions and status updates about an operation you have (pure)
 *
 * Why (2026-12-06, live): "how much time have i spent total working on <an operation>?" was answered from an old
 * note ("the document does not provide information"), and "for <an operation> i need to redo the inside insert and
 * add dedication, submit, and make invoice and everything else is done" was asked back as "log or question?". Both
 * name an operation; neither reached Operations.
 *
 * - **Which operation.** Its name's words, in order, somewhere in the line ("the lighthouse films" for Lighthouse Film).
 *   The longest name wins.
 * - **Question.** How much time (`time`), or where it stands (`status`). Only a question that asks one of those.
 * - **Update.** "I need to A, B and C" said after the name, and "everything else is done" (or "everything is
 *   done except A and B").
 */
import { nameWords } from "@/lib/operation-links"

export type OpsQuestion = "time" | "status"

export interface OpsUpdate {
  /** Each thing still to do, as said, capitalised. */
  todo: string[]
  /** "Everything else is done": check off every other open to-do and phase. */
  restDone: boolean
}

/**
 * The operation the line names: its name's words in order, or most of them ("the fall hours poster" for "Print
 * the fall hours poster": at least two words in a row and 60% of the name). A whole name beats a part, the longer
 * beats the shorter, and two operations named by the same part is no answer.
 */
export function namedIn<T>(text: string, ops: readonly T[], title: (t: T) => string): { op: T; at: number; end: number } | null {
  const said = wordsWithPlace(text)
  const words = said.map((w) => w.word)
  type Hit = { op: T; at: number; end: number; run: number; whole: boolean }
  let best: Hit | null = null
  let tie = false
  for (const op of ops) {
    const name = nameWords(title(op))
    if (!name.length || name.join("").length < 4) continue
    let hit: Hit | null = null
    // The longest run of the name's words, in order, that the line says in a row.
    for (let a = 0; a < name.length; a++) {
      for (let i = 0; i < words.length; i++) {
        let k = 0
        while (a + k < name.length && i + k < words.length && words[i + k] === name[a + k]) k++
        if (k && (!hit || k > hit.run)) hit = { op, at: said[i]!.at, end: said[i + k - 1]!.end, run: k, whole: k === name.length }
      }
    }
    if (!hit || (!hit.whole && (hit.run < 2 || hit.run < 0.6 * name.length))) continue
    const better = !best || (hit.whole && !best.whole) || (hit.whole === best.whole && hit.run > best.run)
    if (better) {
      best = hit
      tie = false
    } else if (best && hit.whole === best.whole && hit.run === best.run && !hit.whole) tie = true
  }
  return best && !tie ? { op: best.op, at: best.at, end: best.end } : null
}

/** `nameWords` for a whole line, keeping where each word sits. */
function wordsWithPlace(text: string): { word: string; at: number; end: number }[] {
  const out: { word: string; at: number; end: number }[] = []
  for (const m of text.matchAll(/[A-Za-z0-9’']+/g)) {
    const word = nameWords(m[0])[0]
    if (word) out.push({ word, at: m.index!, end: m.index! + m[0].length })
  }
  return out
}

const ASKING = /\?\s*$|^\s*(?:so\s+|and\s+|ok(?:ay)?\s+|hey\s+|bim\s+)?(?:how|what|what'?s|whats|where|when|which|is|am|are|did|do|does|have|has|tell\s+me|show\s+me|give\s+me)\b/i
const TIME = /\b(?:how\s+(?:much|many|long)|total|in\s+all|so\s+far)\b[^?]*\b(?:time|hours?|hrs?|minutes?|mins?|spent|worked|working|put\s+in(?:to)?)\b|\b(?:time|hours?)\s+(?:have\s+i\s+|did\s+i\s+)?(?:spent|logged|put\s+in(?:to)?)\b/i
const STATUS = /\b(?:status|progress|how\s+far|how\s+close|where\s+(?:am\s+i|are\s+we|is\s+it|do\s+i\s+stand|things\s+stand)|what'?s\s+left|what\s+is\s+left|left\s+to\s+do|still\s+(?:need|have)\s+to|next\s+step|what'?s\s+next|what\s+is\s+next|done\s+yet|finished\s+yet|how'?s\b[^?]*\bgoing|how\s+is\b[^?]*\bgoing|what\s+do\s+i\s+(?:still\s+)?(?:need|have)\s+to\s+do)\b/i

/** A question about the operation's time or where it stands. Null for any other line. */
export function readOpsQuestion(text: string): OpsQuestion | null {
  const t = text.trim()
  if (!t || t.length > 240 || !ASKING.test(t)) return null
  if (TIME.test(t)) return "time"
  if (STATUS.test(t)) return "status"
  return null
}

const RANK_OPS = /\b(?:operations?|projects?|ops)\b/i
const RANK_MOST = /\b(?:most|longest|biggest|top|ranked?|ranking|rank\s+(?:my|the)|sorted|by\s+(?:time|hours))\b/i
const RANK_LEAST = /\b(?:least|fewest|shortest|smallest|neglected)\b/i
const RANK_TIME = /\b(?:time|hours?|hrs?|minutes?|spent|work|worked|working|put\s+in(?:to)?|logged)\b/i

/**
 * "What operation have I spent the most time on?", "which projects did I work on least", "rank my operations by
 * hours": the time question asked across every operation, not of one. Why (2026-12-06, live): it went to the
 * model ladder with no model up, and the Passing BIMBY noted "what operation have" as an activity.
 */
export function readOpsRanking(text: string): "most" | "least" | "all" | null {
  const t = text.trim()
  if (!t || t.length > 200 || !(ASKING.test(t) || /^\s*(?:rank|sort|list|show)\b/i.test(t)) || !RANK_OPS.test(t) || !RANK_TIME.test(t)) return null
  if (RANK_LEAST.test(t)) return "least"
  if (RANK_MOST.test(t)) return "most"
  // "how much time have i spent on each operation", "time on all my operations".
  if (/\b(?:each|every|all\s+(?:my|the|of\s+my)?|per)\s+(?:operation|project|op)s?\b|\b(?:operations?|projects?)\s+by\s+time\b/i.test(t)) return "all"
  return null
}

/** What may come before the name: "for the", "ok so on my", "update:". */
const HEAD = /^[\s,:;.-]*(?:(?:ok(?:ay)?|so|also|and|update|status|re|regarding|about|for|on|with|in|as\s+for)\b[\s,:;.-]*)*(?:the|my|our)?\s*$/i
const NEED = /\b(?:i\s+|we\s+)?(?:still\s+|just\s+|only\s+)?(?:need|have|got|gotta)\s+to\s+|\b(?:i\s+|we\s+)?(?:still\s+)?gotta\s+|\b(?:left\s+to\s+do|still\s+to\s+do|to\s+do|todo|what'?s\s+left)\s*(?:is|are|:)\s*/i
const REST =
  /[\s,;.]*(?:and\s+|but\s+|then\s+)*(?:everything|all|the\s+rest|rest|all\s+the\s+rest)(?:\s+else)?(?:\s+of\s+it)?\s*(?:is|are|'s|’s|was|has\s+been|have\s+been)?\s*(?:all\s+)?(?:done|finished|complete(?:d)?)\b[\s.!]*/i
const EXCEPT = /\b(?:everything|all|it)(?:\s+else)?\s*(?:is|'s|’s)?\s*(?:all\s+)?(?:done|finished|complete(?:d)?)\s*(?:,\s*)?(?:except|but|apart\s+from|other\s+than)\s+(?:for\s+)?(.+)$/i

/** Split "redo the titles and add dedication, submit, and make invoice" into its to-dos. */
export function splitTodos(body: string): string[] {
  return body
    .split(/\s*(?:[,;]|\band\s+then\b|\bthen\b|\s&\s|\s\+\s)\s*(?:and\s+)?|\s+and\s+/i)
    .map((s) =>
      s
        .replace(/^\s*(?:i\s+)?(?:also\s+|still\s+)?(?:need\s+to|have\s+to|gotta|to)\s+/i, "")
        .replace(/\s+/g, " ")
        .replace(/[\s.!]+$/g, "")
        .replace(/\s+etc\.?$/i, "")
        .trim(),
    )
    .filter((s) => s.length >= 2 && !/^(?:etc|stuff|things|more)$/i.test(s))
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
}

/**
 * A status update about the operation named at `nameAt`–`nameEnd`, which leads the line: what is still to do,
 * said right after the name, and whether the rest is done. Null when the line is not one ("i need to finish lighthouse film" has the name inside
 * the to-do, not before it).
 */
export function readOpsUpdate(text: string, nameAt: number, nameEnd: number): OpsUpdate | null {
  if (!text.trim() || text.length > 500 || readOpsQuestion(text)) return null
  // Positions are in `text` as given, the same as `namedIn`'s. The line leads with the name ("for the lighthouse
  // film …", "Lighthouse Film update: …"), so "talked to Ada about brain2 and i need to call her" is not one.
  if (!HEAD.test(text.slice(0, nameAt))) return null
  const after = text.slice(nameEnd)
  const except = EXCEPT.exec(after)
  if (except && except.index <= 30) {
    const todo = splitTodos(except[1]!)
    return todo.length ? { todo, restDone: true } : null
  }
  const need = NEED.exec(after)
  if (!need || need.index > 30) return null
  let body = after.slice(need.index + need[0].length)
  const rest = REST.exec(body)
  if (rest) body = body.slice(0, rest.index) + body.slice(rest.index + rest[0].length)
  const todo = splitTodos(body)
  return todo.length ? { todo, restDone: !!rest } : null
}

// ---------------------------------------------------------------- the next steps, and what happened to them

export interface OpsNext {
  /** Each step, in the order said, capitalised. The order is the plan. */
  todo: string[]
  /** "(doing rn)", "doing it now": you are working on the operation as you say this. */
  doing: boolean
}

/** What leads the name: "to do next for", "next steps for", "next up on my", "plan for the". */
const NEXT_HEAD =
  /^[\s,:;.-]*(?:(?:ok(?:ay)?|so|also|and)\s+)*(?:(?:my|the)\s+)?(?:(?:next\s+)?(?:to\s*-?\s*dos?|todos?|steps?|tasks?|plan)(?:\s+next)?|next(?:\s+up)?|up\s+next)\s+(?:for|on|in)\s+(?:the\s+|my\s+|our\s+)?$/i
/** What follows the name, up to the list: "operation (doing rn):", " - ", " is:". */
const NEXT_TAIL = /^\s*(?:operation|op|project)?\s*(\([^)]*\))?\s*(?:(?:is|are)\s*)?(?:\(([^)]*)\)\s*)?(?:[:–—]|\s-\s)\s*([\s\S]+)$/i
const DOING_NOW = /\b(?:doing|working(?:\s+on)?|on\s+it|in\s+progress|started|starting)\b|\b(?:rn|right\s+now|now)\b/i

/**
 * "to do next for christmas cards operation (doing rn): domain, supabase, resend, stripe, vercel, worker": the
 * operation's next steps, in order, and whether you are on it now. The name sits between the lead and the list.
 * Null for any other line.
 */
export function readOpsNext(text: string, nameAt: number, nameEnd: number): OpsNext | null {
  if (!text.trim() || text.length > 500 || readOpsQuestion(text)) return null
  if (!NEXT_HEAD.test(text.slice(0, nameAt))) return null
  const tail = NEXT_TAIL.exec(text.slice(nameEnd))
  if (!tail) return null
  const todo = splitTodos(tail[3]!)
  if (!todo.length) return null
  const said = `${tail[1] ?? ""} ${tail[2] ?? ""}`
  return { todo, doing: DOING_NOW.test(said) }
}

export interface OpsProgress {
  /** Indexes into the titles given: said done. */
  done: number[]
  /** Said being done now. */
  doing: number[]
  /** For each done one, the clause that said it ("finished buying domain ($11)"), when it says more than the title. */
  said: Record<number, string>
}

const CREATE_OR_STATUS = /\b(?:create|make|start|set\s+up|add|new)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:operation|project|op)s?\b|\b(?:current\s+)?status\s+(?:is|:)|\bput\s+on\b[^.]*\bto\s*-?\s*do/i
const DONE_WORD =
  /\b(?:done|finished|finish(?:ed)?\s+up|complete(?:d)?|wrapped\s+up|did|bought|got|set\s+up|shipped|sorted|handled|fixed|sent|submitted|ordered|paid|signed\s+up|ready|live|deployed|launched)\b/i
const NOT_DONE = /\b(?:not|n't|never|still\s+need|need\s+to|have\s+to|gotta|will|gonna|going\s+to|about\s+to|next|later|tomorrow|almost|nearly)\b/i
const DOING_WORD = /\b(?:doing|working\s+on|on\s+to|onto|starting|started|now\s+on|moving\s+on\s+to|tackling|in\s+the\s+middle\s+of)\b|\b(?:rn|right\s+now)\b/i

/**
 * "finished buying domain ($11) and supabase seems done too, doing resend stripe vercel rn" read against an
 * operation's open steps: which are done and which are being done now. A step counts when every word of its
 * name is in one clause, and that clause says done or doing. A clause with neither says nothing.
 */
export function readOpsProgress(text: string, titles: readonly string[]): OpsProgress {
  const out: OpsProgress = { done: [], doing: [], said: {} }
  const t = text.trim()
  // A create or status line ("create operation X … current status is making …") and a long paste are other lanes'.
  if (!t || t.length > 300 || readOpsQuestion(t) || CREATE_OR_STATUS.test(t)) return out
  const clauses = t.split(/\s*(?:[,;.!]|\bthen\b|\balso\b|\bbut\b)\s*|\s+and\s+(?=\S)/i).map((c) => c.trim()).filter(Boolean)
  const keys = titles.map((title) => nameWords(title))
  const taken = new Set<number>()
  // A bare clause ("finished the domain and supabase") carries the kind of the clause before it.
  let carry: "done" | "doing" | null = null
  for (const clause of clauses) {
    const saysDoing = DOING_WORD.test(clause)
    const saysDone = !saysDoing && DONE_WORD.test(clause)
    const kind: "done" | "doing" | null = saysDoing ? "doing" : saysDone ? (NOT_DONE.test(clause) ? null : "done") : NOT_DONE.test(clause) ? null : carry
    carry = kind
    if (!kind) continue
    const doing = kind === "doing"
    const words = new Set(nameWords(clause))
    keys.forEach((key, i) => {
      if (taken.has(i) || !key.length || !key.every((w) => words.has(w))) return
      taken.add(i)
      if (doing) out.doing.push(i)
      else {
        out.done.push(i)
        if (nameWords(clause).length > key.length + 1) out.said[i] = clause
      }
    })
  }
  return out
}
