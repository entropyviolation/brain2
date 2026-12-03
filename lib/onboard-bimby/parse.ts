/**
 * lib/onboard-bimby/parse.ts — Reading setup answers, in code
 *
 * Pure. No stores, no models. Every answer in the setup chat is read here, so the same words always give the same
 * rows, with LLM on or off. What a reading can get wrong is shown on the card before anything is written.
 */

/** What the person wants Brain2 for. Order is the order the setup card shows them. */
export const FOCUS = [
  // A word is a prefix ("productiv" takes "productivity"); one ending in "$" must be the whole word ("work$" is not "workout").
  { id: "habits", label: "Habits and routines", words: ["habit", "routine", "ritual", "discipline", "consisten", "streak", "morning", "night$"] },
  { id: "todo", label: "Getting things done", words: ["to do", "todo", "to-do", "task", "get things done", "productiv", "procrastinat", "errand", "focus$", "adhd", "overwhelm", "organi"] },
  { id: "goals", label: "Goals and big plans", words: ["goal", "plan$", "plans$", "planning", "dream", "ambition", "vision", "future", "career", "objective"] },
  { id: "tracking", label: "Tracking my time and days", words: ["track", "time$", "log$", "logging", "journal", "where my time", "my days"] },
  { id: "people", label: "People and relationships", words: ["people", "friend", "relationship", "family", "social", "text back", "partner"] },
  { id: "notes", label: "Notes, writing and ideas", words: ["note", "writing", "write", "idea", "docs$", "second brain", "memory", "remember"] },
  { id: "projects", label: "Projects and work", words: ["project", "work$", "job", "client", "business", "school", "class$", "classes", "art$"] },
  { id: "health", label: "Health, food and meds", words: ["health", "food", "eating", "diet", "meds$", "medication", "sleep", "workout", "exercise", "gym", "fitness", "weight"] },
  { id: "money", label: "Money", words: ["money", "spend", "budget", "financ", "owe$", "owed", "debt", "saving"] },
  { id: "data", label: "Seeing patterns in my life", words: ["data", "pattern", "stats", "statistic", "analy", "insight", "graph", "chart"] },
] as const

export type FocusId = (typeof FOCUS)[number]["id"]

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim()

const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function wordHit(said: string, word: string): boolean {
  const whole = word.endsWith("$")
  const w = escape(whole ? word.slice(0, -1) : word)
  return new RegExp(`\\b${w}${whole ? "\\b" : ""}`).test(said)
}

/** "1 3 4", "habits, goals", "all of it", "mostly to do and tracking my time" → focus ids, in table order. */
export function parseFocus(text: string): FocusId[] {
  const said = norm(text)
  if (/\b(all|everything|all of (it|them|the above))\b/.test(said)) return FOCUS.map((f) => f.id)
  const picked = new Set<FocusId>()
  // Numbers: only when the line is mostly numbers, so "read 10 pages" is not a pick.
  const nums = said.match(/\b\d{1,2}\b/g) ?? []
  if (nums.length && said.replace(/\band\b/g, " ").replace(/[\d\s,.&+]+/g, "").length <= 3) {
    for (const n of nums) {
      const f = FOCUS[Number(n) - 1]
      if (f) picked.add(f.id)
    }
  }
  for (const f of FOCUS) {
    if (said.includes(f.label.toLowerCase()) || f.words.some((w) => wordHit(said, w))) picked.add(f.id)
  }
  return FOCUS.map((f) => f.id).filter((id) => picked.has(id))
}

/** What a short answer means in the setup flow. `null` is an ordinary answer. */
export type SetupIntent = "yes" | "skip" | "back" | "pause" | "undo" | "restart" | "finish" | "where" | "stop"

export function readIntent(text: string): SetupIntent | null {
  const s = norm(text).replace(/[.!?]+$/, "")
  if (/^(pause|pause setup|later|not now|i'?ll finish later|finish later|brb|hold on|stop for now)$/.test(s)) return "pause"
  if (/^(stop setup|quit setup|cancel setup|end setup|exit setup|leave setup|no more setup)$/.test(s)) return "stop"
  if (/^(restart setup|start over|start setup over|redo setup)$/.test(s)) return "restart"
  if (/^(undo|undo that|undo it|take that back|remove those|remove them)$/.test(s)) return "undo"
  if (/^(back|go back|previous|previous question|last question)$/.test(s)) return "back"
  if (/^(skip to (the )?tour|finish setup|finish|done with setup|wrap up|wrap it up|jump to (the )?end)$/.test(s)) return "finish"
  if (/^(where (am i|are we)|what step|which step|progress|status)$/.test(s)) return "where"
  if (/^(skip|skip it|skip this|skip these|skip that|none|nothing|no|nope|nah|n\/a|na|pass|not really|i don'?t know|idk|no thanks|none right now|nothing right now|nothing yet|not yet)$/.test(s)) return "skip"
  if (/^(y|yes|yeah|yep|yup|sure|ok|okay|k|add|add them|add it|add those|add all|looks good|good|perfect|great|do it|go|go ahead|continue|next|keep|keep it|keep them|sounds good|correct|right|that'?s right|confirm|save|save them)$/.test(s)) return "yes"
  return null
}

/**
 * True when a line holds a task of its own: ASAP, a to-do, "add … to …", "… list:", "remind me", a deadline.
 * The walk never takes such a line as an answer, except at a To Do or list step, and never starts on one.
 * Why: "help Marilyn with paperwork ASAP, add to to do today" was answered with "What do you value most?"
 * (`docs/AGENT_LAB_TEST_PROPOSAL.md` F3, Patch 3).
 */
export function holdsTask(text: string): boolean {
  const s = norm(text)
  return /\b(?:asap|to ?-?do|todo|remind me|due (?:today|tonight|tomorrow|by)|by (?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/.test(s) || /\badd\b.{0,60}\bto\b/.test(s) || /\b(?:list|groceries)\s*:/.test(s)
}

/**
 * True for a keyboard mash: one token with no spaces that has four or more letters and no vowel ("sdfgh"), a run
 * of five consonants ("qwrtzp"), or fourteen letters or more ("asdkfjhaskdjfh"). A heuristic: short real words
 * pass. The walk asks again instead of taking it as a name or an answer.
 */
export function isGibberish(text: string): boolean {
  const s = norm(text).replace(/[.!?]+$/, "")
  if (!/^[a-z]+$/.test(s)) return false
  return (s.length >= 4 && !/[aeiouy]/.test(s)) || /[bcdfghjklmnpqrstvwxz]{5,}/.test(s) || s.length >= 14
}

/** Words that start setup from anywhere in BIM chat. */
export function isSetupStart(text: string): boolean {
  const s = norm(text).replace(/[.!?]+$/, "")
  return /^(\/?setup|\/?onboarding|\/?onboard|set ?up|set up brain ?2|setup brain ?2|start setup|begin setup|start onboarding|onboard me|set me up|help me set up( brain ?2)?|walk me through (brain ?2|setup|the app)|brain ?2 setup|resume setup|continue setup|restart setup|start over setup|tutorial|start (the )?tutorial|get started|let'?s get started)$/.test(s)
}

/**
 * "1. first thing 2. second thing" on one line, or with real line breaks. Null unless it starts at 1 and continues
 * 2, 3, … so "wake at 7. drink water" and "chapter 2." stay one thing. A number inside the words ("point 2.") can
 * still cut early; the card is where that gets fixed. Parentheses are not tracked: a belief often leaves one open
 * and keeps numbering after it.
 */
export function splitNumberedList(text: string): string[] | null {
  const t = text.trim()
  const markers: { at: number; contentFrom: number }[] = []
  let expect = 1
  let i = 0
  while (i < t.length) {
    const hit = numberedMarker(t, i, expect)
    if (hit && (expect > 1 || i === 0)) {
      markers.push({ at: i, contentFrom: i + hit })
      expect++
      i += hit
      continue
    }
    i++
  }
  if (markers.length < 2) return null
  const parts: string[] = []
  for (let k = 0; k < markers.length; k++) {
    const from = markers[k]!.contentFrom
    const to = k + 1 < markers.length ? markers[k + 1]!.at : t.length
    const piece = t.slice(from, to).trim().replace(/[.!]+$/, "").trim()
    if (piece.length >= 2) parts.push(piece)
  }
  return parts.length >= 2 ? parts : null
}

/** Length of "2. " / "2) " at `i` when that number is `n`, and it starts the text or follows whitespace. */
function numberedMarker(t: string, i: number, n: number): number {
  if (i > 0 && !/\s/.test(t[i - 1]!)) return 0
  const s = String(n)
  if (!t.startsWith(s, i)) return 0
  const punctAt = i + s.length
  const punct = t[punctAt]
  if (punct !== "." && punct !== ")") return 0
  if (!/\s/.test(t[punctAt + 1] ?? "")) return 0
  let end = punctAt + 1
  while (end < t.length && /\s/.test(t[end]!)) end++
  return end - i
}

/**
 * One answer, many things: a numbered list, then lines, bullets, semicolons, commas. "and" is a joiner only after a
 * comma ("a, b, and c"); "salt and pepper" stays one. Empty pieces and filler ("and", "also") are dropped.
 */
export function splitItems(text: string): string[] {
  const numbered = splitNumberedList(text)
  if (numbered) return numbered.flatMap(splitItemPieces)
  return splitItemPieces(text)
}

function splitItemPieces(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/\n+/)) {
    const line = raw.replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s*/, "").trim()
    if (!line) continue
    // Commas inside parentheses ("read (fiction, poetry)") do not split.
    let depth = 0
    let cur = ""
    const pieces: string[] = []
    for (const ch of line) {
      if (ch === "(") depth++
      if (ch === ")") depth = Math.max(0, depth - 1)
      if ((ch === "," || ch === ";") && depth === 0) {
        pieces.push(cur)
        cur = ""
      } else cur += ch
    }
    pieces.push(cur)
    for (const p of pieces) {
      const item = p
        .trim()
        .replace(/^(?:and|also|plus|then|&)\s+/i, "")
        .replace(/[.!]+$/, "")
        .trim()
      if (item.length >= 2 && !/^(and|also|etc|etc\.|plus)$/i.test(item)) out.push(item)
    }
  }
  return out
}

/**
 * Beliefs stay whole sentences. A numbered list ("1. … 2. …") is one belief each, even on one line and even when a
 * belief holds commas and periods. Otherwise one per line, or commas when every piece is a short phrase.
 */
export function parseBeliefs(text: string): string[] {
  const clean = (s: string) => s.replace(/[.!]+$/, "").trim()
  const numbered = splitNumberedList(text)
  if (numbered) {
    return numbered.flatMap((piece) => {
      const bits = piece.split(",").map((p) => p.trim()).filter(Boolean)
      const short = bits.length > 1 && bits.every((p) => p.split(/\s+/).length <= 7)
      return (short ? splitItems(piece) : [piece]).map(clean).filter((s) => s.length >= 2)
    })
  }
  const lines = text
    .split(/\n+|;\s*/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s*/, "").trim())
    .filter(Boolean)
  if (lines.length === 1 && lines[0]!.split(",").every((p) => p.trim().split(/\s+/).length <= 7)) return splitItems(lines[0]!).map(clean).filter((s) => s.length >= 2)
  return lines.map(clean).filter((s) => s.length >= 2)
}

/** The first letter up, the rest as typed. */
export function capFirst(s: string): string {
  const t = s.trim()
  return t ? t[0]!.toUpperCase() + t.slice(1) : t
}

/** "my name is ada" / "I'm Ada Lovelace" / "call me Al" / "ada" → "Ada". Null when the line is not a name. */
export function parseName(text: string): string | null {
  const s = text.trim().replace(/[.!]+$/, "")
  const lead = /^([A-Z][\w'-]+)\s*[,.!-]\s+\S/.exec(s)
  if (lead && !/^(I|Im|Hi|Hey|Hello|Yes|Yeah|Ok|Okay|So|Well|Um|Uh)$/i.test(lead[1]!)) return lead[1]!
  const m =
    /\b(?:my name is|my name's|i am|i'm|im|call me|it's|its|this is|name is|name's)\s+([a-z][\w'-]*(?:\s+[a-z][\w'-]*){0,2})/i.exec(s) ??
    /^([a-z][\w'-]*(?:\s+[a-z][\w'-]*){0,2})$/i.exec(s)
  if (!m) return null
  const words = m[1]!.split(/\s+/).filter((w) => !/^(and|but|so|the|a|an|just|here|from|in|at|years?|old|\d+)$/i.test(w))
  // A name is short; "i'm a graphic designer" is not one.
  if (!words.length || words.length > 3 || /^(a|an|the|not|so|very|really|tired|fine|good|ok|okay|here)$/i.test(m[1]!.split(/\s+/)[0]!)) return null
  return words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ")
}

/** "I live in Silver Lake, Los Angeles" → "Silver Lake, Los Angeles". */
export function parseHome(text: string): string | null {
  const m = /\b(?:i live in|i'm in|i am in|i'm based in|i am based in|based in|living in|i live at|from)\s+([^.;\n]+?)(?:\s+(?:with|and i|and work|where|because|but)\b|[.;\n]|$)/i.exec(text)
  if (!m) return null
  const place = m[1]!.trim().replace(/[,\s]+$/, "")
  return place.length >= 2 && place.length <= 80 ? place : null
}

/** Sentences of a free answer, each worth keeping as a note: "I'm a designer. I live with Carl." */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim().replace(/[.!]+$/, ""))
    .filter((s) => s.split(/\s+/).length >= 2 && s.length <= 300)
}

export type HabitFreq = "daily" | "weekly" | "monthly" | "quarterly"

export interface HabitRead {
  name: string
  /** A count to reach, when the words carry one ("read 10 pages", "gym 3x"). */
  goal?: number
  unit?: string
}

const UNIT = /^(pages?|minutes?|mins?|hours?|hrs?|times?|x|glasses?|cups?|oz|ounces?|liters?|litres?|steps?|miles?|mi|km|reps?|sets?|words?|chapters?|books?|calls?|posts?|sessions?|workouts?|classes?|days?)$/i

/** "read 10 pages" → goal 10 pages; "gym 3x a week" → goal 3 times; "meditate 20 min" → goal 20 minutes; else yes/no. */
export function parseHabit(text: string): HabitRead {
  const name = capFirst(text.replace(/\s+/g, " ").replace(/\b(?:every ?day|daily|each day|a day|per day|every week|weekly|a week|per week|each week|every month|monthly|a month|per month|each month|every season|a season|per season|each season|quarterly)\b/gi, " ").replace(/\s+/g, " ").trim().replace(/[,\s]+$/, ""))
  const x = /\b(\d{1,4})\s*(?:x|×)(?=\s|$)/i.exec(text) ?? /\b(\d{1,4})\s+times?\b/i.exec(text)
  if (x) return { name, goal: Number(x[1]), unit: "times" }
  const m = /\b(\d{1,5}(?:\.\d+)?)\s*([a-z]+)\b/i.exec(text)
  if (m && UNIT.test(m[2]!)) {
    let unit = m[2]!.toLowerCase()
    if (/^(mins?|minutes?)$/.test(unit)) unit = "minutes"
    else if (/^(hrs?|hours?)$/.test(unit)) unit = "hours"
    else if (!unit.endsWith("s") && !/^(oz|mi|km)$/.test(unit)) unit = `${unit}s`
    // A clock time ("wake up at 7am") is not a count.
    if (!/\b(at|by|before|after)\s+\d/i.test(text)) return { name, goal: Number(m[1]), unit }
  }
  return { name }
}

/** "8am and 10pm", "9 and 9:30pm", "morning at 7:30" → ["07:30"] etc. 24h "HH:mm", in the order said. */
export function parseClockTimes(text: string): string[] {
  const out: string[] = []
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi
  const said = text.toLowerCase()
  let m: RegExpExecArray | null
  const raw: { h: number; min: number; ap?: string }[] = []
  while ((m = re.exec(said))) {
    const h = Number(m[1])
    const min = m[2] ? Number(m[2]) : 0
    if (h > 23 || min > 59) continue
    raw.push({ h, min, ...(m[3] ? { ap: m[3][0] } : {}) })
  }
  // "9 and 9:30pm": a bare hour takes the next one's am/pm only when that keeps the order sensible; else a lone
  // first hour is morning and a lone second is evening (the brief and the check-in).
  raw.forEach((t, i) => {
    let h = t.h
    const ap = t.ap ?? (raw.length === 2 ? (i === 0 ? (h >= 12 ? undefined : "a") : h < 12 ? "p" : undefined) : undefined)
    if (ap === "p" && h < 12) h += 12
    if (ap === "a" && h === 12) h = 0
    out.push(`${String(h).padStart(2, "0")}:${String(t.min).padStart(2, "0")}`)
  })
  return out
}

/** "Books to read: Dune, Piranesi" → { list: "Books to read", items: ["Dune", "Piranesi"] }. Lines with no name go on the last named list. */
export function parseListAnswer(text: string, fallback = "Someday"): { list: string; item: string }[] {
  const out: { list: string; item: string }[] = []
  let current = fallback
  // "Books: Dune, Circe. Groceries: eggs" on one line is two lists: a new "Name:" after . or ; starts a line.
  const lines = text.replace(/[.;]\s+(?=[A-Za-z][^:.;,\n]{1,46}:\s)/g, "\n")
  for (const raw of lines.split(/\n+/)) {
    const line = raw.trim()
    if (!line) continue
    const m = /^([^:]{2,48}):\s*(.*)$/.exec(line)
    if (m) {
      current = capFirst(m[1]!.replace(/^(?:my|a|the)\s+/i, "").trim())
      for (const item of splitItems(m[2]!)) out.push({ list: current, item: capFirst(item) })
    } else {
      for (const item of splitItems(line)) out.push({ list: current, item: capFirst(item) })
    }
  }
  return out
}

/** "Marilyn - best friend", "Carl (partner)", "mom" → name and who they are to you. */
export function parsePerson(text: string): { name: string; who?: string } {
  const t = text.trim()
  const m = /^(.+?)\s*(?:[-–—:=]|\(|,\s*(?:my\s+)?)\s*(.+?)\)?$/.exec(t)
  if (m && m[1]!.length <= 40) return { name: capFirst(m[1]!.trim()), who: m[2]!.trim().replace(/^my\s+/i, "") }
  return { name: capFirst(t) }
}

/** A goal's horizon when the line says it ("this year: …", "someday", "by june"), else null. */
export type GoalHorizon = "life" | "year" | "quarter" | "month" | "week"

export function horizonOf(text: string): GoalHorizon | null {
  const s = norm(text)
  if (/\b(this week|by (sunday|friday|the weekend)|next few days)\b/.test(s)) return "week"
  if (/\b(this month|by the end of the month|in (a|one) month|next month)\b/.test(s)) return "month"
  if (/\b(this season|this quarter|next (3|three) months|by (spring|summer|fall|autumn|winter))\b/.test(s)) return "quarter"
  if (/\b(this year|by the end of the year|in 20\d\d|by 20\d\d|next year)\b/.test(s)) return "year"
  if (/\b(someday|one day|life ?long|lifetime|in my life|eventually|before i die|long[- ]term|ever)\b/.test(s)) return "life"
  return null
}

/** "this year: run a marathon, save 10k" sections → each goal with the horizon its section or its own words name. */
export function parseGoals(text: string, fallback: GoalHorizon): { title: string; horizon: GoalHorizon }[] {
  const out: { title: string; horizon: GoalHorizon }[] = []
  let section: GoalHorizon | null = null
  // "this year: a, b. this month: c" on one line: each horizon label starts a new section.
  const lines = text.replace(/[\s.;,]+(?=(?:this (?:week|month|season|quarter|year)|next (?:week|month|year)|someday|one day|eventually|long[- ]term|lifetime|life)\s*:)/gi, "\n")
  for (const raw of lines.split(/\n+/)) {
    let line = raw.trim()
    if (!line) continue
    const head = /^([^:]{2,40}):\s*(.*)$/.exec(line)
    if (head && horizonOf(head[1]!)) {
      section = horizonOf(head[1]!)
      line = head[2]!
    }
    for (const item of splitItems(line)) {
      const own = horizonOf(item)
      const title = capFirst(item.replace(/\b(this week|this month|this season|this quarter|this year|someday|one day|eventually|long[- ]term)\b/gi, " ").replace(/\s+/g, " ").trim().replace(/[,\s]+$/, ""))
      if (title.length >= 2) out.push({ title, horizon: own ?? section ?? fallback })
    }
  }
  return out
}

/** Same thing said twice, spacing, case and punctuation aside. */
export function sameWords(a: string, b: string): boolean {
  const x = a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const y = b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  return !!x && x === y
}
