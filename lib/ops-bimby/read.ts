/**
 * lib/ops-bimby/read.ts — What a BIM line asks of the Operations BIMBY (pure)
 *
 * Three shapes. No stores, no models.
 * - **Create.** "create a project under studio work in operations called "Lighthouse Film" and add all this to
 *   it": the name, the operation or category it goes under, and whether the notes just kept go on it.
 * - **To do.** "<operation name>: write the storm scene": the run checks the prefix against your operations.
 * - **Plan.** "goal: brainstorm 50 ideas, outline 10. then write 1 … then film them": the run puts it on the
 *   operation just named. Each "then" is a phase, each comma part a step, a trailing statement a note.
 */

export type OpsAsk =
  | { kind: "create"; name: string; under?: string; attachRecent: boolean }
  | { kind: "todo"; prefix: string; what: string }
  | { kind: "plan"; body: string }

export interface PlanPhase {
  title: string
  steps: string[]
}

export interface ReadPlan {
  phases: PlanPhase[]
  /** Sentences that say how, not what to do ("A lot of the scripts will be heavy on improv"). */
  notes: string[]
}

const OP_NOUN = String.raw`(?:project|operation|op)`
const CREATE = new RegExp(
  String.raw`^(?:(?:ok(?:ay)?|hey|bim|so|also|now|please|can you|could you)[,\s]+)*(?:create|make|start|set\s+up|open|add|new)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+)?${OP_NOUN}\b\s*(.*)$`,
  "i",
)
/** "and add all this to it", "with all of that", "and put everything above in it". */
const ATTACH_TAIL =
  /[,\s]*(?:and\s+|then\s+|&\s+)?(?:add|put|attach|file|move|throw|stick|include)\s+(?:all\s+(?:of\s+)?)?(?:this|that|these|those|everything|it\s+all|them|the\s+(?:notes?|ideas?|pastes?|above))(?:\s+(?:above|stuff|notes?|ideas?))?\s*(?:(?:to|in|into|on|onto|under)\s+(?:it|there|that|the\s+(?:project|operation|op)))?[\s.!]*$|[,\s]+with\s+(?:all\s+(?:of\s+)?)?(?:this|that|these|everything(?:\s+above)?)[\s.!]*$/i
const NAMED = /\b(?:called|named|titled|title(?:d)?\s+it|name(?:d)?\s+it)\s+["“'‘]?(.+?)["”'’]?\s*$/i
const IN_OPS = /\s*\b(?:in|on|under|to)\s+(?:the\s+|my\s+)?(?:operations|ops)(?:\s+(?:tab|page|room|board))?\b/gi
const UNDER = /\b(?:under|inside|within|in|for|as\s+part\s+of|part\s+of)\s+(?:the\s+|my\s+)?(.+?)\s*$/i

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,:;.-]+|[\s,:;.!-]+$/g, "").trim()
const unquote = (s: string) => clean(s).replace(/^["“'‘]+|["”'’]+$/g, "").trim()

function readCreate(text: string): OpsAsk | null {
  const m = CREATE.exec(text.trim())
  if (!m) return null
  let rest = m[1] ?? ""
  const attachRecent = ATTACH_TAIL.test(rest)
  rest = rest.replace(ATTACH_TAIL, "")
  const named = NAMED.exec(rest)
  if (!named) return null // "start a project" with no name is a thought, not a command.
  const name = unquote(named[1]!)
  let head = rest.slice(0, named.index).replace(IN_OPS, " ")
  head = clean(head)
  const under = UNDER.exec(head)
  const where = under ? unquote(under[1]!.replace(/\s+(?:operation|op|project|category|area|folder)$/i, "")) : ""
  if (!name || name.length > 80) return null
  return { kind: "create", name, ...(where && where.length <= 60 ? { under: where } : {}), attachRecent }
}

/** "goal:", "the goal is", "plan:", "steps:", "phases:", "roadmap:". */
const PLAN_LEAD = /^(?:(?:ok(?:ay)?|so|also|and)[,\s]+)*(?:(?:the|my|main|overall|end)\s+)?(?:goals?|plan|steps|phases|roadmap|milestones)\s*(?:is|are|=)?\s*[:\-–—]\s*([\s\S]+)$/i

/** "<name>: <what>". The run decides whether the name is an operation. */
const PREFIXED = /^([^:\n]{3,60}?)\s*[:\-–—]\s+([\s\S]{3,})$/
/** A prefix that is a clock, a BIM verb or a plan lead, never an operation's name. */
const NOT_A_NAME = /^(?:\d|(?:at|log|todo|to ?do|groc|grocery|note|notes|remember|idea|ideas|more ideas|inbox|reminder|remind me|goal|goals|plan|steps|phases|q|question|fyi|ps|edit|update|re|day log|week log)$)/i

export function readOpsAsk(text: string): OpsAsk | null {
  const t = text.trim()
  if (!t || t.length > 4000) return null
  const create = readCreate(t)
  if (create) return create
  const plan = PLAN_LEAD.exec(t)
  if (plan && plan[1]!.trim().length >= 8) return { kind: "plan", body: plan[1]!.trim() }
  const pre = PREFIXED.exec(t)
  if (pre && !NOT_A_NAME.test(pre[1]!.trim()) && !/\bhttps?$/i.test(pre[1]!)) {
    return { kind: "todo", prefix: clean(pre[1]!), what: clean(pre[2]!) }
  }
  return null
}

/** "Lighthouse  Film" and "lighthouse film" are one name. */
export function nameKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[“”"'‘’]/g, "")
    .replace(/\b(?:the|operation|op|project)\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

// ---------------------------------------------------------------- the plan

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s).replace(/\bi\b/g, "I")

/** "film them (grouping by location" → "film them (grouping by location)". */
function closeParens(s: string): string {
  const open = (s.match(/\(/g) ?? []).length - (s.match(/\)/g) ?? []).length
  return open > 0 ? `${s.replace(/[\s.,]+$/, "")}${")".repeat(open)}` : s
}

/** Commas outside brackets. An unclosed bracket runs to the end of the part. */
function commaParts(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++
    else if ((ch === ")" || ch === "]") && depth > 0) depth--
    if (ch === "," && depth === 0) {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out.map(clean).filter(Boolean)
}

const FILLER = /^(?:etc\.?(?:\s+etc\.?)*|and so on|and more|so on|\.\.\.|…)$/i
/** A sentence that says how, not what to do: it opens on a subject, not a verb. */
const STATEMENT = /^(?:a lot|lots|most|some|all of|many|the|this|that|these|those|it|it's|its|they|there|we|i|my|our|each|every|note)\b/i
/** "for each scene", "per chapter": a lead that scopes the steps after it. */
const SCOPE = /^(?:for\s+(?:each|every|all)|per|on\s+each|with\s+each)\s+\S+(?:\s+\S+)?$/i

function shortTitle(s: string): string {
  const t = clean(s.replace(/\s*\([^)]*\)?/g, " ").replace(/\s+/g, " "))
  if (t.length <= 70) return cap(t)
  return `${cap(t.slice(0, 68).replace(/\s+\S*$/, ""))}…`
}

/** Split at each "then" outside brackets: "(approved by then)" stays in its step. */
function thenParts(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  const re = /[()[\]]|\s*(?:,\s*)?\b(?:and\s+)?then\b\s*/gi
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const ch = m[0]
    if (ch === "(" || ch === "[") depth++
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      out.push(s.slice(from, m.index))
      from = m.index + ch.length
    }
  }
  out.push(s.slice(from))
  return out
}

/**
 * "brainstorm 50 ideas, outline 10. then write 1, at least 3, etc then edit … then for each scene, send the
 * scripts, do a table read. A lot of it will be improv." → phases with steps, and the note.
 */
export function readPlan(body: string): ReadPlan {
  const sentences = body
    .replace(/\r?\n+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean)
  const notes: string[] = []
  const work: string[] = []
  sentences.forEach((s, i) => {
    if (i > 0 && STATEMENT.test(s) && !/\bthen\b/i.test(s)) notes.push(`${cap(clean(s))}.`)
    else work.push(s)
  })
  const phases: PlanPhase[] = []
  for (const seg of thenParts(work.join(" "))) {
    const parts = commaParts(seg.replace(/[.!]+\s*$/, "")).filter((p) => !FILLER.test(p))
    if (!parts.length) continue
    const scope = parts.length > 1 && SCOPE.test(parts[0]!) ? parts.shift()! : null
    const steps = parts.map((p) => closeParens(cap(p.replace(/\s*\betc\.?(?:\s+etc\.?)*\s*$/i, "").replace(/[.!]+$/, ""))))
    const title = scope ? cap(scope) : shortTitle(parts[0]!)
    phases.push({ title, steps: steps.length > 1 || scope ? steps : [] })
  }
  return { phases, notes }
}
