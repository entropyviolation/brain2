/**
 * lib/recap-bimby/read.ts — Read a correction to a recap into checked ops and questions
 *
 * `readByRules` (code, no model): refs (E12, H3, T2), clocks read against the row's own time ("E12 was 3 to 5"
 * on a 14:50 row is 15:00–17:00), remove words, "it was cooking" as a pen, habits and To Dos by name with
 * "didn't" / "did", and "I also went to the gym 6 to 7" as a new block. A row named by words that fits two rows
 * is asked, never guessed. What is left is kept as a note on the Day Log.
 *
 * `MODEL_SYSTEM` / `modelSchema` / `fromModel`: the same job for a local model, schema-bound (every ref is an
 * enum of refs that exist). Code reads every clock and every pen name the model gives; an op that does not
 * check out becomes a question. Pure: no stores, no model calls here.
 */

import { clock } from "@/lib/day-log-bimby/gather"
import type { Evidence } from "@/lib/day-log-bimby/types"
import type { Recap, RecapHabit, RecapOp, RecapQuestion, RecapReading, RecapScope, RecapTodo } from "./types"

// ------------------------------------------------------------------ clocks

const CLK = String.raw`(?:\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|a|p)?\s*-?ish\b|\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|a|p)?\b|noon|midnight)`

/** Every reading of a clock word, minutes of the day. "3" is 3:00 and 15:00; "3pm" is 15:00 only. */
export function clockReadings(word: string): number[] {
  const w = word.trim().toLowerCase().replace(/\./g, "").replace(/\s*-?ish$/, "")
  if (w === "noon") return [720]
  if (w === "midnight") return [0]
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(w)
  if (!m) return []
  const h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (h > 23 || min > 59) return []
  const mer = m[3]?.[0]
  if (mer === "a") return h > 12 ? [] : [(h % 12) * 60 + min]
  if (mer === "p") return h > 12 ? [] : [((h % 12) + 12) * 60 + min]
  if (h > 12 || h === 0 || m[2]?.length === 2 && /^0\d/.test(m[1]!)) return [h * 60 + min]
  return h === 12 ? [720 + min, min] : [h * 60 + min, (h + 12) * 60 + min]
}

/** The reading nearest `near`; with nothing to be near, the one in waking hours (7:00–23:59). */
export function pickClock(word: string, near?: number | null, after?: number): number | null {
  let all = clockReadings(word)
  if (after !== undefined) all = all.filter((m) => m > after).length ? all.filter((m) => m > after) : all
  if (!all.length) return null
  if (near !== undefined && near !== null) return all.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a))
  return all.find((m) => m >= 420) ?? all[0]!
}

/** A range ("3 to 5", "from 2:30-4pm") or one clock ("at 3", "started at 9", "until 11"). */
export function readTimes(text: string, near?: number | null, nearEnd?: number | null): { startMin?: number; endMin?: number } | null {
  const range = new RegExp(String.raw`(?:from\s+|between\s+)?(${CLK})\s*(?:-|–|—|to|until|till|and)\s*(${CLK})`, "i").exec(text)
  if (range) {
    let a = range[1]!
    const b = range[2]!
    const mer = /(am|pm|a\.m\.|p\.m\.)\s*$/i.exec(b)
    if (mer && !/(am|pm|a|p)\s*$/i.test(a.trim()) && /^\d/.test(a)) a = `${a.trim()}${mer[1]}`
    const s = pickClock(a, near)
    if (s === null) return null
    const e = pickClock(b, nearEnd ?? s + 60, s)
    return e === null ? { startMin: s } : { startMin: s, endMin: e <= s ? Math.min(1440, e + 720) : e }
  }
  const end = new RegExp(String.raw`\b(?:ended|stopped|finished|until|till|til|left at|got home at|ending at|end(?:ed)? at)\s+(?:at\s+|around\s+|about\s+)?(${CLK})`, "i").exec(text)
  const rest = end ? text.slice(0, end.index) + " ".repeat(end[0].length) + text.slice(end.index + end[0].length) : text
  const start = new RegExp(String.raw`\b(?:started|began|start(?:ed)? at|from|woke(?: up)?(?: at)?|got up(?: at)?|at|around|about|by)\s+(?:at\s+|around\s+|about\s+)?(${CLK})`, "i").exec(rest)
  const out: { startMin?: number; endMin?: number } = {}
  if (end) {
    const e = pickClock(end[1]!, nearEnd ?? near)
    if (e !== null) out.endMin = e
  }
  if (start) {
    const s = pickClock(start[1]!, near)
    if (s !== null) out.startMin = s
  }
  return out.startMin !== undefined || out.endMin !== undefined ? out : null
}

// ------------------------------------------------------------------ words

const STOP = new Set("a an the i i'm im my me was were is it its it's that this to at on in of for and or but with from by did do done had have has not no didnt didn't dont don't also actually wrong remove delete just really then some".split(" "))
const words = (s: string): string[] => s.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w))
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** One letter off (added, dropped or swapped in), for typed words of 5 letters or more: "langugage" is "language". */
function nearWord(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1)
}

/** Words a correction carries that never name a habit: hedges and day words. */
const HEDGE = new Set("think guess pretty sure definitely def defo totally probably maybe yes yeah yesterday today tonight last night morning afternoon evening".split(" "))

/**
 * How well a habit is named in a clause. Every word of the name (`nameScore`), or every word the clause brings
 * (hedges and day words aside, typos one letter off allowed) is in the name and covers half of it:
 * "i think i did unfollow on instagram yesterday" is "Unfollow 50 people on instagram".
 */
export function habitScore(name: string, clause: string): number {
  const full = nameScore(name, clause)
  if (full >= 1) return full
  const n = words(name)
  const said = words(clause).filter((w) => !HEDGE.has(w))
  if (!n.length || !said.length) return full
  const inName = said.every((w) => n.some((x) => nearWord(w, x)))
  const covered = n.filter((x) => said.some((w) => nearWord(w, x))).length / n.length
  return inName && covered >= 0.5 ? 1 : Math.max(full, covered)
}

/** How well `name` is named in `text`: 1 when every word of it is there (or the squashed name is). */
export function nameScore(name: string, text: string): number {
  const n = words(name)
  if (!n.length) return 0
  const t = new Set(words(text))
  if (squash(name).length >= 4 && squash(text).includes(squash(name))) return 1
  const hit = n.filter((w) => t.has(w) || [...t].some((x) => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x)))).length
  return hit / n.length
}

const LEAD = new Set("the a an my our some was were is are been went got did had have just really then and but after before very so to at".split(" "))

/**
 * True when a name hits only as the tail of a different noun. "Dry cleaning" is not the pen Cleaning;
 * "the gym" and "was cleaning" still are.
 */
export function buriedPen(name: string, text: string): boolean {
  const last = words(name).at(-1)
  if (!last || last.length < 3) return false
  const own = new Set(words(name))
  const hits = [...text.toLowerCase().matchAll(new RegExp(String.raw`\b([a-z][a-z']{2,})\s+${last}\b`, "gi"))]
  if (!hits.length) return false
  return hits.every((m) => {
    const prev = m[1]!.toLowerCase()
    return !LEAD.has(prev) && !own.has(prev)
  })
}

const NEG = /\b(?:didn'?t|did not|didnt|never|not|no|missed|skipped|forgot(?: to)?|wasn'?t|haven'?t|undo|undone|isn'?t)\b/i
const REMOVE = /\b(?:remove|delete|drop|erase|get rid of|didn'?t happen|never happened|not real|isn'?t real|wasn'?t real|bogus|fake|wrong row)\b/i
const ADD = /\b(?:also|add|forgot|missing|you missed|left out|i went|went to|was at(?!\s+(?:least|all|about|around|most|best|first|last)\b)|i was|i did|did some|had a|then i)\b/i
const CUE = /^(?:no\b|nope|actually|wrong|that'?s (?:wrong|not)|not quite|also|i also|you missed|missing|forgot|remove|delete|change|move|fix|i didn'?t|i did|i never|it was|that was|[eht]\d+\b)/i

/** Whether a line reads as a correction at all (used to keep other chat out of the recap thread). */
export const soundsLikeCorrection = (text: string): boolean => CUE.test(text.trim()) || /\b[EHT]\d{1,3}\b/.test(text)

/** Clauses: sentences, semicolons, lines, and "and" / "but" before a new ref or a new "I". */
export function clauses(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+|,?\s+(?:and|but|also)\s+(?=(?:[EHT]\d+\b|i\s|i'|my\s|the\s))|,\s+(?=[EHT]\d+\b|i\s)/i)
    .map((c) => c.replace(/^[,;.\s]+|[,;.\s]+$/g, "").trim())
    .filter((c) => c.length > 1 && !/^(?:no|nope|nah|actually|wrong|ok|okay|so|hmm|well|also|and|but)$/i.test(c))
}

// ------------------------------------------------------------------ lookups

export function rowOf(r: Recap, ref: string): Evidence | RecapHabit | RecapTodo | null {
  const m = /^([EHT])(\d+)$/i.exec(ref.trim())
  if (!m) return null
  const n = Number(m[2])
  const k = m[1]!.toUpperCase()
  if (k === "E") return r.evidence.find((e) => e.n === n) ?? null
  if (k === "H") return r.habits.find((h) => h.ref === `H${n}`) ?? null
  return r.todos.find((t) => t.ref === `T${n}`) ?? null
}

/** Texts, calls and Screen Time are what the phone and Mac recorded: never moved, relabeled or removed here. */
export const RECORDED = new Set(["text", "call", "screen-mac", "screen-phone"])
const editable = (e: Evidence) => !!e.entryId && !RECORDED.has(e.source)

/** The pen a name means, in one view or across the ones given. */
export function penNamed(scopes: RecapScope[], name: string): { scope: RecapScope; pen: { id: string; name: string } } | null {
  let best: { scope: RecapScope; pen: { id: string; name: string }; s: number } | null = null
  for (const scope of scopes)
    for (const pen of scope.pens) {
      const exact = squash(pen.name) === squash(name)
      const s = exact ? 2 : nameScore(pen.name, name) >= 1 ? 1 + Math.min(0.9, words(pen.name).length / 10) : 0
      if (s > (best?.s ?? 0)) best = { scope, pen, s }
    }
  return best ? { scope: best.scope, pen: best.pen } : null
}

const TRACK_VIEWS = (r: Recap) => r.scopes.filter((s) => ["activity", "location", "company", "mood"].includes(s.id) || /^(activity|locations?|company|mood)$/i.test(s.name))

/** Rows whose words are in the clause, best first. Machine rows (texts, Screen Time) only when named exactly. */
function rowsNamed(r: Recap, clause: string): { e: Evidence; s: number }[] {
  return r.evidence
    .filter((e) => editable(e) && !["text", "screen-mac", "screen-phone", "call"].includes(e.source))
    .map((e) => ({ e, s: nameScore(e.what.split(" · ").slice(0, 2).join(" "), clause) }))
    .filter((x) => x.s >= 0.99 && !buriedPen(x.e.what.split(" · ")[0]!, clause))
    .sort((a, b) => b.s - a.s)
}

const describe = (e: Evidence) => `E${e.n} ${e.startMin !== null ? `${clock(e.startMin)}${e.endMin !== undefined ? `–${clock(e.endMin)}` : ""} ` : ""}${e.what}`

// ------------------------------------------------------------------ rules

function habitOp(h: RecapHabit, clause: string): RecapOp {
  const amount = /(\d+(?:\.\d+)?)\s*(?:min|mins|minutes|pages?|hours?|hrs?|times|reps|glasses|cups|x)\b/i.exec(clause)
  const value = amount ? Number(amount[1]) * (/hour|hr/i.test(amount[0]) && h.unit === "min" ? 60 : 1) : undefined
  return { op: "habit", ref: h.ref, done: !NEG.test(clause), ...(value !== undefined ? { value } : {}), words: clause }
}

function todoOp(t: RecapTodo, clause: string): RecapOp {
  const at = readTimes(clause)
  return { op: "todo", ref: t.ref, done: !NEG.test(clause), ...(at?.startMin !== undefined ? { atMin: at.startMin } : at?.endMin !== undefined ? { atMin: at.endMin } : {}), words: clause }
}

/** An Evidence row, changed by a clause that names it. */
function rowOp(r: Recap, e: Evidence, clause: string): RecapOp | RecapOp[] | RecapQuestion {
  if (REMOVE.test(clause)) return { op: "delete", ref: `E${e.n}`, words: clause }
  const scope = r.scopes.find((s) => s.id === e.scopeId)
  // "it was cooking, not cleaning" / "should be gym" / "change to reading"
  const pen = /\b(?:was|should be|change(?:d)? (?:it )?to|make it|it'?s|its|actually)\s+(?:a |an |the )?(?!with\b|at\b|in\b|on\b|from\b|for\b|about\b|around\b)([a-z][a-z' &/-]{1,40}?)(?:\s*(?:,|not\b|instead|$|from\b|at\b|\d))/i.exec(clause)
  const times = readTimes(clause, e.startMin, e.endMin ?? null)
  const named = pen && scope ? penNamed([scope], pen[1]!) : null
  if (named && named.pen.name.toLowerCase() !== e.what.split(" · ")[0]!.toLowerCase()) {
    const relabel: RecapOp = { op: "relabel", ref: `E${e.n}`, pen: named.pen.name, words: clause }
    return times ? [relabel, { op: "move", ref: `E${e.n}`, ...times, words: clause }] : relabel
  }
  if (times) return { op: "move", ref: `E${e.n}`, ...times, words: clause }
  if (pen && scope && !named) {
    const close = scope.pens.map((p) => ({ p, s: nameScore(pen[1]!, p.name) + nameScore(p.name, pen[1]!) })).sort((a, b) => b.s - a.s).slice(0, 6)
    return {
      text: `E${e.n} is on ${scope.name}. Which ${scope.name} pen did you mean by “${pen[1]!.trim()}”?`,
      choices: close.map(({ p }) => ({ label: p.name, text: `E${e.n} was ${p.name}` })),
    }
  }
  // Named, but no time, pen or removal in the words ("the walk was with my sister"): kept on the Day Log as said.
  return { op: "note", words: clause }
}

/** "I also went to the gym 6 to 7": a new block on the view whose pen is named. */
function addOp(r: Recap, clause: string): RecapOp | RecapQuestion | null {
  const explicit = new RegExp(String.raw`^add\s+(activity|location|company|mood)\s+(.+?)\s+(${CLK})\s*(?:to|-|–)\s*(${CLK})$`, "i").exec(clause)
  if (explicit) {
    const view = TRACK_VIEWS(r).find((s) => s.name.toLowerCase().startsWith(explicit[1]!.toLowerCase().slice(0, 5)))
    const s = pickClock(explicit[3]!)
    const e = s === null ? null : pickClock(explicit[4]!, s + 60, s)
    if (view && s !== null && e !== null) return { op: "add", view: view.name, pen: explicit[2]!.trim(), startMin: s, endMin: e, words: clause }
  }
  const times = readTimes(clause)
  if (!times || times.startMin === undefined || !ADD.test(clause)) return null
  const endMin = times.endMin ?? times.startMin + 30
  const views = TRACK_VIEWS(r)
  const bare = clause.replace(new RegExp(CLK, "gi"), " ")
  const hit = penNamed(views, bare)
  if (hit && !buriedPen(hit.pen.name, clause)) return { op: "add", view: hit.scope.name, pen: hit.pen.name, startMin: times.startMin, endMin, words: clause }
  const act = views.find((s) => s.id === "activity") ?? views[0]
  const thing = clause.replace(/\b(?:i|also|add|forgot|missing|you missed|went to|was at|did|had|then|from|to|until|at|the|a|an)\b/gi, " ").replace(new RegExp(CLK, "gi"), " ").replace(/\s+/g, " ").trim()
  if (!act) return null
  const close = act.pens.map((p) => ({ p, s: nameScore(p.name, thing) + nameScore(thing, p.name) })).sort((a, b) => b.s - a.s).slice(0, 6)
  return {
    text: `I can add “${thing || clause}” from ${clock(times.startMin)} to ${clock(endMin)}, but no pen has that name. Which one?`,
    choices: close.map(({ p }) => ({ label: `${act.name} · ${p.name}`, text: `add ${act.name} ${p.name} ${clock(times.startMin!)} to ${clock(endMin)}` })),
  }
}

/** Read a correction in code. */
export function readByRules(r: Recap, text: string): RecapReading {
  const ops: RecapOp[] = []
  const questions: RecapQuestion[] = []
  const take = (x: RecapOp | RecapOp[] | RecapQuestion | null) => (!x ? 0 : Array.isArray(x) ? ops.push(...x) : "op" in x ? ops.push(x) : questions.push(x))
  for (const clause of clauses(text)) {
    const refs = [...clause.matchAll(/\b([EHT])(\d{1,4})\b/g)].map((m) => `${m[1]}${m[2]}`)
    if (refs.length) {
      for (const ref of refs) {
        const row = rowOf(r, ref)
        if (!row) {
          questions.push({ text: `There is no ${ref} in this recap. Which row did you mean?`, choices: [] })
          continue
        }
        if (ref.startsWith("H")) take(habitOp(row as RecapHabit, clause))
        else if (ref.startsWith("T")) take(todoOp(row as RecapTodo, clause))
        else if (!editable(row as Evidence)) take({ op: "note", words: clause })
        else take(rowOp(r, row as Evidence, clause))
      }
      continue
    }
    const habit = r.habits.map((h) => ({ h, s: habitScore(h.name, clause) })).filter((x) => x.s >= 1)
    if (habit.length === 1) {
      take(habitOp(habit[0]!.h, clause))
      continue
    }
    // "I did brush teeth and skincare": each name said in full, with no word shared, is its own change.
    const whole = habit.filter((x) => nameScore(x.h.name, clause) >= 1)
    const wordsOf = (n: string) => new Set(words(n))
    const apart = whole.length === habit.length && whole.every((x, i) => whole.every((y, j) => i === j || ![...wordsOf(x.h.name)].some((w) => wordsOf(y.h.name).has(w))))
    if (habit.length > 1 && apart) {
      for (const x of whole) take(habitOp(x.h, clause))
      continue
    }
    if (habit.length > 1) {
      questions.push({ text: `“${clause}” could be ${habit.map((x) => x.h.name).join(" or ")}. Which habit?`, choices: habit.map((x) => ({ label: x.h.name, text: `${x.h.ref} ${clause}` })) })
      continue
    }
    const todo = r.todos.map((t) => ({ t, s: nameScore(t.title, clause) })).filter((x) => x.s >= 1)
    if (todo.length === 1 && /\b(?:done|finished|did|completed|didn'?t|not|never|open|undo)\b/i.test(clause)) {
      take(todoOp(todo[0]!.t, clause))
      continue
    }
    const rows = rowsNamed(r, clause)
    const added = !rows.length || ADD.test(clause) ? addOp(r, clause) : null
    if (added && (!rows.length || /\b(?:also|add|forgot|missing|you missed)\b/i.test(clause))) {
      take(added)
      continue
    }
    if (rows.length === 1) {
      take(rowOp(r, rows[0]!.e, clause))
      continue
    }
    if (rows.length > 1) {
      questions.push({ text: `“${clause}” fits ${rows.length} rows. Which one?`, choices: rows.slice(0, 4).map(({ e }) => ({ label: describe(e), text: `E${e.n} ${clause}` })) })
      continue
    }
    take({ op: "note", words: clause })
  }
  return { ops, questions, by: "code" }
}

/** True when a reading changes something beyond keeping words as a note. */
export const actionable = (x: RecapReading) => x.ops.some((o) => o.op !== "note") || x.questions.length > 0

// ------------------------------------------------------------------ model

export const MODEL_SYSTEM = `You read a person's correction to a recap of their day. Each row has a ref: E (a tracked row), H (a daily habit), T (a To Do).
Return every change the correction asks for, one op each, in order:
- move: a tracked row's time is wrong. start and end as 24-hour HH:MM ("" for an end that stays).
- delete: a tracked row did not happen.
- relabel: a tracked row was something else; pen is the new name, in the person's words.
- add: something that happened is missing; view is Activity, Location, Company or Mood, pen is what it was, start and end HH:MM.
- habit: a habit was done (done "yes") or not done (done "no"); amount when a number was said.
- todo: a To Do was finished (done "yes") or not (done "no"); start is when it was finished, if said.
- note: anything that changes no row; words keeps the person's words.
- ask: you cannot tell which row or what time; question asks the person, short.
Never invent a ref, a time or an amount that was not said. Use the row's own time to read "3" as 3:00 or 15:00. words is the part of the correction the op came from, verbatim.`

/** The rows the model sees: every editable row except texts, calls and Screen Time, then habits and To Dos. */
export function modelRows(r: Recap): { refs: string[]; text: string } {
  // Location pings (a move, an arrival) are left out: there can be dozens, and a correction names the visit.
  const ev = r.evidence.filter((e) => editable(e) && !["text", "screen-mac", "screen-phone", "call"].includes(e.source) && !(e.source === "place" && e.endMin === undefined))
  const lines = [
    ...ev.map((e) => `${describe(e)} [${e.source}]`),
    ...r.habits.map((h) => `${h.ref} habit ${h.name}: ${h.met ? "done" : "not done"}${h.value !== undefined ? ` (${h.value}${h.goal ? `/${h.goal}` : ""})` : ""}`),
    ...r.todos.map((t) => `${t.ref} to do ${t.title}: ${t.done ? "finished" : "open"}`),
  ]
  return { refs: [...ev.map((e) => `E${e.n}`), ...r.habits.map((h) => h.ref), ...r.todos.map((t) => t.ref)], text: lines.join("\n") }
}

export function modelSchema(refs: string[], views: string[]): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      ops: {
        type: "array",
        items: {
          type: "object",
          properties: {
            op: { type: "string", enum: ["move", "delete", "relabel", "add", "habit", "todo", "note", "ask"] },
            ref: { type: "string", enum: [...refs, ""] },
            start: { type: "string" },
            end: { type: "string" },
            view: { type: "string", enum: [...views, ""] },
            pen: { type: "string" },
            done: { type: "string", enum: ["yes", "no", ""] },
            amount: { type: "string" },
            question: { type: "string" },
            words: { type: "string" },
          },
          required: ["op", "ref", "start", "end", "view", "pen", "done", "amount", "question", "words"],
        },
      },
    },
    required: ["ops"],
  }
}

export interface ModelOp {
  op: string
  ref: string
  start: string
  end: string
  view: string
  pen: string
  done: string
  amount: string
  question: string
  words: string
}

const hhmm = (s: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim())
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return Number(m[1]) <= 24 && Number(m[2]) < 60 && v <= 1440 ? v : null
}

/** The model's ops, each checked in code. One that does not check out becomes a question. */
export function fromModel(r: Recap, out: { ops?: ModelOp[] } | null, text: string, model: string): RecapReading {
  const ops: RecapOp[] = []
  const questions: RecapQuestion[] = []
  for (const o of out?.ops ?? []) {
    const words = o.words?.trim() || text
    const row = o.ref ? rowOf(r, o.ref) : null
    const ev = row && "n" in row ? (row as Evidence) : null
    switch (o.op) {
      case "move": {
        const s = hhmm(o.start)
        const e = hhmm(o.end)
        if (!ev || (s === null && e === null)) questions.push({ text: `I could not tell which row or what time from “${words}”. Say it with the ref, like “E12 was 3 to 5”.`, choices: [] })
        else ops.push({ op: "move", ref: o.ref, ...(s !== null ? { startMin: s } : {}), ...(e !== null ? { endMin: e } : {}), words })
        break
      }
      case "delete":
        if (ev) ops.push({ op: "delete", ref: o.ref, words })
        else questions.push({ text: `Which row should go? “${words}”`, choices: [] })
        break
      case "relabel": {
        const scope = ev ? r.scopes.find((s) => s.id === ev.scopeId) : undefined
        const hit = scope ? penNamed([scope], o.pen) : null
        if (ev && hit) ops.push({ op: "relabel", ref: o.ref, pen: hit.pen.name, words })
        else if (ev && scope) questions.push({ text: `No ${scope.name} pen is called “${o.pen}”. Which one is it?`, choices: scope.pens.map((p) => ({ p, s: nameScore(o.pen, p.name) + nameScore(p.name, o.pen) })).sort((a, b) => b.s - a.s).slice(0, 6).map(({ p }) => ({ label: p.name, text: `${o.ref} was ${p.name}` })) })
        else questions.push({ text: `Which row is “${words}” about?`, choices: [] })
        break
      }
      case "add": {
        const s = hhmm(o.start)
        const e = hhmm(o.end)
        const views = TRACK_VIEWS(r)
        const view = views.find((v) => v.name.toLowerCase() === o.view.toLowerCase()) ?? views.find((v) => v.id === "activity")
        const hit = view ? penNamed([view], o.pen) : null
        if (s === null) questions.push({ text: `When was “${words}”? Say a start and an end, like “6 to 7”.`, choices: [] })
        else if (!view || !hit)
          questions.push({
            text: `Which ${view?.name ?? "Activity"} pen is “${o.pen || words}”?`,
            choices: (view?.pens ?? []).map((p) => ({ p, sc: nameScore(o.pen, p.name) + nameScore(p.name, o.pen) })).sort((a, b) => b.sc - a.sc).slice(0, 3).map(({ p }) => ({ label: p.name, text: `add ${view!.name} ${p.name} ${clock(s)} to ${clock(e ?? s + 30)}` })),
          })
        else ops.push({ op: "add", view: view.name, pen: hit.pen.name, startMin: s, endMin: e !== null && e > s ? e : s + 30, words })
        break
      }
      case "habit":
        if (row && o.ref.startsWith("H")) {
          const n = Number(o.amount)
          ops.push({ op: "habit", ref: o.ref, done: o.done !== "no", ...(o.amount && Number.isFinite(n) ? { value: n } : {}), words })
        } else questions.push({ text: `Which habit is “${words}”?`, choices: r.habits.map((h) => ({ h, s: nameScore(h.name, words) })).sort((a, b) => b.s - a.s).slice(0, 3).map(({ h }) => ({ label: h.name, text: `${h.ref} ${words}` })) })
        break
      case "todo": {
        const at = hhmm(o.start)
        if (row && o.ref.startsWith("T")) ops.push({ op: "todo", ref: o.ref, done: o.done !== "no", ...(at !== null ? { atMin: at } : {}), words })
        else questions.push({ text: `Which To Do is “${words}”?`, choices: [] })
        break
      }
      case "ask":
        if (o.question.trim()) questions.push({ text: o.question.trim(), choices: [] })
        break
      default:
        if (words) ops.push({ op: "note", words })
    }
  }
  return { ops, questions, by: model }
}
