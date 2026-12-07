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
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const MANY_HEAD = new RegExp(
  String.raw`^(?:(?:ok(?:ay)?|hey|bim|so|also|now|please|can you|could you|i want to|i wanna|let's|lets)[,\s]+)*` +
    String.raw`(?:create|make|start|set\s+up|open|add|new)\s+(?:me\s+)?` +
    String.raw`(?:(\d+|a|an|one|two|three|four|five|six)\s+|(?:a\s+)?(couple|pair)\s+(?:of\s+)?)?(?:new\s+)?` +
    String.raw`(operations?|projects?|ops?)\b\s*([\s\S]*)$`,
  "i",
)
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
  const rest = m[4] ?? ""
  // The names are in the first sentence; the statuses come after.
  const cut = /\.(?:\s|$)|;/.exec(rest)
  const head = cut ? rest.slice(0, cut.index) : rest
  const tail = cut ? rest.slice(cut.index + 1) : ""
  const names = [...new Map(namesFrom(head).filter((n) => n.length <= 60).map((n) => [n.toLowerCase(), n])).values()]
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
    const bare = /^\s*(?:(?:its|the)\s+)?status\s*(?:is|=|:)?\s*([\s\S]+)$/i.exec(tail)
    if (bare) status.set(names[0]!, clean(bare[1]!))
  }
  return {
    kind: "create-many",
    ...(count ? { count } : {}),
    ops: names.map((name) => ({ name, ...(status.get(name) ? { status: status.get(name)! } : {}) })),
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

  let stage: OperationStage = "active"
  if (DROPPED.test(s)) stage = "abandoned"
  else if (PAUSED.test(s)) stage = "paused"
  else if (ALL_DONE.test(s.trim())) stage = "done"
  else if (NOT_STARTED.test(s) && !done.length) stage = "planning"
  return { stage, phases }
}

/** Words that say the operation is software, so it gets the Project panels. */
export const COMPUTER_WORK =
  /\b(?:cod(?:e|ing)|app|apps|beta|alpha|launch(?:ing)?|ship(?:ping)?|deploy\w*|release|redesign|design(?:ing)?|ui|ux|bugs?|debug\w*|website|site|api|server|backend|frontend|prototype|mvp|testflight|app\s+store|repo|build)\b/i
