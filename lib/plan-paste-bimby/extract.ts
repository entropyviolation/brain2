/**
 * lib/plan-paste-bimby/extract.ts — Blocks to items: a plan's phases, to-dos, deadlines, parts, rules, notes
 *
 * Pure. Each item keeps the words it came from (`source`) and its section, so
 * the card can show why it is there. Nothing here is specific to one plan: it
 * reads shapes (a dated table, a numbered list of labelled steps, a sentence
 * that starts with a verb, a day after "by"), not words from one document.
 */

import { clean, readBlocks, type Block, type PlanDoc, type PlanTable } from "./blocks"
import type { PolishState } from "./polish"
import { clockWords, datesIn, isoOf, planDay, weekdayDate, type SaidDate } from "./dates"

export type PlanItemKind = "brief" | "phase" | "step" | "todo" | "check" | "deadline" | "part" | "rule" | "note"

export interface PlanItem {
  id: string
  kind: PlanItemKind
  title: string
  /** Longer words: the whole sentence when the title was cut, a note's body, a part's spec. */
  detail?: string
  /** `YYYY-MM-DD`: a to-do's due day, a phase's last day, a deadline's day. */
  due?: string
  /** `YYYY-MM-DD`: a phase's first day when it spans several. */
  start?: string
  /** Clock words as said ("noon PT"). */
  time?: string
  /** How often a check repeats ("twice a day"). */
  every?: string
  /** A step's phase id; a part's kind. */
  parent?: string
  section: string
  source: string
  /** Set when the model pass (`polish.ts`) retitled or added it. */
  by?: "model"
  /** The model added it; it quotes the section. */
  added?: boolean
  /** The title the rules gave, before the model's. */
  codeTitle?: string
  /** Why the model unticked it. */
  why?: string
}

export interface PlanBreakdown {
  title: string
  author: string
  /** The plan's own day, `YYYY-MM-DD`. Days with no year are read against it. */
  day: string
  items: PlanItem[]
  /** The model pass, while it runs and after. */
  polish?: PolishState
}

const VERBS = new Set(
  (
    "add anchor ask audit book build buy call cancel check choose collect confirm create cut decide deliver describe design dm draft " +
    "email export file finish fix generate get give go hand hire hold keep kill launch lock make move offer open optimize order pause " +
    "pay pick plan post prepare print put raise read record register remove replace request require research retarget review run schedule " +
    "sell send set ship show sign start stop submit swap switch test treat turn update upload use watch write " +
    "hang film shoot edit mail invite rent pack draw sketch publish price photograph interview contact negotiate"
  ).split(" "),
)

const RULE_SECTION = /\b(?:guardrails?|rules?|decisions?|polic(?:y|ies)|principles?|constraints?|don['’]?ts?|never)\b/i
const RULE_START = /^(?:if|never|always|only|no|don['’]t|do not|avoid|under|over)\b/i
const REPEAT =
  /\b(twice a day|three times a day|every day|daily|each day|every morning|every evening|nightly|weekly|every week|every \d+ hours|(?:a|per) day)(?=\s*(?:[.,;:)]|$))/i
const DEADLINE_CUE = /\b(?:by|before|until|through|thru|no later than|due)\s+$/i
const LABEL = /^([^:]{2,70}?):\s+(\S.*)$/

function cap(text: string): string {
  const t = clean(text).replace(/^[,;:\s-]+|[,;:\s]+$/g, "")
  return t ? t[0]!.toUpperCase() + t.slice(1) : t
}

/** Cut a long title at a clause break; the whole thing goes in `detail`. */
function shortTitle(text: string, max = 90): { title: string; cut: boolean } {
  const t = cap(text.replace(/\.$/, ""))
  if (t.length <= max) return { title: t, cut: false }
  const done = (title: string) => ({ title: title.replace(/[,;:\s]+$/, ""), cut: true })
  const breaks = [" so ", " because ", ", which ", " — ", " - ", "; ", ", then ", ", and "]
  for (const b of breaks) {
    const at = t.indexOf(b, 20)
    if (at > 0 && at <= max) return done(t.slice(0, at))
  }
  return done(`${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`)
}

/** Sentences, never split inside “quotes”. */
function sentences(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === "“") depth++
    else if (ch === "”") depth = Math.max(0, depth - 1)
    else if (depth === 0 && /[.!?]/.test(ch)) {
      const rest = text.slice(i + 1)
      const next = /^[”"]?\s+(?=[A-Z“"$0-9])/.exec(rest)
      if (next) {
        out.push(text.slice(from, i + 1 + next[0].length))
        from = i + 1 + next[0].length
      }
    }
  }
  out.push(text.slice(from))
  return out.map((s) => clean(s)).filter(Boolean)
}

/** Blank out “quoted” words (same length), so a day inside a quote is not a date. */
function maskQuotes(text: string): string {
  return text.replace(/“[^”]*”|"[^"]*"/g, (q) => " ".repeat(q.length))
}

function firstWord(text: string): string {
  return (/^([A-Za-z]+)\s/.exec(text)?.[1] ?? "").toLowerCase()
}

/** Starts with an order ("Send …", "Pick …"), not a quote, not "Run no …". */
function startsWithVerb(text: string): boolean {
  return VERBS.has(firstWord(text)) && !/^\S+\s+(?:no|never|not)\b/i.test(text)
}

/** "Build it on …" in section Tech pipeline → "Build tech pipeline on …". */
function namedIt(title: string, section: string): string {
  const m = /^(\w+) it\b(.*)$/i.exec(title)
  if (!m || !section || section.length > 40 || /[,:]/.test(section)) return title
  return `${m[1]} ${section.toLowerCase()}${m[2]}`
}

/** "Things to A/B test, one at a time, from Dec 19: …" → "A/B test: …". "Hooks to test (…): …" → "Test hooks: …". */
function labelTodo(label: string, body: string): string | null {
  const m = /^(.{2,40}?)\s+to\s+((?:a\/b\s+)?test|try|explore|research|check|build|review|decide)\b/i.exec(label)
  if (!m) return null
  const noun = m[1]!.replace(/\([^)]*\)/g, "").trim()
  const verb = /^a\/b/i.test(m[2]!) ? "A/B test" : cap(m[2]!)
  const what = /^(?:things|items|ideas|questions|stuff)$/i.test(noun) ? verb : `${verb} ${noun.toLowerCase()}`
  return shortTitle(`${what}: ${body}`, 110).title
}

function key(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”"'‘’]/g, "")
    .replace(/[^a-z0-9$%]+/g, " ")
    .trim()
}

/** Render a table as one line a row: "Header: cell · Header: cell". */
export function tableLines(table: PlanTable): string[] {
  return table.rows.map((row) =>
    row
      .map((cell, c) => (c === 0 ? cell : `${table.headers[c]}: ${cell}`))
      .filter((cell) => !/:\s*[—–-]$/.test(cell))
      .join(" · "),
  )
}

function blockText(block: Block): string {
  if (block.kind === "table") return [`${block.table.title}`, ...tableLines(block.table).map((l) => `- ${l}`)].join("\n")
  if (block.kind === "item") return `- ${block.text}`
  if (block.kind === "sub") return `${block.text}:`
  return block.text
}

/** The day a deadline cue points at in this sentence ("by Dec 19", "before Dec 26", "by Thursday night"). */
function deadlinesIn(sentence: string, ref: Date): (SaidDate & { lead: string })[] {
  const out: (SaidDate & { lead: string })[] = []
  const plain = maskQuotes(sentence)
  let from = 0
  for (const date of datesIn(plain, ref)) {
    const before = sentence.slice(from, date.index)
    if (DEADLINE_CUE.test(before)) out.push({ ...date, lead: before.replace(DEADLINE_CUE, "") })
    else if (/\b(?:stop|end|close|cut off)\b[^.]*\bat\b[^.]*$/i.test(before)) out.push({ ...date, lead: before.replace(/\s+at\s+.*$/i, "") })
    from = date.index + date.raw.length
  }
  if (out.length) return out
  const cue = /\b(?:by|before|until)\s+((?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)(?:\s+(?:night|morning|evening|eod))?\b/i.exec(plain)
  if (cue) {
    const day = weekdayDate(cue[1]!, ref)
    if (day) out.push({ ...day, raw: cue[0], index: cue.index, lead: sentence.slice(0, cue.index) })
  }
  return out
}

function deadlineTitle(lead: string, sentence: string): string {
  let t = lead.replace(/\(\s*$/, "").replace(/^[\s,;]*(?:and|then|to)?\s*/i, "")
  t = t.split(/[,;]\s+(?:then\s+|and\s+)?|\s+and\s+(?=[a-z]+\s)/i).filter((x) => x.trim()).at(-1) ?? t
  t = t.replace(/^(?:then|and)\s+/i, "").replace(/^[^:]{2,40}:\s+/, "")
  if (t.split(" ").length < 3 || /^(?:after|when|once)\b/i.test(t)) t = `Checkpoint: ${sentence.replace(/\s*\(by[^)]*\)/i, "")}`
  return shortTitle(t, 80).title
}

/** "Prompt library (build it Dec 16-17, test it …)" → "Build prompt library", Dec 17. */
function labelledVerb(text: string, ref: Date): { title: string; date: SaidDate | null } | null {
  const m = /^([A-Z][^()]{2,40}?)\s*\(([a-z]+)\s+it\b([^),;]*)/.exec(text)
  if (!m || !VERBS.has(m[2]!.toLowerCase())) return null
  return { title: `${cap(m[2]!)} ${m[1]!.trim().toLowerCase()}`, date: datesIn(m[3]!, ref)[0] ?? null }
}

/** A check that repeats: "Scaling rules (check twice a day)", "Dashboard to check twice a day: …", "Make 5 new creatives a day." */
function readCheck(text: string): { title: string; every: string; detail?: string } | null {
  const every = REPEAT.exec(text)?.[1]
  if (!every) return null
  const paren = /^(.{3,60}?)\s*\((check|review|run|update)\s+([^)]+)\)\s*:?$/i.exec(text)
  if (paren) return { title: `${cap(paren[2]!)} ${paren[1]!.toLowerCase()}`, every: paren[3]!.trim() }
  const to = /^(.{3,60}?)\s+to\s+(check|review|update)\s+([^:]+):\s*(.+)$/i.exec(text)
  if (to) return { title: `${cap(to[2]!)} ${to[1]!.toLowerCase()}`, every: to[3]!.trim(), detail: to[4]!.trim() }
  if (startsWithVerb(text)) return { title: shortTitle(text.replace(/[.]$/, "")).title, every }
  return null
}

function kindName(sub: string): string {
  let t = sub.replace(/\([^)]*\)/g, "").split(",")[0]!.trim()
  t = t.replace(/^the\s+/i, "")
  const xbyx = /^(\w+) by \1$/i.exec(t)
  if (xbyx) t = xbyx[1]!
  return cap(t) || "Part"
}

function partTitle(text: string): { title: string; detail: string } {
  const label = LABEL.exec(text)
  const quoted = /^[“"]([^”"]{2,70})[”"]:?\s*(.*)$/.exec(text)
  if (quoted) return { title: cap(quoted[1]!), detail: quoted[2]! }
  if (label && label[1]!.length <= 60) return { title: cap(label[1]!.replace(/\s*\([^)]*\)/g, "").split(/,\s/)[0]!), detail: label[2]! }
  const first = sentences(text)[0] ?? text
  return { title: shortTitle(first, 70).title, detail: text }
}

/** A run of 3+ list items under one lead that names deliverables of one kind. */
function partRuns(blocks: Block[]): { sub: string; from: number; to: number }[] {
  const out: { sub: string; from: number; to: number }[] = []
  for (let i = 0; i < blocks.length; i++) {
    const lead = blocks[i]!
    const leadText = lead.kind === "sub" ? lead.text : lead.kind === "para" && /:$/.test(lead.text) ? lead.text.split(":")[0]! : ""
    if (!leadText || RULE_SECTION.test(leadText) || REPEAT.test(leadText)) continue
    let j = i + 1
    while (j < blocks.length && blocks[j]!.kind === "item") j++
    const items = blocks.slice(i + 1, j) as { kind: "item"; text: string }[]
    if (items.length < 3) continue
    const labelled = items.filter((b) => LABEL.test(b.text) || /^[“"]/.test(b.text)).length
    const verbs = items.filter((b) => startsWithVerb(b.text) && !LABEL.test(b.text)).length
    if (verbs > items.length / 2) continue
    const ordered = /\b(?:step|screen|order|priority|stage)\b/i.test(leadText)
    if (labelled >= Math.ceil((items.length * 2) / 3) || ordered) out.push({ sub: leadText, from: i + 1, to: j })
  }
  return out
}

function isRuleSentence(text: string): boolean {
  return RULE_START.test(text) || (/\bmeans\b/i.test(text) && /\d/.test(text))
}

/** Read a pasted plan into proposed items. `now` is used only when the plan says no day of its own. */
export function readPlan(text: string, now = new Date()): PlanBreakdown {
  const doc: PlanDoc = readBlocks(text)
  const ref = planDay(doc.meta, now)
  const items: PlanItem[] = []
  const seen = new Set<string>()
  let n = 0
  const add = (item: Omit<PlanItem, "id">): PlanItem | null => {
    const k = `${item.kind}:${key(item.title)}${item.kind === "deadline" ? `:${item.due}` : ""}`
    if (!item.title || seen.has(k)) return null
    seen.add(k)
    const full = { id: `${item.kind[0]}${++n}`, ...item }
    items.push(full)
    return full
  }

  // Brief: the first paragraph of a summary section, else of the doc.
  const summary = doc.sections.find((s) => /^(?:summary|overview|tl;?dr|executive summary|in short)$/i.test(s.title)) ?? doc.sections[0]
  const briefPara = summary?.blocks.find((b) => b.kind === "para")
  if (briefPara?.kind === "para") add({ kind: "brief", title: briefPara.text, section: summary!.title, source: briefPara.text })

  for (const section of doc.sections) {
    const ruleSection = RULE_SECTION.test(section.title)
    const runs = partRuns(section.blocks)
    let sub = ""
    section.blocks.forEach((block, index) => {
      if (block.kind === "sub") sub = block.text
      else if (block.kind === "para") sub = ""
      if (block.kind === "heading") return
      const where = sub || section.title

      if (block.kind === "table") {
        phasesFromTable(block.table, section.title, ref, add)
        return
      }
      if (block.kind === "sub") {
        const check = readCheck(block.text)
        if (check) add({ kind: "check", ...check, section: section.title, source: block.text })
        const lv = labelledVerb(block.text, ref)
        if (lv) add({ kind: "todo", title: lv.title, due: lv.date?.end, section: section.title, source: block.text })
        return
      }

      const run = runs.find((r) => index >= r.from && index < r.to)
      if (run && block.kind === "item") {
        const p = partTitle(block.text)
        add({ kind: "part", title: p.title, detail: p.detail, parent: kindName(run.sub), section: section.title, source: block.text })
        return
      }
      const inRules = ruleSection || RULE_SECTION.test(sub)
      // In a rules list, an item that is an order ("Set a hard cap …") is still work; anything else is a rule.
      if (inRules && block.kind === "item" && (!startsWithVerb(block.text) || /\b(?:don['’]t|never|only|no)\b/i.test(block.text))) {
        add({ kind: "rule", title: block.text, section: where, source: block.text })
        // A day a rule turns on ("After $500 in ad spend (by Dec 19)", "refund before Dec 26") is still a date to see.
        for (const sentence of sentences(block.text)) {
          for (const due of deadlinesIn(sentence, ref)) {
            if (/\b(?:no|never|not)\s/i.test(due.lead)) continue
            add({ kind: "deadline", title: deadlineTitle(due.lead, sentence), due: due.end, detail: block.text, section: section.title, source: sentence })
          }
        }
        return
      }
      // The brief's first sentence is the whole aim: its days are deadlines, not a to-do.
      const isBrief = block === briefPara
      if (isBrief) {
        const lead = sentences(block.text)[0] ?? ""
        for (const due of deadlinesIn(lead, ref)) {
          add({ kind: "deadline", title: deadlineTitle(due.lead, lead), due: due.end, start: due.start !== due.end ? due.start : undefined, detail: lead, section: section.title, source: lead })
        }
      }

      const whole = readCheck(block.text)
      if (whole && !startsWithVerb(block.text)) {
        add({ kind: "check", ...whole, section: section.title, source: block.text })
        return
      }
      const lv = labelledVerb(block.text, ref)
      if (lv) add({ kind: "todo", title: lv.title, due: lv.date?.end, section: section.title, source: block.text })
      // A lead-in before a colon ("Free channels to run at the same time: post …") is context, not a sentence.
      const label = LABEL.exec(block.text)
      const body = label && !startsWithVerb(block.text) ? label[2]! : block.text
      const bodySentences = sentences(body).slice(isBrief ? 1 : 0)
      if (label && !lv && !bodySentences.some(startsWithVerb)) {
        const t = labelTodo(label[1]!, label[2]!)
        if (t) {
          const from = datesIn(maskQuotes(label[1]!), ref)[0]
          add({ kind: "todo", title: t, detail: block.text, start: from?.start, section: section.title, source: block.text })
        }
      }

      for (const sentence of bodySentences) {
        const check = readCheck(sentence)
        if (check) {
          add({ kind: "check", ...check, title: namedIt(check.title, section.title), section: section.title, source: sentence })
          continue
        }
        if (isRuleSentence(sentence)) {
          add({ kind: "rule", title: sentence, section: where, source: sentence })
          continue
        }
        const dues = deadlinesIn(sentence, ref)
        if (startsWithVerb(sentence)) {
          const t = shortTitle(sentence.replace(new RegExp(String.raw`\s+(?:by|before|until|through)\s+${dues[0]?.raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") ?? "$^"}`), ""))
          add({ kind: "todo", title: namedIt(t.title, section.title), detail: t.cut || dues.length ? sentence : undefined, due: dues[0]?.end, section: section.title, source: sentence })
          continue
        }
        for (const due of dues) {
          add({ kind: "deadline", title: deadlineTitle(due.lead, sentence), due: due.end, time: clockWords(sentence.slice(due.index)) || undefined, detail: sentence, section: section.title, source: sentence })
        }
      }
    })

    const body = section.blocks.map(blockText).join("\n")
    if (body.trim()) add({ kind: "note", title: section.title || doc.title || "Plan", detail: body, section: section.title, source: section.title })
  }

  return { title: doc.title, author: doc.author, day: isoOf(ref), items }
}

/** A table with a date column (or dates down the first column) is a schedule: a phase a row, its tasks as steps. */
function phasesFromTable(table: PlanTable, section: string, ref: Date, add: (item: Omit<PlanItem, "id">) => PlanItem | null): void {
  const dateCol = table.headers.findIndex((h) => /^(?:date|dates|day|days|when|week|deadline)$/i.test(h.trim()))
  const firstDated = table.rows.filter((row) => datesIn(row[0]!, ref).length > 0).length
  const col = dateCol >= 0 ? dateCol : firstDated >= Math.ceil(table.rows.length * 0.6) ? 0 : -1
  if (col < 0) return
  const goalCol = table.headers.findIndex((h, i) => i !== col && /\b(?:goal|phase|milestone|stage|focus|theme|name)\b/i.test(h))
  const taskCol = table.headers.findIndex((h, i) => i !== col && i !== goalCol && /\b(?:tasks?|to-?dos?|steps|actions|work|what)\b/i.test(h))
  for (const row of table.rows) {
    const date = datesIn(row[col]!, ref)[0]
    const when = clean(row[col]!.replace(/\([^)]*\)/g, ""))
    const goal = goalCol >= 0 ? row[goalCol]! : when
    const phase = add({
      kind: "phase",
      title: cap(goal),
      due: date?.end,
      start: date && date.start !== date.end ? date.start : undefined,
      detail: [row[col], ...row.filter((_, i) => i !== col && i !== goalCol && i !== taskCol)].join(" · "),
      section,
      source: row.join(" | "),
    })
    if (!phase || taskCol < 0) continue
    for (const raw of row[taskCol]!.split(/\s+[·•|]\s+|\s*;\s+/)) {
      const step = cap(raw.replace(/^[“"]|[”"]$/g, (q) => q))
      if (!step) continue
      const at = clockWords(step)
      const own = datesIn(maskQuotes(step), ref)[0]
      add({ kind: "step", title: step, due: own?.end ?? date?.end, time: at || undefined, parent: phase.id, section, source: raw })
      const cue = /^(.*?)\s+(?:by|at about|at)\s+(?:about\s+)?(?:noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm))/i.exec(step)
      if (cue && at) add({ kind: "deadline", title: cap(cue[1]!), due: own?.end ?? date?.end, time: at, detail: step, section, source: raw })
    }
  }
}

export { readBlocks }
