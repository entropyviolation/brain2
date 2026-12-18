/**
 * lib/operation-bimby/status-update.ts — Read a sectioned status update
 *
 * Pure. A status update pasted into an operation's BIMBY tab has headed
 * sections: what the product is, what got done, where things stand, what is
 * next, what is still needed, what can wait, what it costs, and things noticed.
 * Each line is read by its section, so a done line, a to-do, a risk, a decision
 * and a cost each go to their own place. Code only: it names what it read and
 * never invents a title that is not in the person's words.
 *
 * `planStatusUpdate` then matches the lines against the operation's open
 * to-dos: a done line ticks the to-do it plainly names, a to-do already there
 * gets a note instead of a twin, and a risk is tied to the step it is about.
 * `status-update-apply.ts` writes the plan in one undo step.
 */

/** Attributes on a Budget list row (one cost). */
export const BUDGET_ATTR = {
  amount: "budgetAmount",
  low: "budgetLow",
  high: "budgetHigh",
  cadence: "budgetCadence",
  kind: "budgetKind",
  status: "budgetStatus",
} as const

/** Attribute on a to-do a status update made: the update's date. */
export const FROM_UPDATE = "fromStatusUpdate"

export function budgetListId(operationId: string): string {
  return `op-budget-${operationId}`
}

export type SectionRole = "title" | "info" | "done" | "state" | "next" | "needed" | "later" | "cost" | "issues" | "note"
export type CostKind = "spent" | "monthly" | "per use" | "other"

export interface UpdateLine {
  /** The line as pasted, bullet and backticks off. */
  text: string
  /** The words before a leading `Label:`, when there is one. */
  label?: string
  /** The words after the label, or the whole line. */
  body: string
  role: SectionRole
  /** The heading the line sits under, as written. */
  section: string
  /** Table cells, when the line is a table row. */
  cells?: string[]
}

export interface UpdateSection {
  heading: string
  role: SectionRole
  costKind?: CostKind
  lines: UpdateLine[]
}

export interface CostLine {
  name: string
  /** The amount in the person's words ("$5 a month", "check", "2.9% + $0.30 per charge"). */
  amount: string
  low?: number
  high?: number
  cadence: "once" | "month" | "year" | "per order" | "per preview" | "per charge" | "variable" | ""
  kind: CostKind
  /** paid, check (no real number yet), free, expected, estimate. */
  status: "paid" | "check" | "free" | "expected" | "estimate"
  note: string
}

export interface StatusUpdate {
  /** The name the update gives the project ("Lighthouse Reel status update" → "Lighthouse Reel"). */
  name?: string
  /** YYYY-MM-DD the update is about, from "(Dec 18)" or the like; else today. */
  date: string
  dateSaid: boolean
  sections: UpdateSection[]
  costs: CostLine[]
  /** Totals and cost talk that is not one line item. */
  costNotes: string[]
  /** Lines that were talk to an assistant, not facts ("also include …", "Yes, I'll …"). */
  chatter: string[]
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const TITLE_WORDS = /\b(status update|progress update|update|status|recap|report|where things stand)\b/i

/** "Lighthouse Reel status update (Dec 18)" → name and date. */
export function readTitle(line: string, now: Date): { name?: string; date?: string } {
  const out: { name?: string; date?: string } = {}
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i.exec(line)
  if (m) {
    const month = MONTHS.indexOf(m[1]!.toLowerCase())
    const day = Number(m[2])
    let d = new Date(now.getFullYear(), month, day)
    if (d.getTime() - now.getTime() > 45 * 86400000) d = new Date(now.getFullYear() - 1, month, day)
    out.date = dateKey(d)
  }
  const t = TITLE_WORDS.exec(line)
  if (t && t.index > 0) {
    const name = line.slice(0, t.index).replace(/[–—:\-|·]+\s*$/, "").trim()
    if (name && name.length <= 60) out.name = name
  }
  return out
}

// ---------------------------------------------------------------- sections

const ROLE_RULES: [SectionRole, RegExp][] = [
  ["later", /\b(after launch|optional|later|nice to have|someday|backlog|eventually)\b/i],
  ["needed", /\b(still needed|still need|needed|before (?:real money|launch|going live|we launch|taking orders)|blockers?|required|remaining|left to do|must do)\b/i],
  ["issues", /\b(noticed|issues?|concerns?|problems?|warnings?|gotchas?|bugs?)\b/i],
  ["done", /\b(done|finished|completed|shipped|accomplished|wins?|got done)\b/i],
  ["next", /^(?:next|up next|next steps?|to ?do|todo|plan)\b|\bnext steps?\b/i],
  ["state", /\b(where things stand|stand(?:s)? right now|right now|current state|state of|status|risks?|caveats?|open questions?)\b/i],
  ["cost", /\b(costs?|budget|spent|spend|spending|expenses?|pricing|money so far|fees)\b/i],
  ["info", /\b(the product|product|about|overview|what it is|summary|background|context)\b/i],
]

export function roleOfHeading(heading: string): SectionRole {
  for (const [role, re] of ROLE_RULES) if (re.test(heading)) return role
  return "note"
}

export function costKindOf(heading: string): CostKind {
  if (/\b(spent|so far|paid|charged)\b/i.test(heading)) return "spent"
  if (/\b(monthly|fixed|recurring|going forward|per month|subscriptions?)\b/i.test(heading)) return "monthly"
  if (/\bper (customer|order|unit|sale|preview|card)\b|\bestimates?\b/i.test(heading)) return "per use"
  return "other"
}

const BULLET = /^(?:[-•*·]|\d{1,2}[.)])\s+/
const CHATTER = /^(?:yes|yeah|sure|ok(?:ay)?|got it|i'?ll|i will|i've|here'?s|here is|also (?:include|add|make|show)|can you|could you|please|thanks)\b/i

function clean(line: string): string {
  return line.replace(/`/g, "").replace(/\*\*/g, "").replace(/^#+\s*/, "").trim()
}

/** A short line with no end stop that is followed by more: a heading. */
function isHeading(raw: string, next: string | undefined): boolean {
  const line = raw.trim()
  if (!line || BULLET.test(line) || line.includes("\t")) return false
  if (/^#{1,6}\s+\S/.test(line) || /^\*\*[^*]+\*\*:?$/.test(line)) return true
  const text = clean(line)
  if (text.length > 64 || /[.!?;,]$/.test(text)) return false
  if (/:\s+\S/.test(text) && !/^next\s*:/i.test(text)) return false
  if (next == null) return false
  return text.split(/\s+/).length <= 10
}

function splitLabel(text: string): { label?: string; body: string } {
  const m = /^([^:]{2,48}?):\s+(\S[\s\S]*)$/.exec(text)
  if (!m) return { body: text }
  const label = m[1]!.trim()
  // "Free preview: …" is a label; "There's a risk with the move: …" is a sentence.
  if (label.split(/\s+/).length > 6 || /\b(is|are|was|were|has|have|it's|there's|that)\b/i.test(label)) return { body: text }
  return { label, body: m[2]!.trim() }
}

export function readStatusUpdate(text: string, now = new Date()): StatusUpdate {
  const rows = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim())
  const update: StatusUpdate = { date: dateKey(now), dateSaid: false, sections: [], costs: [], costNotes: [], chatter: [] }
  let current: UpdateSection = { heading: "", role: "note", lines: [] }
  const push = () => {
    if (current.lines.length || current.heading) update.sections.push(current)
  }
  rows.forEach((raw, index) => {
    const next = rows[index + 1]
    const line = clean(raw)
    if (index === 0 && TITLE_WORDS.test(line) && !BULLET.test(raw.trim()) && line.length <= 90) {
      const title = readTitle(line, now)
      if (title.name) update.name = title.name
      if (title.date) {
        update.date = title.date
        update.dateSaid = true
      }
      update.sections.push({ heading: line, role: "title", lines: [] })
      return
    }
    if (isHeading(raw, next)) {
      push()
      const role = roleOfHeading(line)
      current = { heading: line.replace(/:$/, ""), role, lines: [], ...(role === "cost" ? { costKind: costKindOf(line) } : {}) }
      return
    }
    const body = line.replace(BULLET, "").trim()
    if (!body) return
    if (CHATTER.test(body) || (/^[a-z]/.test(body) && /\b(include|add|show|make)\b/.test(body) && body.length < 140 && !/[.]$/.test(body))) {
      update.chatter.push(body)
      return
    }
    if (raw.includes("\t")) {
      const cells = raw.split("\t").map((c) => clean(c)).filter(Boolean)
      if (cells.length >= 2) {
        current.lines.push({ text: cells.join(" · "), body: cells.slice(1).join(" · "), label: cells[0], role: current.role, section: current.heading, cells })
        return
      }
    }
    const { label, body: rest } = splitLabel(body)
    // A labelled cost line under another heading ("Monthly cost so far: …") is cost talk.
    const role = current.role !== "cost" && label && /\b(cost|costs|spent|spend|budget)\b/i.test(label) ? "cost" : current.role
    current.lines.push({ text: body, ...(label ? { label } : {}), body: rest, role, section: current.heading })
  })
  push()
  readCosts(update)
  return update
}

// ---------------------------------------------------------------- costs

const MONEY = /(?:about\s+|around\s+|roughly\s+|~)?\$\d[\d,]*(?:\.\d+)?(?:\s*[–—-]\s*\$?\d[\d,]*(?:\.\d+)?)?(?:\s*(?:a|per|\/)\s*(?:month|mo|year|yr|day|charge|order|preview|card|second|s)\b)?/i
const PERCENT_FEE = /\d+(?:\.\d+)?%\s*\+\s*\$\d+(?:\.\d+)?(?:\s*per\s+\w+)?/i

function moneyRange(text: string): { low?: number; high?: number } {
  const nums = [...text.matchAll(/\$?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1]!.replace(/,/g, ""))).filter((n) => Number.isFinite(n))
  if (!nums.length) return {}
  return { low: nums[0], high: nums[1] && nums[1] > nums[0]! ? nums[1] : nums[0] }
}

function cadenceOf(text: string, name = ""): CostLine["cadence"] {
  if (/\bpreview\b/i.test(name)) return "per preview"
  if (/\b(order|sale|card)\b/i.test(name)) return "per order"
  if (/\bfee\b/i.test(name) && /\bper (charge|sale)\b/i.test(text)) return "per charge"
  if (/\b(a|per|\/)\s*(month|mo)\b|\bmonthly\b/i.test(text)) return "month"
  if (/\b(a|per|\/)\s*(year|yr)\b|\byearly\b|\bannual/i.test(text)) return "year"
  if (/\bper (charge|sale)\b/i.test(text)) return "per charge"
  if (/\bper preview\b|\bfree preview\b/i.test(text)) return "per preview"
  if (/\bper (order|card)\b|\bpaid order\b/i.test(text)) return "per order"
  if (/\bwhatever\b|\bbudget you set\b|\bvariable\b/i.test(text)) return "variable"
  return ""
}

function readCosts(update: StatusUpdate): void {
  const seen = new Set<string>()
  for (const section of update.sections) {
    for (const line of section.lines) {
      if (line.role !== "cost") continue
      const kind: CostKind = section.role === "cost" ? (section.costKind ?? "other") : "other"
      const name = (line.label ?? "").trim()
      // Totals, margins, a cost line outside a cost section, and a sentence with no item name are cost talk.
      if (section.role !== "cost" || !name || /^(item|total)\b/i.test(name) || /\b(margin|total|so far)\b/i.test(name) || (line.cells && /^item$/i.test(line.cells[0] ?? ""))) {
        if (!(line.cells && /^item$/i.test(line.cells[0] ?? ""))) update.costNotes.push(line.text)
        continue
      }
      const said = line.cells ? line.cells[1] ?? "" : line.body
      const fee = PERCENT_FEE.exec(said)?.[0]
      const money = fee ?? MONEY.exec(said)?.[0] ?? ""
      const check = /\bcheck\b/i.test(said) && kind === "spent"
      const free = /^\$0\b|\bfree\b|\$0 so far/i.test(said) && !/\bnow,/i.test(said) && kind === "spent"
      const status: CostLine["status"] = free ? "free" : check ? "check" : kind === "spent" ? "paid" : kind === "monthly" ? "expected" : "estimate"
      // A table cell is the amount as said ("$0 now, $25 a month on Pro").
      const cell = line.cells ? said.trim() : ""
      const amount = free ? "$0" : check ? (money ? `check (${money.trim()})` : "check") : cell || money.trim() || (cadenceOf(said) === "variable" ? "variable" : "")
      const range = fee ? {} : free ? { low: 0, high: 0 } : moneyRange(cell || money)
      const note = line.cells ? line.cells.slice(2).join(" ") : line.body
      const key = `${kind}|${name.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      update.costs.push({ name, amount, ...range, cadence: cadenceOf(`${money} ${said}`, name), kind, status, note: line.cells ? [said, note].filter(Boolean).join(" · ") : note })
    }
  }
}

// ---------------------------------------------------------------- words

const STOP = new Set(
  "the and for with from that this into your you our all any its has have are was were not but can one new get set add make run use check need needs still now then also just only more each every before after until about them their there here what when where which while will would should could real full first last pick they it's it is be been being of to in on at by an a or as so if do does did done own than too very may might must want get got via per out up down off over again once do including because cant can't yet already both other another isn't aren't doesn't don't won't these those such".split(" "),
)

export function stem(word: string): string {
  let w = word.toLowerCase()
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1)
  for (const end of ["ing", "ers", "er", "ed"]) {
    if (w.length > end.length + 2 && w.endsWith(end)) {
      w = w.slice(0, -end.length)
      break
    }
  }
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1)
  return w
}

export function words(text: string): string[] {
  const out: string[] = []
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 && !/^\d+$/.test(raw)) continue
    if (STOP.has(raw)) continue
    out.push(stem(raw))
  }
  return out
}

function wordSet(text: string): Set<string> {
  return new Set(words(text))
}

/** Share of `of`'s words found in `inside`. */
export function coverage(of: string, inside: string): number {
  const a = wordSet(of)
  if (!a.size) return 0
  const b = wordSet(inside)
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / a.size
}

// ---------------------------------------------------------------- the plan

export interface PlanTodo {
  id: string
  title: string
  done: boolean
}

export interface PlannedTodo {
  title: string
  note: string
  /** Section it came from: next, needed, later, issues, or a gap in a done line. */
  from: "next" | "needed" | "later" | "issues" | "gap"
  /** The phase to file it under (the section's heading, tidied), or "". */
  phase: string
  /** An open to-do already there that this line is: it gets the note instead. */
  sameAs?: string
  /** True when the line says the person does it ("You:", "(you)"). */
  yours: boolean
  /** Notes from state and issue lines that are about this step. */
  extra: string[]
}

export interface StatusPlan {
  update: StatusUpdate
  /** Open to-dos a done line ticks, with that line. */
  ticks: { id: string; title: string; line: string }[]
  /** Open to-dos a done line names in part: a note, not a tick. */
  partial: { id: string; title: string; line: string }[]
  /** Done lines that matched no to-do: they go on the activity log. */
  doneLoose: string[]
  /** Done lines whose to-do was already checked off (a second paste). */
  already: { id: string; title: string; line: string }[]
  /** Every done line, in the order said. */
  doneLines: string[]
  decisions: string[]
  /** Done-section lines that say it did not finish ("never deployed"). */
  blocked: { line: string; id?: string; title?: string }[]
  todos: PlannedTodo[]
  /** State lines; each is on the info, and on the step it is about when one fits. */
  state: string[]
  info: string[]
  notes: string[]
}

const NOT_FINISHED = /\b(never (?:deployed|worked|ran|finished|shipped|went live|launched)|hasn'?t (?:started|deployed|shipped)|not (?:yet|done|deployed|working|live)|stopped at|failed|is blocked|was blocked)\b/i
const DECISION = /\b(decision|decided|chose|picked|went with|going with|settled on)\b/i
const GAP = /\s(?=(?:one gap|caveat|but note|however|one catch)\s*:)/i
const ACTION = /^(?:either|confirm|decide|turn|check|fix|pick|set|add|replace|move|switch|remove|update|test|verify|ask|buy|create|deploy|run|fill|write)\b/i

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z"“(\[])/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function clipTitle(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1).replace(/[\s,;:]+\S*$/, "")}…`
}

function tidyPhase(heading: string): string {
  const h = heading
    .replace(/^next\s*:\s*/i, "")
    .replace(/^(?:still needed|still need|needed)\s*/i, "")
    .trim()
  if (!h) return heading.trim()
  return h.charAt(0).toUpperCase() + h.slice(1)
}

/** Title in the person's words: label plus the first clause, or the first sentence. */
function todoTitle(line: UpdateLine, from: PlannedTodo["from"]): { title: string; note: string; yours: boolean } {
  let label = line.label
  let body = line.body
  let yours = false
  if (label && /^you$/i.test(label)) {
    yours = true
    label = undefined
  }
  if (label && /\(\s*you\s*\)/i.test(label)) {
    yours = true
    label = label.replace(/\s*\(\s*you\s*\)/i, "").trim()
  }
  const parts = sentences(body)
  let lead = parts[0] ?? body
  if (from === "issues") lead = parts.find((s) => ACTION.test(s)) ?? lead
  const said = label ? `${label}: ${lead}` : lead
  const title = clipTitle(said.charAt(0).toUpperCase() + said.slice(1))
  const note = [line.text, yours ? "Yours to do." : ""].filter(Boolean).join("\n")
  return { title, note, yours }
}

/** Ids of open to-dos a done line ticks: it names them, and covers at least half their words. */
function pickTicks(line: UpdateLine, open: PlanTodo[]): { ticks: PlanTodo[]; partial: PlanTodo[] } {
  const labelWords = line.label ? [...wordSet(line.label.replace(/[()]/g, " "))] : []
  const scored = open.map((todo) => {
    const own = wordSet(todo.title)
    const named = labelWords.some((w) => own.has(w))
    const cover = coverage(todo.title, line.text)
    return { todo, named, cover, size: own.size }
  })
  const ticks = scored.filter((s) => s.size > 0 && (s.cover === 1 || (s.named && s.cover >= 0.5))).map((s) => s.todo)
  // A note goes on a to-do that names this line's label by a word few others share ("Open Stripe, …, Resend").
  const rare = labelWords.filter((w) => w.length >= 4 && !GENERIC.has(w) && open.filter((t) => wordSet(t.title).has(w)).length <= 2)
  const partial = scored.filter((s) => !ticks.includes(s.todo) && rare.some((w) => wordSet(s.todo.title).has(w))).map((s) => s.todo)
  return { ticks, partial }
}

/** An open to-do that already is this line: its words are in the line, or the line's are in it. */
function sameTodo(title: string, line: string, open: PlanTodo[], label?: string): PlanTodo | undefined {
  let best: { todo: PlanTodo; score: number } | undefined
  const labelKey = label ? [...wordSet(label.replace(/\(.*?\)/g, " "))].sort().join(" ") : ""
  for (const todo of open) {
    const size = wordSet(todo.title).size
    if (labelKey && [...wordSet(todo.title)].sort().join(" ") === labelKey) return todo
    if (size < 2) continue
    const a = coverage(todo.title, line)
    const b = coverage(title, todo.title)
    const score = Math.max(a, b)
    if (score >= 0.75 && (!best || score > best.score)) best = { todo, score }
  }
  return best?.todo
}

const GENERIC = new Set(["code", "app", "site", "card", "money", "real", "step", "thing", "move", "folder", "value", "copy", "test", "live", "key", "work", "need", "regular", "fix", "mode", "email", "check", "build", "plan", "page", "data"].map(stem))

/** The step a state or issue line is about: the one sharing its rarest words. */
function aboutStep(line: string, steps: { title: string; text: string }[]): number {
  const mine = [...wordSet(line)].filter((w) => w.length >= 4 && !GENERIC.has(w))
  if (!mine.length) return -1
  const freq = new Map<string, number>()
  const sets = steps.map((s) => wordSet(s.text))
  for (const set of sets) for (const w of set) freq.set(w, (freq.get(w) ?? 0) + 1)
  let best = -1
  let bestScore = 0
  sets.forEach((set, i) => {
    let score = 0
    for (const w of mine) if (set.has(w)) score += 1 / (freq.get(w) ?? 1)
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  })
  return bestScore >= 0.5 ? best : -1
}

export function planStatusUpdate(update: StatusUpdate, todos: PlanTodo[]): StatusPlan {
  const open = todos.filter((t) => !t.done)
  const closed = todos.filter((t) => t.done)
  const plan: StatusPlan = { update, ticks: [], partial: [], doneLoose: [], already: [], doneLines: [], decisions: [], blocked: [], todos: [], state: [], info: [], notes: [] }
  const ticked = new Set<string>()
  const lines = update.sections.flatMap((s) => s.lines)

  for (const line of lines) {
    if (line.role === "done") {
      const cut = GAP.exec(line.text)
      const main = cut ? line.text.slice(0, cut.index) : line.text
      const gap = cut ? line.text.slice(cut.index + 1) : ""
      const mainLine: UpdateLine = { ...line, text: main.trim(), body: line.label ? main.replace(/^[^:]+:\s*/, "").trim() : main.trim() }
      if (DECISION.test(line.label ?? "") || /^(?:you|we|i)\s+(?:picked|chose|decided|went with|settled on)\b/i.test(line.body)) {
        plan.decisions.push(line.text)
        continue
      }
      if (NOT_FINISHED.test(mainLine.text)) {
        const { ticks } = pickTicks(mainLine, open.filter((t) => !ticked.has(t.id)))
        const hit = ticks[0]
        plan.blocked.push({ line: line.text, ...(hit ? { id: hit.id, title: hit.title } : {}) })
        continue
      }
      const { ticks, partial } = pickTicks(mainLine, open.filter((t) => !ticked.has(t.id)))
      for (const t of ticks) {
        ticked.add(t.id)
        plan.ticks.push({ id: t.id, title: t.title, line: line.text })
      }
      for (const t of partial) plan.partial.push({ id: t.id, title: t.title, line: line.text })
      plan.doneLines.push(line.text)
      const before = ticks.length ? [] : pickTicks(mainLine, closed).ticks
      for (const t of before) plan.already.push({ id: t.id, title: t.title, line: line.text })
      if (!ticks.length && !before.length) plan.doneLoose.push(line.text)
      if (gap) {
        const gapText = gap.replace(/^[^:]+:\s*/, "").trim()
        const lead = sentences(gapText)[0] ?? gapText
        plan.todos.push({ title: clipTitle(`${line.label ? `${line.label} gap` : "Gap"}: ${lead}`), note: line.text, from: "gap", phase: "", yours: false, extra: [] })
      }
      continue
    }
    if (line.role === "next" || line.role === "needed" || line.role === "later" || line.role === "issues") {
      const from = line.role
      const { title, note, yours } = todoTitle(line, from)
      const same = sameTodo(title, line.text, open, line.label)
      const phase = from === "issues" ? "" : tidyPhase(line.section)
      plan.todos.push({ title, note, from, phase, ...(same ? { sameAs: same.id } : {}), yours, extra: [] })
      continue
    }
    if (line.role === "state") {
      plan.state.push(line.text)
      continue
    }
    if (line.role === "info") {
      plan.info.push(line.text)
      continue
    }
    if (line.role === "note") plan.notes.push(line.text)
  }

  // A risk or a "check this first" is a note on the step it is about.
  const steps = [
    ...plan.todos.map((t) => ({ title: t.title, text: `${t.title} ${t.note}` })),
    ...open.filter((t) => !plan.todos.some((p) => p.sameAs === t.id)).map((t) => ({ title: t.title, text: t.title })),
  ]
  for (const line of plan.state) {
    const i = aboutStep(line, steps)
    if (i >= 0 && i < plan.todos.length) plan.todos[i]!.extra.push(line)
  }
  // An issue that is about an open to-do also lands there.
  plan.todos.forEach((todo) => {
    if (todo.from !== "issues" || todo.sameAs) return
    const hit = open.find((t) => coverage(t.title, todo.note) >= 0.75 && wordSet(t.title).size >= 2)
    if (hit) plan.partial.push({ id: hit.id, title: hit.title, line: todo.note })
  })
  return plan
}

/** A status update, not a plan: a title that says update, or done and next sections both there. */
export function looksLikeStatusUpdate(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean)
  if (lines.length < 5) return false
  const roles = new Set<SectionRole>()
  lines.forEach((line, i) => {
    if (isHeading(line, lines[i + 1])) roles.add(roleOfHeading(clean(line)))
  })
  const titled = /\b(status update|progress update|update|where things stand|recap)\b/i.test(clean(lines[0]!)) && clean(lines[0]!).length <= 90
  if (titled && (roles.has("done") || roles.has("next") || roles.has("state"))) return true
  return roles.has("done") && (roles.has("next") || roles.has("needed"))
}
