/**
 * lib/ops-bimby/status.ts — Several operations in one line, and what each one's status says (pure)
 *
 * - **Many.** "create 2 new operations, 1 for <A> and 1 for <B>. <A> status is …, <B> status …": the names, and
 *   the words said about each one.
 * - **Status.** "finished designing and coding (ready for private beta), refining and launching now" → the stage
 *   (active), the phases done (Design, Code), and the phases left in the order said (Private beta, Refine,
 *   Launch). "mostly works but still needs refinement and redesign before launch" → Build done, then Refine,
 *   Redesign, Launch. Rules over classes of status words; no names, no models.
 */
import type { OperationStage } from "@/lib/operation-types"

export interface ManyOp {
  name: string
  /** The words said about this one, as said ("finished designing … launching now"). */
  status?: string
  /** "Put on its to do list "A" "B"": each one, as said. */
  todos?: string[]
}

export interface ManyAsk {
  kind: "create-many"
  /** The number said ("2 new operations"), when one was. */
  count?: number
  ops: ManyOp[]
}

export interface StatusPhase {
  title: string
  done: boolean
}

export interface ReadStatus {
  stage: OperationStage
  phases: StatusPhase[]
}

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, pair: 2 }
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,:;.-]+|[\s,:;.!-]+$/g, "").trim()
const unquote = (s: string) => clean(s).replace(/^["“'‘]+|["”'’]+$/g, "").trim()
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const MANY_HEAD = new RegExp(
  String.raw`^(?:(?:ok(?:ay)?|hey|bim|so|also|now|please|can you|could you|i want to|i wanna|let's|lets)[,\s]+)*` +
    String.raw`(?:create|make|start|set\s+up|open|add|new)\s+(?:me\s+)?` +
    String.raw`(?:(\d+|a|an|one|two|three|four|five|six)\s+|(?:a\s+)?(couple|pair)\s+(?:of\s+)?)?(?:new\s+)?` +
    String.raw`(operations?|projects?|ops?)\b\s*([\s\S]*)$`,
  "i",
)
/** "if it doesn't already exist", "if there isn't one yet", "unless it's there": make-or-use is what create does anyway. */
const IF_MISSING =
  /\s*,?\s*\b(?:(?:only\s+)?if|unless)\s+(?:it|one|that|there)\s*(?:'s|’s|is|does|isn'?t|isn’t|doesn'?t|doesn’t|does\s+not|is\s+not)?\s*(?:not\s+)?(?:already\s+)?(?:exists?|there|made|one|in\s+there)(?:\s+(?:yet|already))?\b|\s*,?\s*\bif\s+(?:not|needed|missing)(?:\s+(?:already\s+)?(?:there|made))?\b/gi

/**
 * Where a to-do list starts: "put on (the) to do list for operation", "add to its to-dos:", "to do: …".
 * Group 1 is what follows.
 */
const TODO_LEAD =
  /(?:^|[.;!]\s*|\s+(?:and|also|then)\s+)(?:(?:please|also|and|then)\s+)*(?:(?:put|add|stick|throw)\s+(?:(?:these|this|the\s+following|them)\s+)?(?:on(?:to)?|to|in(?:to)?)\s+(?:the\s+|its\s+|my\s+|their\s+|that\s+)?(?:operation'?s\s+)?to[\s-]?do(?:s|\s+list)?(?:\s+(?:for|of|on)\s+(?:the\s+|that\s+)?(?:operation|op|project|it)\b)?|(?:its\s+|the\s+)?to[\s-]?do(?:s|\s+list)?\s*(?:is|are)?(?=\s*[:\-–—]))\s*[:\-–—]?\s*([\s\S]*)$/i

/** Commas and semicolons outside brackets. */
function splitOutside(s: string, sep: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++
    else if ((ch === ")" || ch === "]") && depth > 0) depth--
    if (depth === 0 && sep.test(ch)) {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out
}

function closeParens(s: string): string {
  const open = (s.match(/\(/g) ?? []).length - (s.match(/\)/g) ?? []).length
  return open > 0 ? `${s}${")".repeat(open)}` : s
}

/**
 * The items of a to-do list said in a line. Quoted ones are each an item ("A" "B" "C", the last quote may be
 * left open). Else commas, semicolons and new lines split it, outside brackets.
 */
export function readTodoItems(body: string): string[] {
  const tidy = (x: string) => {
    const t = closeParens(clean(x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/^(?:and|&)\s+/i, "")))
    return t ? t[0]!.toUpperCase() + t.slice(1) : ""
  }
  const quoted = [...body.matchAll(/["“”]([^"“”]+)(?:["“”]|$)/g)].map((m) => m[1]!)
  const parts = quoted.length ? quoted : splitOutside(body, /[,;\n]/)
  const seen = new Set<string>()
  return parts.map(tidy).filter((t) => t.length >= 2 && !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()))
}

/** "1 for A and 1 for B", "one for A, another for B", "the other for C". */
const EACH_FOR = /\b(?:\d+|one|another|the\s+other|a\s+second|a\s+third)\s+(?:for|called|named)\s+["“'‘]?([^,;."”'’]+?)["”'’]?(?=\s*(?:,|;|\.(?:\s|$)|\band\b|$))/gi
/** "for A and B", "called A, B and C", ": A and B". */
const LIST_FOR = /^[\s,:-]*(?:(?:one\s+)?(?:each\s+)?(?:for|called|named|titled)\s+|:\s*)([\s\S]+)$/i

function namesFrom(head: string): string[] {
  const each = [...head.matchAll(EACH_FOR)].map((m) => clean(m[1]!))
  if (each.length) return each
  const list = LIST_FOR.exec(head)
  if (!list) return []
  return list[1]!
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i)
    .map((s) => clean(s.replace(/^["“'‘]|["”'’]$/g, "")))
    .filter(Boolean)
}

/** Where a name starts its status: "<name> status is", "<name>'s status:", "<name> is", "<name>:", "<name> -". */
function statusStart(text: string, name: string, from: number): { at: number; body: number } | null {
  const re = new RegExp(String.raw`\b${esc(name)}(?:'s)?\s*(?:(?:current\s+)?status\s*(?:is|=|:)?\s*|is\s+(?:at\s+|in\s+)?|[:\-–—]\s*)`, "gi")
  re.lastIndex = from
  const m = re.exec(text)
  return m ? { at: m.index, body: m.index + m[0].length } : null
}

/** "create 2 new operations, 1 for <A> and 1 for <B>. <A> status is …" → names and their statuses. Null for a single create. */
export function readMany(text: string): ManyAsk | null {
  const t = text.trim()
  const m = MANY_HEAD.exec(t)
  if (!m) return null
  const said = (m[1] ?? m[2] ?? "").toLowerCase()
  const count = said ? (Number(said) || NUM[said]) : undefined
  const noun = m[3]!.toLowerCase()
  let rest = m[4] ?? ""
  // A to-do list said at the end is cut off first, so its items are not read as statuses.
  const todo = TODO_LEAD.exec(rest)
  const todoBody = todo ? todo[1]! : ""
  if (todo) rest = rest.slice(0, todo.index)
  // The names are in the first sentence; the statuses come after.
  const cut = /\.(?:\s|$)|;/.exec(rest)
  const head = (cut ? rest.slice(0, cut.index) : rest).replace(IF_MISSING, "")
  const tail = cut ? rest.slice(cut.index + 1) : ""
  let names = [...new Map(namesFrom(head).filter((n) => n.length <= 60).map((n) => [n.toLowerCase(), n])).values()]
  // "create operation Ferry Map": one bare name right after the word operation (singular only).
  if (!names.length && /^(?:operation|project|op)$/.test(noun)) {
    const bare = unquote(head)
    if (bare && bare.split(/\s+/).length <= 6 && bare.length <= 60 && !/^(?:for|called|named|titled|to|that|which|about|with|and|so|of|the\s+\w+\s+(?:i|we))\b/i.test(bare)) names = [bare]
  }
  if (!names.length) return null
  // One name needs "new" or the word operation: "start a project for my sister" is a thought, not a command.
  if (names.length === 1 && !/\bnew\b/i.test(m[0].slice(0, m[0].length - rest.length)) && !/^op/.test(noun)) return null

  const starts = names
    .map((name) => ({ name, hit: statusStart(tail, name, 0) }))
    .filter((s): s is { name: string; hit: { at: number; body: number } } => !!s.hit)
    .sort((a, b) => a.hit.at - b.hit.at)
  const status = new Map<string, string>()
  starts.forEach((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1]!.hit.at : tail.length
    const body = clean(tail.slice(s.hit.body, end).replace(/[,;\s]+(?:and|while|whereas)?\s*$/i, ""))
    if (body) status.set(s.name, body)
  })
  // One operation and a bare "status is …" after it.
  if (names.length === 1 && !status.size) {
    const bare = /^\s*(?:(?:its|the|our|my)\s+)?(?:current\s+)?status\s*(?:is|=|:)?\s*([\s\S]+)$/i.exec(tail)
    if (bare) status.set(names[0]!, clean(bare[1]!))
  }
  // The to-dos go on the operation named right after the lead ("to do list for B: …"), else the last one named.
  let todoFor = names.at(-1)!
  let todoText = todoBody
  for (const n of names) {
    const lead = new RegExp(String.raw`^\s*(?:for\s+|of\s+|on\s+)?(?:the\s+)?(?:operation\s+|op\s+|project\s+)?["“]?${esc(n)}["”]?\s*[:\-–—]?\s*`, "i").exec(todoText)
    if (lead) {
      todoFor = n
      todoText = todoText.slice(lead[0].length)
      break
    }
  }
  const todos = todoText ? readTodoItems(todoText) : []
  return {
    kind: "create-many",
    ...(count ? { count } : {}),
    ops: names.map((name) => ({
      name,
      ...(status.get(name) ? { status: status.get(name)! } : {}),
      ...(todos.length && name === todoFor ? { todos } : {}),
    })),
  }
}

// ---------------------------------------------------------------- status → stage and phases

/** Verbs that end in a silent e, so "coding" is Code, not Cod. */
const E_VERBS = new Set(
  "code write refine prototype release price package outline analyze analyse organize optimize finalize finalise produce compose prepare configure migrate integrate automate validate update iterate scope rewrite tune use make take name style shape license curate create stage".split(" "),
)
/** -ing words that are the phase's name already. */
const NOUN_ING = new Set("marketing branding onboarding pricing packaging fundraising hiring staging beta-testing".split(" "))
/** -ment and -ion nouns said for a phase. */
const NOUNS: Record<string, string> = {
  refinement: "refine",
  development: "develop",
  improvement: "improve",
  improvements: "improve",
  deployment: "deploy",
  polishing: "polish",
  completion: "finish",
  testing: "test",
  tests: "test",
  coding: "code",
  launching: "launch",
}

/** "designing" → "Design", "refinement" → "Refine", "private beta" → "Private beta". */
export function phaseTitle(words: string): string {
  const w = clean(words.toLowerCase().replace(/^(?:the|a|an|some|more|a\s+bit\s+of|a\s+little|final|full|its|it|a\s+few)\s+/g, ""))
  if (!w) return ""
  const one = w.split(" ")
  if (one.length === 1) {
    const word = one[0]!
    let base = NOUNS[word] ?? word
    if (base === word && word.endsWith("ing") && word.length > 5 && !NOUN_ING.has(word)) {
      base = word.slice(0, -3)
      if (/([bdgklmnprt])\1$/.test(base)) base = base.slice(0, -1)
      if (E_VERBS.has(`${base}e`)) base = `${base}e`
    }
    return base[0]!.toUpperCase() + base.slice(1)
  }
  return w[0]!.toUpperCase() + w.slice(1)
}

/** "designing and coding", "refinement, redesign & polish" → the parts. */
function listParts(s: string): string[] {
  return s
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s*\/\s*/i)
    .map((p) => clean(p))
    .filter((p) => p && p.split(" ").length <= 3)
}

const STOP = String.raw`(?=\s*(?:[,;(.)]|\bbut\b|\bnow\b|\bbefore\b|\bthen\b|\bso\b|$))`
const DONE_RE = new RegExp(String.raw`\b(?:finished|done\s+(?:with\s+)?|completed|complete\s+with|wrapped\s+up|through\s+(?:with\s+)?|past)\s+((?:[a-z-]+)(?:\s*(?:,|and|&)\s*[a-z-]+|\s+[a-z-]+){0,5}?)${STOP}`, "gi")
const READY_RE = new RegExp(String.raw`\bready\s+(?:for|to)\s+(?:a\s+|the\s+)?((?:[a-z-]+)(?:\s+[a-z-]+){0,2}?)${STOP}`, "gi")
const NOW_RE = /(?:^|[,;(]\s*|\b(?:currently|now)\s+)((?:[a-z-]+ing)(?:\s*(?:,|and|&)\s*[a-z-]+ing)*)(?:\s+(?:it\s+)?(?:now|currently|right now|atm)\b|(?=\s*[,;.)]|$))/gi
const NEEDS_RE = new RegExp(String.raw`\b(?:still\s+)?(?:needs?|requires?|left\s+(?:is|to\s+do)?:?|next\s+(?:is|up)?:?|has\s+to\s+(?:get|have))\s+(?:some\s+|a\s+|more\s+)?((?:[a-z-]+)(?:\s*(?:,|and|&)\s*[a-z-]+|\s+[a-z-]+){0,5}?)${STOP}`, "gi")
const BEFORE_RE = /\bbefore\s+(?:the\s+|a\s+|it\s+can\s+|we\s+|i\s+)?((?:public\s+|full\s+|soft\s+|official\s+)?(?:launch|launching|release|releasing|ship|shipping|go(?:ing)?\s+live|beta|public\s+beta))\b/gi
const WORKS = /\b(?:(?:mostly|basically|kinda|kind\s+of|sort\s+of|largely)\s+)?(?:works|working|functional|functions)\b(?!\s+on\b)/i

/** Whole-operation stages said outright. */
const PAUSED = /\b(?:paused|on\s+hold|shelved|parked|back\s*burner|on\s+ice)\b/i
const DROPPED = /\b(?:abandoned|dropped|killed|scrapped|giving\s+up|gave\s+up)\b/i
const ALL_DONE = /^(?:(?:all|totally|fully|completely)\s+)?(?:done|finished|complete|completed|launched|shipped|released|live)\b[\s.!]*$/i
const NOT_STARTED = /\b(?:just\s+an\s+idea|not\s+started|haven'?t\s+started|have\s+not\s+started|idea\s+stage|planning\s+stage)\b/i

/**
 * A status said in words → the operation's stage and its phases, in order: what is done first, then what is
 * being done now, then what is next, then what it is "before".
 */
export function readStatus(status: string): ReadStatus {
  const s = status.toLowerCase().replace(/[’']/g, "'")
  const done: string[] = []
  const left: { at: number; title: string }[] = []
  const add = (into: string[], title: string) => {
    if (title && !into.some((x) => x.toLowerCase() === title.toLowerCase())) into.push(title)
  }
  const later = (at: number, title: string) => {
    if (title && !left.some((x) => x.title.toLowerCase() === title.toLowerCase())) left.push({ at, title })
  }

  if (WORKS.test(s) && !/\b(?:doesn'?t|does\s+not|not|barely)\s+(?:\w+\s+)?works?\b/.test(s)) add(done, "Build")
  for (const m of s.matchAll(DONE_RE)) for (const p of listParts(m[1]!)) add(done, phaseTitle(p))
  for (const m of s.matchAll(READY_RE)) later(m.index!, phaseTitle(m[1]!.replace(/^(?:go\s+into|enter|start)\s+/, "")))
  for (const m of s.matchAll(NOW_RE)) for (const p of listParts(m[1]!)) later(m.index!, phaseTitle(p))
  for (const m of s.matchAll(NEEDS_RE)) for (const p of listParts(m[1]!)) later(m.index!, phaseTitle(p))
  // "… before launch" is the last phase, wherever it was said.
  const before = [...s.matchAll(BEFORE_RE)].map((m) => phaseTitle(m[1]!.replace(/\bgo(?:ing)?\s+live\b/, "launch")))

  const doneKeys = new Set(done.map((d) => d.toLowerCase()))
  const phases: StatusPhase[] = [
    ...done.map((title) => ({ title, done: true })),
    ...left
      .sort((a, b) => a.at - b.at)
      .filter((x) => !doneKeys.has(x.title.toLowerCase()) && !before.some((b) => b.toLowerCase() === x.title.toLowerCase()))
      .map((x) => ({ title: x.title, done: false })),
    ...before.filter((b, i, all) => all.indexOf(b) === i && !doneKeys.has(b.toLowerCase())).map((title) => ({ title, done: false })),
  ]

  // Nothing read as a phase word, but the status says what is being done: "making the menu site and
  // finishing the mockups while still brainstorming more" → one open phase per thing being done.
  if (!phases.length) for (const title of doingNow(status)) phases.push({ title, done: false })

  let stage: OperationStage = "active"
  if (DROPPED.test(s)) stage = "abandoned"
  else if (PAUSED.test(s)) stage = "paused"
  else if (ALL_DONE.test(s.trim())) stage = "done"
  else if (NOT_STARTED.test(s) && !done.length) stage = "planning"
  return { stage, phases }
}

/** Where one thing being done ends and the next starts: a comma or a joining word, then an -ing verb. */
const DOING_JOIN = /(?:\s*[,;]\s*(?:and\s+|while\s+|plus\s+)?|\s+(?:and|while|whilst|plus|as\s+well\s+as|alongside)\s+)(?=(?:(?:still|also|then|currently|now|at\s+the\s+same\s+time)\s+)*[a-z]+ing\b)/gi
const DOING_LEAD = /^(?:(?:still|also|then|currently|now|right\s+now|at\s+the\s+same\s+time|i'?m|i\s+am|we'?re|we\s+are|busy)\s+)*([a-z]+ing)\b\s*(.*)$/i

/**
 * "making the merch menu website and finishing the design mockups and variations while still also brainstorming
 * more (both adding and pruning)" → "Make the merch menu website", "Finish the design mockups and variations",
 * "Brainstorm more (both adding and pruning)". Only clauses that open on an -ing verb; brackets stay whole.
 */
export function doingNow(status: string): string[] {
  const s = clean(status)
  // Mask brackets so "(both adding and pruning)" is not split.
  let depth = 0
  const masked = [...s].map((ch) => {
    if (ch === "(" || ch === "[") depth++
    const out = depth > 0 ? "_" : ch
    if ((ch === ")" || ch === "]") && depth > 0) depth--
    return out
  }).join("")
  const cuts = [0]
  for (const m of masked.matchAll(DOING_JOIN)) cuts.push(m.index!, m.index! + m[0].length)
  cuts.push(s.length)
  const out: string[] = []
  for (let i = 0; i < cuts.length; i += 2) {
    const clause = clean(s.slice(cuts[i], cuts[i + 1]))
    const m = DOING_LEAD.exec(clause)
    if (!m || NOUN_ING.has(m[1]!.toLowerCase()) || m[1]!.length <= 5) continue
    const verb = phaseTitle(m[1]!)
    const rest = closeParens(clean(m[2]!))
    const title = rest ? `${verb} ${rest}` : verb
    out.push(title.length <= 90 ? title : `${title.slice(0, 88).replace(/\s+\S*$/, "")}…`)
  }
  return out.length >= 1 && out.length <= 6 ? out : []
}

/** Words that say the operation is software, so it gets the Project panels. */
export const COMPUTER_WORK =
  /\b(?:cod(?:e|ing)|app|apps|beta|alpha|launch(?:ing)?|ship(?:ping)?|deploy\w*|release|redesign|design(?:ing)?|ui|ux|bugs?|debug\w*|website|site|api|server|backend|frontend|prototype|mvp|testflight|app\s+store|repo|build)\b/i
