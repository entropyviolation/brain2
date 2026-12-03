/**
 * lib/today-bimby/ask.ts — The Today BIMBY's questions, and reading the answers
 *
 * Pure. `askIntent` spots "what is the plan for today". `openSession` picks the questions worth asking for this
 * day (a question whose answer Brain2 already has is left out). `readAnswer` reads a free reply into the session:
 * the answer to the open question, plus any hours said in passing ("until 11pm") and the words that end the
 * questions ("make the plan", "that's it"). `thingsOf` turns the session into the things a plan is made of.
 */

import { readDay } from "@/lib/plan-bimby/day/read"
import type { TodayAskKey, TodaySession, TodaySources, TodayThing, TodayTodo } from "./types"

/** "what is overall the plan for today", "what's my day look like", "what do I have today", "plan my day with me". */
const ASK =
  /^(?:(?:ok(?:ay)?|so|hey|bim|um+|hm+)[\s,.]+)*(?:what(?:'?s|\s+is|\s+are|\s+was)?\s+(?:(?:the|my)\s+)?(?:overall\s+|whole\s+|general\s+)?(?:the\s+|my\s+)?(?:overall\s+)?(?:plan|plans|agenda|schedule|day|lineup|game\s*plan)\s+(?:for\s+|like\s+|look(?:s|ing)?\s+like\s+)?(?:today|the\s+day|tonight|this\s+morning|this\s+afternoon)|what(?:'?s|\s+is)\s+(?:on\s+)?(?:for\s+)?today|what(?:'?s|\s+is)\s+on\s+(?:my\s+)?(?:plate|agenda|schedule)\s+(?:for\s+)?today|what\s+(?:do|have)\s+i\s+(?:got|have|get)\s+(?:going\s+on\s+)?today|what\s+does\s+(?:my\s+)?(?:today|the\s+day|my\s+day)\s+look\s+like|(?:let'?s\s+|can\s+we\s+|help\s+me\s+)?(?:plan|map\s+out|go\s+over|go\s+through|look\s+at)\s+(?:my\s+|the\s+)?(?:day|today)(?:\s+with\s+me)?|(?:today'?s|the\s+day'?s|my)\s+(?:plan|agenda)\s*\??$)/i

export function askIntent(text: string): boolean {
  const t = text.trim().replace(/[.!\s]+$/, "")
  if (t.length > 120) return false
  // A list of things is a day plan itself, the `day` lane's.
  if (/[:,;]/.test(t) && readDay(t).items.length >= 3) return false
  return ASK.test(t)
}

const QUESTION: Record<TodayAskKey, (s: TodaySession) => string> = {
  musts: (s) =>
    `Which of the ${s.todos.length} on To Do must happen today? Say numbers or names ("1 and 3", "laundry"), "important: 2" for nice-to-have-done, "all", or "none".`,
  adds: (s) => (s.hadPlan ? "Anything to add to the plan?" : s.todos.length ? "What else is on your mind for today that is not on To Do?" : "What is on your mind for today? Say it in one breath; what must happen and what would be nice."),
  fixed: () => "Is anything at a set time today: a call, an appointment, leaving, someone arriving?",
  hours: () => "When does your day start and end? (\"10am to 11pm\", \"until midnight\")",
  matters: () => "What would make today feel worth it, in a sentence?",
  energy: () => "How is your energy, 0 to 4? (0 empty, 4 full)",
  dread: () => "Is there anything on here you are dreading or avoiding?",
}

export const SKIP_CHOICE = { label: "skip", text: "skip" }
export const MAKE_CHOICE = { label: "make the plan", text: "make the plan" }

export function questionText(session: TodaySession, key: TodayAskKey): string {
  return QUESTION[key](session)
}

export function choicesFor(key: TodayAskKey, session: TodaySession): { label: string; text: string }[] {
  if (key === "musts") return [{ label: "all", text: "all" }, { label: "none", text: "none" }, SKIP_CHOICE, MAKE_CHOICE]
  if (key === "energy") return [0, 1, 2, 3, 4].map((n) => ({ label: String(n), text: String(n) })).concat(SKIP_CHOICE)
  if (key === "fixed" || key === "dread") return [{ label: "no", text: "no" }, SKIP_CHOICE, MAKE_CHOICE]
  if (key === "adds" && session.hadPlan) return [{ label: "no", text: "no" }]
  return [SKIP_CHOICE, MAKE_CHOICE]
}

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** A new session, with only the questions worth asking for this day. */
export function openSession(src: TodaySources, now: Date): TodaySession {
  const hadPlan = !!src.plan
  const queue: TodayAskKey[] = []
  if (!hadPlan && src.todos.length) queue.push("musts")
  queue.push("adds")
  if (!hadPlan) {
    if (!src.events.some((e) => !e.holiday && e.start)) queue.push("fixed")
    queue.push("hours")
    if (!src.matters) queue.push("matters")
    queue.push("energy", "dread")
  }
  return { id: `today-${now.getTime().toString(36)}`, day: isoOf(now), at: now.toISOString(), todos: src.todos, hadPlan, queue, adds: [], fixed: [], dread: [], said: [] }
}

/** Take the next question off the queue and mark it open. Null when none is left. */
export function nextQuestion(session: TodaySession): { session: TodaySession; key: TodayAskKey; text: string } | null {
  const [key, ...rest] = session.queue
  if (!key) return null
  const text = questionText(session, key)
  return { session: { ...session, queue: rest, asking: key, askedText: text }, key, text }
}

export const FINISH = /^(?:(?:ok(?:ay)?|cool|great|good|yes|yeah|yep|alright)[\s,.!]*)?(?:(?:that'?s|thats)\s+(?:it|all|everything)|(?:just\s+)?(?:make|build|finali[sz]e|lock\s+in|write\s+up|put\s+together)\s+(?:the|my|a|it)?\s*(?:plan|it|day)?|finali[sz]e|done|go|let'?s\s+go|stop\s+asking|no\s+more\s+questions|enough|nothing\s+else)[\s.!]*$/i
const SKIP = /^(?:skip|pass|next|idk|i\s+don'?t\s+know|not\s+sure|dunno|no\s+idea)[\s.!]*$/i
const NONE = /^(?:no|nope|nah|none|nothing|no\s*thanks?|not\s+really|n\/a|na)[\s.!]*$/i

const WORD = /[a-z0-9]+/g
const STOPWORDS = new Set("the a an to and of my for on in at with i me it is be do get".split(" "))
const words = (s: string) => new Set((s.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 2 && !STOPWORDS.has(w)))

/** To Do items named in a reply: by number ("1 3", "#2") or by a shared word that names only that item. */
export function namedTodos(text: string, todos: readonly TodayTodo[]): string[] {
  const ids = new Set<string>()
  for (const m of text.matchAll(/(?:^|[^\d:])#?(\d{1,2})(?![\d:]|\s*(?:am|pm|min|h\b|hour))/gi)) {
    const t = todos[Number(m[1]) - 1]
    if (t) ids.add(t.id)
  }
  const said = words(text)
  for (const t of todos) {
    const w = words(t.title)
    const shared = [...w].filter((x) => said.has(x))
    if (!shared.length) continue
    // A word every item shares names none of them.
    if (shared.some((x) => todos.filter((o) => words(o.title).has(x)).length === 1)) ids.add(t.id)
  }
  return [...ids]
}

/** "10am", "11 pm", "23:00", "noon", "midnight" → `HH:mm`. A bare small number reads as pm for an end. */
function clockOf(raw: string, end: boolean): string | null {
  const t = raw.trim().toLowerCase()
  if (t === "noon") return "12:00"
  if (t === "midnight") return "23:59"
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(t)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  const ap = m[3]?.[0]
  if (h > 23 || min > 59) return null
  if (ap === "p" && h < 12) h += 12
  if (ap === "a" && h === 12) h = 0
  if (!ap && !m[2] && end && h < 12) h += 12
  if (h === 24) h = 23
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`
}

const CLOCK = String.raw`(?:noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm|a|p)?)`

/** Start and end said anywhere in a line: "10am to 11pm", "until midnight", "starting at 9". */
export function readHours(text: string): { from?: string; until?: string } {
  const out: { from?: string; until?: string } = {}
  const range = new RegExp(String.raw`(?:from\s+)?(${CLOCK})\s*(?:-|–|to|till|til|until)\s*(${CLOCK})`, "i").exec(text)
  if (range) {
    const from = clockOf(range[1]!, false)
    const until = clockOf(range[2]!, true)
    if (from) out.from = from
    if (until) out.until = until
    return out
  }
  const until = new RegExp(String.raw`\b(?:until|till|til|end(?:s|ing)?\s+(?:at|by|around)?|done\s+by|stop(?:ping)?\s+(?:at|by)|bed\s+(?:at|by|around)|sleep\s+(?:at|by|around))\s*(${CLOCK})`, "i").exec(text)
  if (until) {
    const c = clockOf(until[1]!, true)
    if (c) out.until = c
  }
  const from = new RegExp(String.raw`\b(?:start(?:ing)?\s+(?:at|around)?|from|up\s+(?:at|since)|woke\s+(?:up\s+)?at|begin(?:ning)?\s+at)\s*(${CLOCK})`, "i").exec(text)
  if (from) {
    const c = clockOf(from[1]!, false)
    if (c) out.from = c
  }
  return out
}

/** Things said in a reply, by the day plan's own reader, else split on commas, "and" and new lines. */
export function thingsSaid(text: string, reason: string): TodayThing[] {
  const read = readDay(text)
  if (read.items.length) {
    return read.items.map((r) => ({ title: r.title, tier: r.tier, ...(r.minutes ? { minutes: r.minutes } : {}), ...(r.note ? { note: r.note } : {}), reason: r.reasons[0] ?? reason }))
  }
  return text
    .split(/\n|,|;|\band\b/i)
    .map((s) => s.trim().replace(/^[-*•]\s*/, "").replace(/[.!]+$/, ""))
    .filter((s) => s.length > 1)
    .map((title) => ({ title: title[0]!.toUpperCase() + title.slice(1), tier: "rest" as const, reason }))
}

/** "call mom at 3, leave at 6pm" → things that must happen, with the time as their note. */
function fixedSaid(text: string): TodayThing[] {
  return text
    .split(/\n|,|;|\band\b(?=[^,]*\d)/i)
    .map((s) => s.trim().replace(/[.!]+$/, ""))
    .filter((s) => s.length > 1)
    .map((part) => {
      const at = new RegExp(String.raw`\s*(?:at|@|by|around)?\s*(${CLOCK})\s*$`, "i").exec(part)
      const clock = at ? clockOf(at[1]!, false) : null
      const title = at ? part.slice(0, at.index).trim() : part
      const cap = (title || part)[0]!.toUpperCase() + (title || part).slice(1)
      return { title: cap, tier: "must" as const, ...(clock ? { note: `at ${at![1]!.trim()}` } : {}), reason: clock ? `Set for ${at![1]!.trim()}.` : "At a set time today." }
    })
}

export interface TodayRead {
  session: TodaySession
  /** What BIM says it took from the reply. Empty for a skip. */
  noted: string
  /** The reply ends the questions: make the plan now. */
  finish: boolean
}

/** Read a free reply against the open question. Hours said anywhere are taken too. */
export function readAnswer(session: TodaySession, raw: string): TodayRead {
  const text = raw.trim()
  let s: TodaySession = { ...session, said: [...session.said, text], asking: undefined, askedText: undefined }
  if (FINISH.test(text)) return { session: s, noted: "", finish: true }
  if (SKIP.test(text)) return { session: s, noted: "", finish: false }
  const notes: string[] = []
  // A set-time answer ("meeting 3-4pm") is not the day's hours.
  const hours = session.asking === "fixed" ? {} : readHours(text)
  if (hours.from || hours.until) {
    s = { ...s, ...hours, queue: s.queue.filter((k) => k !== "hours") }
    notes.push(`Day ${hours.from ? `from ${hours.from} ` : ""}${hours.until ? `until ${hours.until}` : ""}`.trim() + ".")
  }
  const none = NONE.test(text)
  switch (session.asking) {
    case "musts": {
      if (/^all\b/i.test(text)) {
        s.musts = s.todos.map((t) => t.id)
        notes.push(`All ${s.todos.length} are musts.`)
        break
      }
      if (none) {
        s.musts = []
        notes.push("None of To Do is a must today.")
        break
      }
      // "1 and 3, important: 2" → musts before the word, important after it.
      const split = /\b(?:important|nice\s+to\s+have|priority|priorities|if\s+(?:i\s+have\s+)?time)\b\s*:?/i.exec(text)
      const mustPart = split ? text.slice(0, split.index) : text
      const impPart = split ? text.slice(split.index + split[0].length) : ""
      s.musts = namedTodos(mustPart, s.todos)
      s.important = namedTodos(impPart, s.todos).filter((id) => !s.musts!.includes(id))
      const name = (ids: string[]) => ids.map((id) => s.todos.find((t) => t.id === id)!.title).join(", ")
      if (s.musts.length) notes.push(`Musts: ${name(s.musts)}.`)
      if (s.important.length) notes.push(`Important: ${name(s.important)}.`)
      if (!s.musts.length && !s.important.length) {
        // Not a pick from the list: these are new things.
        const things = thingsSaid(text, "Said as a must today.").map((t) => ({ ...t, tier: "must" as const }))
        s.adds = [...s.adds, ...things]
        if (things.length) notes.push(`Added as musts: ${things.map((t) => t.title).join(", ")}.`)
      }
      break
    }
    case "adds": {
      if (none) break
      const things = thingsSaid(text, "Said when BIM asked what else is on your mind.")
      s.adds = [...s.adds, ...things]
      if (things.length) notes.push(`Added: ${things.map((t) => `${t.title}${t.tier === "rest" ? "" : ` (${t.tier === "must" ? "must" : "important"})`}`).join(", ")}.`)
      break
    }
    case "fixed": {
      if (none) break
      const things = fixedSaid(text)
      s.fixed = [...s.fixed, ...things]
      if (things.length) notes.push(`At set times: ${things.map((t) => `${t.title}${t.note ? ` ${t.note}` : ""}`).join(", ")}.`)
      break
    }
    case "hours":
      if (!hours.from && !hours.until) notes.push(`I could not read a time in that; the day runs to 23:00 unless you say "until …".`)
      break
    case "matters":
      if (!none) {
        s.matters = text
        notes.push("Kept as what makes today worth it.")
      }
      break
    case "energy": {
      const n = /\b([0-4])\b/.exec(text)?.[1]
      const word = /\b(dead|empty|exhausted|wiped|drained)\b/i.test(text) ? 0 : /\b(low|tired|meh|sleepy)\b/i.test(text) ? 1 : /\b(ok(?:ay)?|fine|medium|alright)\b/i.test(text) ? 2 : /\b(good|decent)\b/i.test(text) ? 3 : /\b(great|full|high|wired|amazing)\b/i.test(text) ? 4 : undefined
      const level = n !== undefined ? Number(n) : word
      if (level !== undefined) {
        s.energy = level
        notes.push(`Energy ${level} of 4.`)
      }
      break
    }
    case "dread":
      if (!none) {
        s.dread = [...s.dread, text]
        notes.push("Noted; it gets high resistance on the plan.")
      }
      break
    default:
      break
  }
  return { session: s, noted: notes.join(" "), finish: false }
}

/** The things the plan is made of: To Do (weighed by the answers or its marks), then what was added. */
export function thingsOf(session: TodaySession): TodayThing[] {
  const dreadWords = words(session.dread.join(" "))
  const dreaded = (title: string) => [...words(title)].some((w) => dreadWords.has(w))
  const fromTodo: TodayThing[] = session.todos.map((t) => {
    const tier = session.musts?.includes(t.id) ? "must" : session.important?.includes(t.id) ? "important" : session.musts === undefined && t.required ? "must" : session.musts === undefined && t.prioritized ? "important" : "rest"
    const reason =
      session.musts?.includes(t.id) ? "You said it must happen today." : session.important?.includes(t.id) ? "You said it is important today." : t.required && tier === "must" ? "Marked Required on To Do." : t.prioritized && tier === "important" ? "Marked Prioritized on To Do." : "On To Do today."
    return { title: t.title, tier, taskId: t.id, reason, ...(dreaded(t.title) ? { resistance: 3 } : {}) }
  })
  const seen = new Set(fromTodo.map((t) => t.title.toLowerCase()))
  const extra = [...session.fixed, ...session.adds].filter((t) => {
    const k = t.title.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).map((t) => (dreaded(t.title) ? { ...t, resistance: 3 } : t))
  return [...fromTodo, ...extra]
}

/** Lines that are kept on the plan as remarks: why today matters, energy, what is dreaded, set times. */
export function remarksOf(session: TodaySession): string[] {
  const out: string[] = []
  if (session.matters) out.push(`What would make today worth it: ${session.matters}`)
  if (session.energy !== undefined) out.push(`Energy at the start: ${session.energy} of 4.`)
  for (const d of session.dread) out.push(`Dreading: ${d}`)
  return out
}
