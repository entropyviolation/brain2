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

export type SectionRole = "title" | "info" | "done" | "state" | "next" | "needed" | "later" | "cost" | "issues" | "note" | "decisions" | "log" | "timeline"
/** A row's status, from words like done, in_progress, not_started, superseded, unknown. */
export type ItemStatus = "done" | "in_progress" | "blocked" | "open" | "dropped" | "unknown" | "other"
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
  /** The top section the line sits in ("Architecture & infrastructure" for a line under "4.1 Key files"). */
  group?: string
  /** A stable id the row carries ("TODO-06"). */
  id?: string
  status?: ItemStatus
  statusSaid?: string
  priority?: string
  owner?: string
  /** A date and clock the row gives (`end` for a range of days, as "Dec 18–24"). */
  when?: { date: string; min?: number; end?: string; said: string }
  /** The table's other columns, by name. */
  fields?: { name: string; value: string }[]
  /** Ids the row names ("TODO-01 now"). */
  refs?: string[]
  /** The row's own item cell (the task, the milestone), when the table has column names. */
  item?: string
}

export interface UpdateSection {
  heading: string
  role: SectionRole
  /** 1 for "9. Work remaining", 2 for "3.1 Funnel", 0 when not numbered. */
  depth: number
  /** The top section's heading. */
  group: string
  /** The day a heading names ("Dec 17, 2026"), for clock-only rows under it. */
  date?: string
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
  /** What each priority means ("P0" → "blocks taking real money"), when the update says. */
  legend: Record<string, string>
  /** Every link in the update, with the label it sat by. */
  links: { url: string; label: string }[]
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const TITLE_WORDS = /\b(status update|progress update|update|status|recap|report|where things stand)\b/i

/** "Lighthouse Reel status update (Dec 18)" → name and date. "Lighthouse Reel — Full Project Status Report" → "Lighthouse Reel". */
export function readTitle(line: string, now: Date): { name?: string; date?: string } {
  const out: { name?: string; date?: string } = {}
  const day = monthDay(line, now)
  if (day) out.date = day.date
  const t = TITLE_WORDS.exec(line)
  if (t && t.index > 0) {
    const name = line
      .slice(0, t.index)
      .split(/\s+[—–|·-]\s+|:\s/)[0]!
      .replace(/[–—:\-|·]+\s*$/, "")
      .replace(/(?:\s+(?:full|project|weekly|daily|final|overall|complete))+\s*$/i, "")
      .trim()
    if (name && name.length <= 60) out.name = name
  }
  return out
}

/** "Dec 18", "Dec 18 11:23–11:49", "Dec 18–24", "2026-12-18": the date, the last clock, and a range end. */
export function monthDay(text: string, now: Date): { date: string; min?: number; end?: string } | null {
  const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(text)
  let date: string | null = null
  let end: string | undefined
  if (iso) date = `${iso[1]}-${iso[2]}-${iso[3]}`
  else {
    const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:\s*[–—-]\s*(\d{1,2})\b(?!:))?/i.exec(text)
    if (!m) return null
    const month = MONTHS.indexOf(m[1]!.toLowerCase())
    const year = /\b(20\d\d)\b/.exec(text)?.[1]
    const at = (d: number) => {
      let v = new Date(year ? Number(year) : now.getFullYear(), month, d)
      if (!year && v.getTime() - now.getTime() > 45 * 86400000) v = new Date(now.getFullYear() - 1, month, d)
      return dateKey(v)
    }
    date = at(Number(m[2]))
    if (m[3]) end = at(Number(m[3]))
  }
  const clocks = [...text.matchAll(/\b(\d{1,2}):(\d{2})\b/g)]
  const last = clocks[clocks.length - 1]
  const min = last ? Number(last[1]) * 60 + Number(last[2]) : undefined
  return { date, ...(min != null && min < 24 * 60 ? { min } : {}), ...(end ? { end } : {}) }
}

// ---------------------------------------------------------------- sections

const ROLE_RULES: [SectionRole, RegExp][] = [
  ["info", /\b(executive summary|overview|at a glance|quick[- ]?reference)\b/i],
  ["decisions", /\bdecisions?\b/i],
  ["log", /\b(activity log|work log|changelog|history of work|what happened)\b/i],
  ["timeline", /\b(timeline|milestones?|key dates)\b/i],
  ["later", /\b(after launch|optional|later|nice to have|someday|backlog|eventually|ideas?|future)\b/i],
  ["needed", /\b(still needed|still need|needed|before (?:real money|launch|going live|we launch|taking orders)|blockers?|required|remaining|left to do|must do)\b/i],
  ["issues", /\b(noticed|issues?|concerns?|problems?|warnings?|gotchas?|bugs?)\b/i],
  ["done", /\b(done|finished|completed|shipped|accomplished|wins?|got done)\b/i],
  ["next", /^(?:next|up next|next steps?|to ?dos?|todo list|plan|changes?|tweaks?|fixes|improvements?|tasks?|action items?)\b|\bnext steps?\b/i],
  ["state", /\b(where things stand|stand(?:s)? right now|right now|current state|state of|status|risks?|caveats?|open questions?)\b/i],
  ["cost", /\b(costs?|budget|spent|spend|spending|expenses?|money so far|fees)\b/i],
  ["info", /\b(the product|product|about|overview|what it is|summary|background|context|identity|facts|quick[- ]?reference|at a glance|pricing|prices)\b/i],
]

export function roleOfHeading(heading: string): SectionRole {
  for (const [role, re] of ROLE_RULES) if (re.test(heading)) return role
  return "note"
}

export function costKindOf(heading: string): CostKind {
  if (/\b(spent|so far|paid|charged)\b/i.test(heading)) return "spent"
  if (/\b(monthly|fixed|recurring|going forward|per month|subscriptions?)\b/i.test(heading)) return "monthly"
  if (/\bper (customer|order|unit|sale|preview|card)\b|\bestimates?\b|\bunit economics\b/i.test(heading)) return "per use"
  return "other"
}

/** List marks, however they were pasted: `-`, `-word`, `*`, `•`, `⁃`, `◦`, `1.`, several in a row with tabs between. */
const BULLETS = /^(?:(?:[•*·⁃◦‣▪]+|[-–—]+(?=\s*[A-Za-z0-9"“'(\[])|\d{1,2}[.)](?=\s))\s*)+/
const BULLET = /^(?:[-•*·⁃◦‣▪–—]|\d{1,2}[.)])\s*/
const NUMBERED = /^(\d{1,2}(?:\.\d{1,2})*)\.?\s+(\S.*)$/
const CHATTER = /^(?:yes|yeah|sure|ok(?:ay)?|got it|i'?ll|i will|i've|here'?s|here is|also (?:include|add|make|show)|can you|could you|please|thanks)\b/i
const ID_RE = /^[A-Z][A-Z0-9]{0,9}-\d{1,4}$/
const ID_ANY = /\b[A-Z][A-Z0-9]{0,9}-\d{1,4}\b/g

function clean(line: string): string {
  return line.replace(/`/g, "").replace(/\*\*/g, "").replace(/^#+\s*/, "").trim()
}

/** Looks like a command or a path, not a heading. */
const CODEISH = /[#=$<>{}\\]|--|\/\S|^\S+\.\w{1,4}$|^(?:npm|npx|yarn|pnpm|git|cd|ls|brew|curl|node|python|launchctl|sudo)\s/

/** A short line with no end stop that is followed by more: a heading. Numbered ("9. Work remaining", "3.1 Funnel") too. */
function isHeading(raw: string, next: string | undefined, prev?: string): boolean {
  const line = raw.trim()
  if (!line || line.includes("\t")) return false
  if (/^#{1,6}\s+\S/.test(line) || /^\*\*[^*]+\*\*:?$/.test(line)) return true
  const num = NUMBERED.exec(line)
  if (num) {
    // "3.1 Funnel" is a heading. "9. Work remaining" is one unless it sits in a numbered run.
    const dotted = num[1]!.includes(".")
    const inRun = !dotted && [next, prev].some((l) => l != null && /^\d{1,2}[.)]\s/.test(l.trim()))
    if (inRun) return false
    return headingText(clean(num[2]!), next) && (dotted || /^\d{1,2}\.\s/.test(line))
  }
  if (BULLET.test(line) && !/^\d/.test(line)) return false
  return headingText(clean(line), next)
}

function headingText(text: string, next: string | undefined): boolean {
  if (!text || text.length > 64 || /[.!?;,]$/.test(text)) return false
  if (/:\s+\S/.test(text) && !/^next\s*:/i.test(text)) return false
  if (next == null) return false
  if (CODEISH.test(text) && !/:$/.test(text)) return false
  if (!/^[A-Z0-9"“(]/.test(text) && !/:$/.test(text)) return false
  return text.split(/\s+/).length <= 10
}

function splitLabel(text: string): { label?: string; body: string } {
  const m = /^([^:]{2,48}?):\s+(\S[\s\S]*)$/.exec(text)
  if (!m) return { body: text }
  const label = m[1]!.trim()
  // "Free preview: …" is a label; "There's a risk with the move: …" is a sentence.
  if (label.split(/\s+/).length > 6 || /\b(is|are|was|were|has|have|it's|there's|that)\b/i.test(label) || /^https?$/i.test(label)) return { body: text }
  return { label, body: m[2]!.trim() }
}

/** "done (uncommitted)", "in_progress", "not_started", "superseded", "built, media pending" → one word. */
export function statusOf(said: string): ItemStatus {
  const s = said.trim().toLowerCase()
  if (!s || s === "—" || s === "-") return "other"
  if (/^(?:done|complete|completed|finished|shipped|built|merged|fixed|resolved|installed)\b/.test(s)) return "done"
  if (/^(?:superseded|dropped|cancel+ed|abandoned|won'?t|obsolete|replaced|removed|rejected)\b/.test(s)) return "dropped"
  if (/^(?:blocked|stuck|waiting on)\b/.test(s)) return "blocked"
  if (/^(?:in[_ -]?progress|wip|started|ongoing|doing|active|partial|underway)\b/.test(s)) return "in_progress"
  if (/^(?:not[_ -]?started|to ?do|open|planned|pending|backlog|analy[sz]ed|proposed|queued|next|not yet)\b/.test(s)) return "open"
  if (/^(?:unknown|unclear|unsure|\?)/.test(s)) return "unknown"
  return "other"
}

/** Cells that read as column names: short, no money, no ids, a capital first. */
function headerCells(cells: string[]): boolean {
  return cells.length >= 2 && cells.every((c) => c.length <= 32 && c.split(/\s+/).length <= 5 && !/[$=]|^\d|https?:/.test(c) && !ID_RE.test(c) && /^[A-Z]/.test(c))
}

const COL = {
  status: /^(?:status|state)\b/,
  priority: /^(?:priority|prio|p|severity)$/,
  owner: /^(?:owner|who|assignee|owned by)\b/,
  when: /^(?:date|when|time|date\/time|day|due)\b/,
}

/** Where a row's own parts are: the id, the item, its status, priority, owner, when, and the rest as said. */
function rowParts(cells: string[], cols: string[]) {
  const named = cells.map((value, i) => ({ name: (cols[i] ?? "").trim(), value: value.trim() }))
  const id = ID_RE.test(cells[0] ?? "") ? cells[0]! : undefined
  const has = (c: { value: string }) => c.value && c.value !== "—" && c.value !== "-"
  const find = (re: RegExp) => named.find((c, i) => !(id && i === 0) && re.test(c.name.toLowerCase()) && has(c))
  const status = find(COL.status)
  const priority = named.find((c) => /^(?:priority|prio|p)$/i.test(c.name) && has(c))
  const severity = named.find((c) => /^severity$/i.test(c.name) && has(c))
  const owner = find(COL.owner)
  const when = find(COL.when)
  const special = new Set([status, priority, owner, when].filter(Boolean))
  const item = named.find((c, i) => !(id && i === 0) && !special.has(c) && has(c))
  const fields = named.filter((c, i) => !(id && i === 0) && c !== item && has(c)).map((c) => ({ name: c.name || "Note", value: c.value }))
  return { id, item: item?.value ?? "", status, priority: priority ?? severity, owner, when, fields }
}

const TASKISH: SectionRole[] = ["next", "needed", "later", "issues", "done"]

/** A row's role: its id says what it is (DONE-, TODO-, DEC-, RISK-, IDEA-, LOG-), then its status. */
function rowRole(section: SectionRole, id: string | undefined, status: ItemStatus | undefined): SectionRole {
  let role = section
  const prefix = id?.split("-")[0]
  if (prefix) {
    if (/^(?:DONE|DID|WIN|SHIP|COMPLETED?)$/.test(prefix)) role = "done"
    else if (/^(?:TODO|TASK|TSK|ACT|ACTION|NEXT|REQ|T)$/.test(prefix)) role = ["next", "needed", "later"].includes(section) ? section : "needed"
    else if (/^(?:DEC|DECISION|ADR)$/.test(prefix)) role = "decisions"
    else if (/^(?:RISK|RSK)$/.test(prefix)) role = "state"
    else if (/^(?:ISSUE|BUG|PROB)$/.test(prefix)) role = "issues"
    else if (/^(?:IDEA|OPT|FUT)$/.test(prefix)) role = "later"
    else if (/^(?:LOG|EVT|EV)$/.test(prefix)) role = "log"
  }
  if (status && TASKISH.includes(role)) {
    if (status === "dropped") return "note"
    if (status === "done") return role === "later" || role === "issues" ? "note" : "done"
    if (role === "done" && (status === "open" || status === "unknown" || status === "blocked" || status === "in_progress")) return "needed"
  }
  return role
}

export function readStatusUpdate(text: string, now = new Date()): StatusUpdate {
  const rows = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim())
  const update: StatusUpdate = { date: dateKey(now), dateSaid: false, sections: [], costs: [], costNotes: [], chatter: [], legend: {}, links: [] }
  let current: UpdateSection = { heading: "", role: "note", depth: 0, group: "", lines: [] }
  let top: UpdateSection | null = null
  let cols: string[] | null = null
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
      update.sections.push({ heading: line, role: "title", depth: 0, group: "", lines: [] })
      return
    }
    // "Report generated: 2026-12-18", "As of Dec 18": the date the update is about.
    if (!update.dateSaid && index <= 3 && /\b(generated|as of|date|updated|written)\b/i.test(line)) {
      const day = monthDay(line, now)
      if (day) {
        update.date = day.date
        update.dateSaid = true
      }
    }
    if (isHeading(raw, next, rows[index - 1])) {
      push()
      cols = null
      const num = NUMBERED.exec(line)
      const depth = num ? num[1]!.split(".").length : 0
      const heading = (num ? num[2]! : line).replace(/:$/, "").trim()
      let role = roleOfHeading(heading)
      if (depth === 1) top = null
      // A sub-heading under a numbered section takes the section's role when it has none of its own.
      // What sits under a heading inside "What it is" is reference, not the pinned Info.
      if (top && depth !== 1) {
        if (role === "note") role = top.role === "info" ? "note" : top.role
        else if (role === "info") role = "note"
      }
      const day = depth !== 1 && /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i.test(heading) ? monthDay(heading, now)?.date : undefined
      current = {
        heading,
        role,
        depth,
        group: top && depth !== 1 ? top.heading : heading,
        lines: [],
        ...(role === "cost" ? { costKind: costKindOf(heading) } : {}),
        ...(day ? { date: day } : {}),
      }
      if (depth === 1) top = current
      return
    }
    for (const m of line.matchAll(/https?:\/\/[^\s)\]>"']+/g)) {
      const url = m[0].replace(/[.,;:]+$/, "")
      if (!update.links.some((l) => l.url === url)) update.links.push({ url, label: (splitLabel(line.replace(BULLETS, "")).label ?? line.split("\t")[0] ?? "").replace(/https?:\/\/\S+/g, "").trim() })
    }
    for (const m of line.matchAll(/\b(P\d)\s*=\s*([^,;.]+)/g)) update.legend[m[1]!] = m[2]!.trim()
    const stripped = raw.trim().replace(BULLETS, "")
    const body = clean(stripped)
    if (!body) return
    if (!stripped.includes("\t")) cols = null
    if (CHATTER.test(body) || /^(?:also|now|and)\s+(?:include|add|show|make)\b/i.test(body)) {
      update.chatter.push(body)
      return
    }
    if (stripped.includes("\t")) {
      const cells = stripped.split("\t").map((c) => clean(c)).filter(Boolean)
      if (cells.length >= 2) {
        // A first row of column names, with rows after it: the table's header.
        if (!cols && headerCells(cells) && next?.includes("\t")) {
          cols = cells
          return
        }
        const parts = rowParts(cells, cols ?? [])
        const status = parts.status ? statusOf(parts.status.value) : undefined
        const role = rowRole(current.role, parts.id, status)
        const when = parts.when ? monthDay(parts.when.value, now) ?? (current.date ? { date: current.date, ...clockOnly(parts.when.value) } : null) : null
        const refs = [...new Set([...cells.slice(1).join(" ").matchAll(ID_ANY)].map((m) => m[0]))].filter((r) => r !== parts.id)
        const base: UpdateLine = parts.id
          ? { text: parts.item, body: parts.item, role, section: current.heading, cells, id: parts.id }
          : { text: cells.length === 2 && role !== "cost" ? `${cells[0]}: ${cells[1]}` : cells.join(" · "), body: cells.slice(1).join(" · "), label: cells[0], role, section: current.heading, cells }
        current.lines.push({
          ...base,
          group: current.group,
          ...(cols ? { fields: parts.fields } : {}),
          ...(parts.status ? { status, statusSaid: parts.status.value } : {}),
          ...(parts.priority ? { priority: parts.priority.value } : {}),
          ...(parts.owner ? { owner: parts.owner.value } : {}),
          ...(when ? { when: { date: when.date, ...(when.min != null ? { min: when.min } : {}), ...(when.end ? { end: when.end } : {}), said: parts.when!.value } } : {}),
          ...(refs.length ? { refs } : {}),
          ...(cols && parts.item ? { item: parts.item } : {}),
        })
        return
      }
    }
    const { label, body: rest } = splitLabel(body)
    // A labelled cost line under another heading ("Monthly cost so far: …") is cost talk.
    const role = current.role !== "cost" && label && /\b(cost|costs|spent|spend|budget)\b/i.test(label) ? "cost" : current.role
    const refs = [...new Set([...body.matchAll(ID_ANY)].map((m) => m[0]))]
    current.lines.push({ text: body, ...(label ? { label } : {}), body: rest, role, section: current.heading, group: current.group, ...(refs.length ? { refs } : {}) })
  })
  push()
  readCosts(update)
  return update
}

function clockOnly(text: string): { min?: number } {
  const clocks = [...text.matchAll(/\b(\d{1,2}):(\d{2})\b/g)]
  const last = clocks[clocks.length - 1]
  return last ? { min: Number(last[1]) * 60 + Number(last[2]) } : {}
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
      // "~$1.35 mockups + ~$1.60 … ≈ $6–10": the sum said after ≈ or = is the guess.
      const summed = /[≈=]\s*~?(\$\d[\d,]*(?:\.\d+)?(?:\s*[–—-]\s*\$?\d[\d,]*(?:\.\d+)?)?)/.exec(said)?.[1]
      const guess = summed ?? money.trim()
      const amount = free ? "$0" : check ? (guess ? `check (${guess})` : "check") : cell || money.trim() || (cadenceOf(said) === "variable" ? "variable" : "")
      const range = fee ? {} : free ? { low: 0, high: 0 } : moneyRange(check && summed ? summed : cell || money)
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
  /** The row's stable id ("TODO-06"), its status, and ids it names. */
  key?: string
  status?: ItemStatus
  refs?: string[]
}

export interface StatusPlan {
  update: StatusUpdate
  /** Open to-dos a done line ticks, with that line, and when, if the line says. */
  ticks: { id: string; title: string; line: string; at?: { date: string; min?: number } }[]
  /** Open to-dos a done line names in part: a note, not a tick. */
  partial: { id: string; title: string; line: string }[]
  /** Done lines that matched no to-do: they go on the activity log. */
  doneLoose: string[]
  /** Done lines whose to-do was already checked off (a second paste). */
  already: { id: string; title: string; line: string }[]
  /** Every done line, in the order said. */
  doneLines: string[]
  /** Done lines that say when ("Dec 18 11:23–11:49"). */
  doneDated: { line: string; date: string; min?: number }[]
  /** Activity rows with their day ("Dec 17, 2026" · "01:27 Session started"). */
  log: { date: string; min?: number; text: string }[]
  /** Dated milestones not done yet: deadlines. */
  milestones: { name: string; date: string; note: string }[]
  /** Reference sections (architecture, accounts, how to run): one note each, by top heading. */
  sectionNotes: { heading: string; lines: string[] }[]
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

function tidyPhase(heading: string, title?: string): string {
  let h = heading
    .replace(/^next\s*:\s*/i, "")
    .replace(/^(?:still needed|still need|needed)\s*/i, "")
    .replace(/:$/, "")
    .replace(/\s*\((?![^)]*\b(?:optional|later|maybe)\b)[^)]*\)\s*$/i, "")
    .trim()
  // "changes to Lighthouse Reel" in that operation's own tab: "Changes".
  if (title) {
    const esc = title.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    h = h.replace(new RegExp(`\\s+(?:to|for|on|in)\\s+(?:the\\s+)?${esc}$`, "i"), "").trim()
  }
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

const LATER_LEAD = /^(?:eventually|someday|some day|later on|later|maybe|at some point|down the road|one day|in the future)\b[,:]?\s*/i
const LEGEND = /\bP\d\s*=/

/** "P0" with the update's legend → "P0: Blocks taking real money"; "High" → "High priority". */
function priorityPhase(said: string, legend: Record<string, string>): string {
  const p = said.trim()
  if (/^P\d$/i.test(p)) {
    const means = legend[p.toUpperCase()]
    return means ? `${p.toUpperCase()}: ${means.charAt(0).toUpperCase()}${means.slice(1)}` : p.toUpperCase()
  }
  return `${p.charAt(0).toUpperCase()}${p.slice(1)} priority`
}

/** A row as one note: its id and item, then each other column by name. */
function rowNote(line: UpdateLine): string {
  if (!line.fields?.length) return line.id ? `${line.id}: ${line.text}` : line.text
  return [`${line.id ? `${line.id}: ` : ""}${line.item ?? line.text}`, ...line.fields.map((f) => `${f.name}: ${f.value}`)].join("\n")
}

const field = (line: UpdateLine, re: RegExp) => line.fields?.find((f) => re.test(f.name))?.value

export function planStatusUpdate(update: StatusUpdate, todos: PlanTodo[], opts: { title?: string } = {}): StatusPlan {
  const open = todos.filter((t) => !t.done)
  const closed = todos.filter((t) => t.done)
  const plan: StatusPlan = {
    update, ticks: [], partial: [], doneLoose: [], already: [], doneLines: [], doneDated: [], decisions: [], blocked: [], todos: [],
    state: [], info: [], notes: [], log: [], milestones: [], sectionNotes: [],
  }
  const ticked = new Set<string>()
  const stateRefs: (string[] | undefined)[] = []
  const stateIds = new Map<string, string>()
  const lines = update.sections.flatMap((s) => s.lines)
  const noteOn = (line: UpdateLine) => {
    const heading = line.group || line.section || ""
    let group = plan.sectionNotes.find((g) => g.heading === heading)
    if (!group) plan.sectionNotes.push((group = { heading, lines: [] }))
    group.lines.push(line.cells ? `${line.id ? `${line.id} · ` : ""}${line.cells.filter((c) => c !== line.id).join(" · ")}` : line.text)
  }

  for (const line of lines) {
    if (LEGEND.test(line.text) && !line.cells) {
      noteOn(line)
      continue
    }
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
      const at = line.when ? { date: line.when.date, ...(line.when.min != null ? { min: line.when.min } : {}) } : undefined
      const { ticks, partial } = pickTicks(mainLine, open.filter((t) => !ticked.has(t.id)))
      for (const t of ticks) {
        ticked.add(t.id)
        plan.ticks.push({ id: t.id, title: t.title, line: line.text, ...(at ? { at } : {}) })
      }
      for (const t of partial) plan.partial.push({ id: t.id, title: t.title, line: line.text })
      plan.doneLines.push(line.text)
      if (at) plan.doneDated.push({ line: line.text, ...at })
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
      // "eventually target …" in a list of changes: a later step, under its own phase.
      const laterLead = line.role !== "later" && line.role !== "issues" && LATER_LEAD.test(line.body)
      const from: PlannedTodo["from"] = laterLead ? "later" : line.role
      const own: UpdateLine = laterLead ? { ...line, body: line.body.replace(LATER_LEAD, ""), text: line.text.replace(LATER_LEAD, "") } : line
      const said = todoTitle(own, from)
      const title = line.id ? clipTitle(line.text.charAt(0).toUpperCase() + line.text.slice(1)) : said.title
      const note = line.id || line.fields?.length ? [rowNote(line), said.yours ? "Yours to do." : ""].filter(Boolean).join("\n") : said.note
      const same = sameTodo(title, line.text, open, line.label)
      let phase = from === "issues" ? "" : line.priority && line.role !== "later" ? priorityPhase(line.priority, update.legend) : tidyPhase(line.section, opts.title)
      if (laterLead) phase = phase ? `${phase} (later)` : "Later"
      const short = (a: string, b: string) => wordSet(a).size >= 2 && coverage(a, b) === 1
      const twin = plan.todos.find((t) => words(t.title).join(" ") === words(title).join(" ") || short(t.title, title) || short(title, t.title))
      if (twin) {
        twin.note = `${twin.note}\n${note}`
        continue
      }
      plan.todos.push({
        title, note, from, phase, ...(same ? { sameAs: same.id } : {}), yours: said.yours, extra: [],
        ...(line.id ? { key: line.id } : {}),
        ...(line.status ? { status: line.status } : {}),
        ...(line.refs?.length ? { refs: line.refs } : {}),
      })
      continue
    }
    if (line.role === "decisions") {
      if (!line.id && !line.fields?.length) {
        plan.decisions.push(line.text)
        continue
      }
      const why = field(line, /^(?:why|reason|because|rationale)/i)
      plan.decisions.push(`${line.item ?? line.text}${line.when ? ` (${line.when.said})` : ""}${why ? `. Why: ${why}` : ""}`)
      continue
    }
    if (line.role === "log") {
      if (!line.when) {
        noteOn(line)
        continue
      }
      plan.log.push({ date: line.when.date, ...(line.when.min != null ? { min: line.when.min } : {}), text: `${line.when.said && !/^\(?day\)?$/i.test(line.when.said) ? `${line.when.said} · ` : ""}${line.item ?? line.text}` })
      continue
    }
    if (line.role === "timeline") {
      const name = line.item ?? line.text
      const status = line.statusSaid ?? ""
      if (!line.when || /\bautomatic|auto\b/i.test(status)) {
        noteOn(line)
        continue
      }
      if (line.status === "done") plan.log.push({ date: line.when.end ?? line.when.date, text: `Milestone: ${name}` })
      else plan.milestones.push({ name: clipTitle(name, 90), date: line.when.end ?? line.when.date, note: [`${line.when.said}: ${name}`, status ? `Status: ${status}` : ""].filter(Boolean).join("\n") })
      if (/\brisk\b/i.test(status)) plan.state.push(`${name}: ${status}`)
      continue
    }
    if (line.role === "state") {
      if (line.id || line.fields?.length) {
        const mitigation = field(line, /^(?:mitigation|fix|plan|action|next)/i)
        const text = `${line.item ?? line.text}${line.priority ? ` (${line.priority})` : ""}${mitigation ? ` Mitigation: ${mitigation}` : ""}`
        if (line.id) stateIds.set(line.id, text)
        stateRefs[plan.state.length] = line.refs
        plan.state.push(text)
        continue
      }
      plan.state.push(line.text)
      continue
    }
    if (line.role === "info") {
      plan.info.push(line.text)
      continue
    }
    if (line.role === "note") {
      plan.notes.push(line.text)
      noteOn(line)
    }
  }

  // A risk names the step that answers it ("TODO-01 now"), or it is a note on the step sharing its rarest words.
  const byKey = new Map(plan.todos.filter((t) => t.key).map((t) => [t.key!, t]))
  const steps = [
    ...plan.todos.map((t) => ({ title: t.title, text: `${t.title} ${t.note}` })),
    ...open.filter((t) => !plan.todos.some((p) => p.sameAs === t.id)).map((t) => ({ title: t.title, text: t.title })),
  ]
  plan.state.forEach((line, n) => {
    const named = (stateRefs[n] ?? []).map((r) => byKey.get(r)).filter((t): t is PlannedTodo => !!t)
    if (named.length) {
      for (const t of named) if (!t.extra.includes(line)) t.extra.push(line)
      return
    }
    const i = aboutStep(line, steps)
    if (i >= 0 && i < plan.todos.length) plan.todos[i]!.extra.push(line)
  })
  // A step that names a risk by its id ("RISK-01. The live site …") carries that risk too.
  for (const t of plan.todos) for (const r of t.refs ?? []) {
    const risk = stateIds.get(r)
    if (risk && !t.extra.includes(risk)) t.extra.push(risk)
  }
  // An issue that is about an open to-do also lands there.
  plan.todos.forEach((todo) => {
    if (todo.from !== "issues" || todo.sameAs) return
    const hit = open.find((t) => coverage(t.title, todo.note) >= 0.75 && wordSet(t.title).size >= 2)
    if (hit) plan.partial.push({ id: hit.id, title: hit.title, line: todo.note })
  })
  return plan
}

/**
 * A status update, not a plan: a title that says update, done and next sections both there, rows with stable
 * ids (DONE-01, TODO-04), or a short list under one heading ("changes to the reel:", "next:", "ideas:").
 */
export function looksLikeStatusUpdate(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean)
  if (lines.length >= 3 && lines.length <= 16 && text.length < 1500 && isHeading(lines[0]!, lines[1]) && /:\s*$/.test(lines[0]!)) {
    const role = roleOfHeading(clean(lines[0]!))
    const rest = lines.slice(1)
    if (["next", "needed", "later", "issues"].includes(role) && !rest.some((l, i) => isHeading(l, rest[i + 1], rest[i - 1]))) return true
  }
  if (lines.length < 5) return false
  const roles = new Set<SectionRole>()
  lines.forEach((line, i) => {
    if (isHeading(line, lines[i + 1], lines[i - 1])) roles.add(roleOfHeading(clean(line).replace(NUMBERED, "$2")))
  })
  const titled = /\b(status update|progress update|update|where things stand|recap|status report)\b/i.test(clean(lines[0]!)) && clean(lines[0]!).length <= 90
  if (titled && (roles.has("done") || roles.has("next") || roles.has("state") || roles.has("needed"))) return true
  const ids = lines.filter((l) => /^[A-Z][A-Z0-9]{0,9}-\d{1,4}\t/.test(l)).length
  if (ids >= 3 && (roles.has("done") || roles.has("needed") || roles.has("next"))) return true
  return roles.has("done") && (roles.has("next") || roles.has("needed"))
}
