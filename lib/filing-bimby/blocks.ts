/**
 * lib/filing-bimby/blocks.ts — Who you were with, what you're on now, what's next, and where an operation stands (pure)
 *
 * One morning line usually says all four: "woke up at noon, X woke me with coffee, we chatted until 1:10, now
 * I'm working on <project>, and when X gets back I'll get <thing> from them and finish <to-do>".
 * - **Company.** A person named with a together verb ("X woke me", "with X", "we chatted") and an end clock
 *   ("until about 1:10") is a Company block from the wake to that clock. "When they get back" means they left:
 *   Alone from that clock to the line.
 * - **Working now.** "now I'm working on Y" starts Y at the last clock said before it, else at the line. Y is
 *   found as an operation, else an Activity pen, else an item. The card's `work` filing runs a live work
 *   session on the operation: it paints the Activity block and puts the time on the operation's log at stop.
 *   With no such operation, accept makes one on the pen of that name.
 * - **Next.** "when X gets back I'll A and finish B" is a planned block on the day, tied to the open to-do B
 *   names and to its operation's pen.
 * - **Status.** A step that waits on someone ("get <thing> from them") or closes a step ("finish submitting")
 *   about an operation is that operation's status, kept on its notes.
 *
 * Every name comes from the vault (`FilingContext.operations`, `todos`, `pens`), never from this file.
 */

import { file, nameAsKnown, namesUp, personMeant, type Scan } from "./scan"
import { capFirst, clockSaid, clockSay, dayKey, hhmm, quarterUp } from "./words"

const STOP = new Set(["the", "a", "an", "my", "his", "her", "their", "our", "your", "of", "to", "and", "on", "for", "with", "some", "more", "it", "its", "this", "that", "these", "those", "all", "up", "in", "at", "from"])

/** Content words, plural folded ("CDs" → "cd", "Brain 2" → "brain2"). */
export function wordsOf(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/\b([a-z]+)\s+(\d)\b/g, "$1$2")
    .replace(/[’']s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w.length === 3 && /^[a-z]{2}s$/.test(w) ? w.slice(0, 2) : w))
}

/** How much of a title the phrase says: shared words over the title's words. */
function cover(title: string, phrase: string): number {
  const t = [...new Set(wordsOf(title))]
  if (!t.length) return 0
  const p = new Set(wordsOf(phrase))
  return t.filter((w) => p.has(w)).length / t.length
}

/** The best title the phrase names, at least half its words, ties to the shorter then the newer. */
function bestTitle(titles: string[], phrase: string, floor = 0.5): string | null {
  let best: { t: string; s: number; i: number } | null = null
  titles.forEach((t, i) => {
    const s = cover(t, phrase)
    if (s < floor) return
    if (!best || s > best.s || (s === best.s && (t.length < best.t.length || (t.length === best.t.length && i > best.i)))) best = { t, s, i }
  })
  return (best as { t: string } | null)?.t ?? null
}

const CLOCK_WORDS = "(?:noon|midday|midnight|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?)"
const UNTIL = new RegExp(`\\b(?:until|till|til|'til)\\s+(?:about\\s+|around\\s+|like\\s+|~\\s*)?(${CLOCK_WORDS})`, "i")
const SINCE = new RegExp(`\\b(?:since|from)\\s+(?:about\\s+|around\\s+|like\\s+|~\\s*)?(${CLOCK_WORDS})`, "i")

const clockOf = (raw: string, now: Date, when: "past" | "ahead" = "past") => clockSaid(/^\d{1,2}$/.test(raw.trim()) ? `${raw.trim()}:00` : raw, now, when)

/** A Company pen for a person: the vault's pen whose first word is their first name, else the first name. */
function companyPen(scan: Scan, person: string): string {
  const first = person.split(/\s+/)[0]!.toLowerCase()
  return (scan.ctx.pens?.company ?? []).find((p) => p.split(/\s+/)[0]!.toLowerCase() === first) ?? nameAsKnown(scan, first)
}

const ALONE = /^(?:alone|solo|by\s+myself|no\s*one|nobody|just\s+me)$/i

function readCompanyBlock(scan: Scan): void {
  const t = scan.text
  const now = scan.ctx.now
  const until = UNTIL.exec(t)
  if (!until) return
  const end = clockOf(until[1]!, now)
  if (!end || end.getTime() > now.getTime()) return
  const before = t.slice(0, until.index)
  const with1 = scan.people.find((p) => {
    const first = p.split(/\s+/)[0]!
    return new RegExp(`\\b${first}\\s+(?:woke|gave|handed|brought|took|drove|came|made|cooked|was|stayed)\\b|\\bwith\\s+${first}\\b|\\bme\\s+and\\s+${first}\\b|\\b${first}\\s+and\\s+(?:i|me)\\b`, "i").test(before)
  })
  const together = /\bwe\s+(?:chatted|talked|hung\s+out|watched|ate|had|cuddled|walked|went|sat|played|cooked|stayed|were)\b/i.test(before) || !!with1
  const who = with1 ?? (scan.people.length === 1 ? scan.people[0]! : null)
  if (!who || !together) return
  const from = scan.facts.wake ? scan.facts.wake.to : (() => {
    const s = SINCE.exec(before)
    return s ? clockOf(s[1]!, now) : null
  })()
  if (!from || from.getTime() >= end.getTime()) return
  const pen = companyPen(scan, who)
  const day = dayKey(now)
  scan.facts.company = { who: pen, from, to: end }
  file(scan, { lane: "tracking", title: `Company: ${pen}, about ${clockSay(from)}–${clockSay(end)}`, file: { as: "block", view: "Company", title: pen, due: day, from: hhmm(from), to: hhmm(end) }, why: `${pen} was with you from ${scan.facts.wake ? "the wake" : clockSay(from)} until "${until[0]}".`, source: before.slice(-80).trim() || until[0] })
  // "when he gets back", "she left", "they're out": the person left at that clock.
  const first = who.split(/\s+/)[0]!
  const away = new RegExp(`\\b(?:when|once|till|until|after)\\s+(?:he|she|they|${first})\\s+(?:gets?|comes?|is|are)\\s+(?:back|home)\\b|\\b(?:he|she|they|${first})\\s+(?:left|went\\s+(?:out|for|on|to)|is\\s+(?:out|away)|'s\\s+(?:out|away))\\b`, "i").exec(t.slice(until.index))
  if (away && now.getTime() - end.getTime() >= 2 * 60_000) {
    const alone = (scan.ctx.pens?.company ?? []).find((p) => ALONE.test(p.trim())) ?? "Alone"
    scan.facts.away = { who: pen, since: end }
    file(scan, { lane: "tracking", title: `Company: ${alone}, ${clockSay(end)}–${clockSay(now)}, while ${pen} is out`, file: { as: "block", view: "Company", title: alone, due: day, from: hhmm(end), to: hhmm(now) }, why: `"${away[0]}": ${pen} left around ${clockSay(end)}.`, source: away[0] })
  }
}

/** Words with their own spelling in the vault's titles ("the cds" → "the CDs" when a to-do is "Finish CDs"). Plain title case is left alone. */
function spellAs(s: string, titles: (string | null)[]): string {
  let out = s
  for (const w of titles.flatMap((t) => (t ?? "").split(/\s+/)).filter((w) => /^[A-Za-z][A-Za-z0-9]+$/.test(w) && w.slice(1) !== w.slice(1).toLowerCase())) {
    out = out.replace(new RegExp(`\\b${w}\\b`, "gi"), w)
  }
  return out
}

/** The operation, pen or item a phrase names. */
function targetOf(scan: Scan, phrase: string): { title: string; operation: boolean; pen: string | null } {
  const ops = (scan.ctx.operations ?? []).map((o) => o.title)
  const op = bestTitle(ops, phrase, 1) ?? bestTitle(ops, phrase, 0.5)
  const pens = scan.ctx.pens?.activity ?? []
  const pen = pens.find((p) => wordsOf(p).join(" ") === wordsOf(phrase).join(" ")) ?? null
  if (op) return { title: op, operation: true, pen }
  const item = scan.ctx.items.find((i) => wordsOf(i.title).join(" ") === wordsOf(phrase).join(" "))
  return { title: pen ?? item?.title ?? capFirst(namesUp(scan, phrase)), operation: false, pen }
}

function readWorkingNow(scan: Scan): void {
  const t = scan.text
  const now = scan.ctx.now
  const m = /\b(?:(?:right\s+)?now|currently|rn)\s*,?\s*(?:i'?m|i\s+am)\s+(?:working|workin'?)\s+on\s+(.+?)(?=\s*(?:,|\band\b|\bbut\b|\buntil\b|\bthen\b|[.;!?]|$))|\b(?:i'?m|i\s+am)\s+(?:(?:now|currently|still)\s+)?(?:working|workin'?)\s+on\s+(.+?)(?=\s*(?:,|\band\b|\bbut\b|\buntil\b|\bthen\b|[.;!?]|$))/i.exec(t)
  if (!m) return
  const phrase = (m[1] ?? m[2] ?? "").replace(/\s+(?:now|rn|right\s+now)$/i, "").trim()
  if (!phrase || /^(?:it|that|this|stuff|things?)$/i.test(phrase)) return
  const before = t.slice(0, m.index)
  const lastUntil = [...before.matchAll(new RegExp(UNTIL.source, "gi"))].pop()
  const since = SINCE.exec(t.slice(m.index))
  const said = since ? clockOf(since[1]!, now) : lastUntil ? clockOf(lastUntil[1]!, now) : null
  const from = said && said.getTime() <= now.getTime() ? said : now
  const target = targetOf(scan, phrase)
  scan.facts.working = { what: target.title, from, operation: target.operation }
  const pen = target.pen ?? target.title
  const opSay = target.operation
    ? `The time goes on its log when you stop.`
    : `Not an operation yet: accept makes "${target.title}" one, on your ${pen} pen, so the time goes on its log.`
  file(scan, {
    lane: "ops",
    title: `${target.title}: working now, from ${clockSay(from)}. An Activity block that grows until you stop. ${opSay}`,
    file: { as: "work", title: target.title, due: dayKey(now), from: hhmm(from), to: "", ...(target.pen ? { view: target.pen } : {}) },
    why: `"${m[0].trim()}"${from !== now ? `, after "${lastUntil?.[0] ?? since?.[0]}"` : ""}.`,
    source: m[0].trim(),
  })
}

const READY: Record<string, string> = { submitting: "submit", sending: "send", uploading: "upload", ordering: "order", printing: "print", exporting: "export", shipping: "ship", posting: "post", mailing: "mail", publishing: "publish", delivering: "deliver", filing: "file" }

/** "get the dedication from him" → waiting on it; "finish submitting" → almost ready to submit. */
function statusOf(scan: Scan, steps: string[], at: number): string | null {
  const parts: string[] = []
  for (const s of steps) {
    const w = /\b(?:get|grab|pick\s+up|collect)\s+(?:the\s+|a\s+|my\s+|an\s+)?((?:new\s+)?[a-z]+(?:\s+[a-z]+)?)\s+(?:from|off)\s+(him|her|them|[a-z]+)\b/i.exec(s)
    if (w) {
      const who = /^(?:him|her|them)$/i.test(w[2]!) ? personMeant(scan, at)?.split(/\s+/)[0] ?? w[2]! : nameAsKnown(scan, w[2]!)
      parts.push(`waiting on the ${w[1]!.toLowerCase()} from ${who}`)
      continue
    }
    const wait = /\bwait(?:ing)?\s+(?:on|for)\s+(.+)$/i.exec(s)
    if (wait) {
      parts.push(`waiting on ${namesUp(scan, wait[1]!.trim())}`)
      continue
    }
    const r = /\bfinish(?:ing)?\s+([a-z]+ing)\b/i.exec(s)
    if (r && READY[r[1]!.toLowerCase()]) parts.push(`almost ready to ${READY[r[1]!.toLowerCase()]}`)
    else if (/\bfinish(?:ing)?\b/i.test(s)) parts.push("almost done")
  }
  return parts.length ? `${capFirst([...new Set(parts)].join(", "))}.` : null
}

function readNext(scan: Scan): void {
  const t = scan.text
  const now = scan.ctx.now
  const m = /\b(when|once|after)\s+(.+?)\s*,?\s+(?:i'?ll|i\s+will|i'?m\s+(?:gonna|going\s+to)|gonna|imma)\s+(.+?)(?=\s*(?:[.;!?]|$))|\blater(?:\s+today)?\s*,?\s*(?:i'?ll|i\s+will|i'?m\s+(?:gonna|going\s+to))\s+(.+?)(?=\s*(?:[.;!?]|$))/i.exec(t)
  if (!m) return
  const cond = m[2] ?? ""
  const plan = (m[3] ?? m[4] ?? "").trim()
  if (!plan) return
  const clause = Math.max(0, scan.clauses.findIndex((c) => c.toLowerCase().includes(plan.slice(0, 20).toLowerCase())))
  const steps = plan.split(/\s*(?:,\s*(?:and\s+|then\s+)?|\band\s+then\b|\bthen\b|\band\b)\s*/i).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 2)
  if (!steps.length) return
  const todo = bestTitle(scan.ctx.todos ?? [], plan)
  const opTitles = (scan.ctx.operations ?? []).map((o) => o.title)
  const op = steps.map((s) => bestTitle(opTitles, s)).find(Boolean) ?? null
  if (!todo && !op) return
  // When it starts: someone back from somewhere, about an hour after they left; never sooner than 15 minutes.
  const back = /\b(?:gets?|comes?|is|are)\s+(?:back|home)\b/i.test(cond)
  const left = scan.facts.away?.since
  const length = /\b(?:gym|class|work|shift)\b/i.test(cond) ? 90 : 60
  const said = clockSaid(cond, now, "ahead")
  const guess = said ?? (back && left ? new Date(left.getTime() + length * 60_000) : new Date(now.getTime() + 60 * 60_000))
  const from = quarterUp(new Date(Math.max(guess.getTime(), now.getTime() + 15 * 60_000)))
  const to = new Date(from.getTime() + 60 * 60_000)
  const who = personMeant(scan, clause)?.split(/\s+/)[0]
  const stepsSay = steps.map((s) => `${capFirst(spellAs(namesUp(scan, s.replace(/\b(him|her|them)\b/i, (w) => who ?? w)), [todo, op]))}.`).join(" ")
  const title = todo ?? capFirst(steps[steps.length - 1]!)
  scan.facts.planned = { what: title, from, to }
  file(scan, {
    lane: "plan",
    title: `${title}, about ${clockSay(from)}–${clockSay(to)}${todo ? `, on your To Do "${todo}"` : ""}${op ? `, for ${op}` : ""}. ${stepsSay}`,
    file: { as: "plan", title, due: dayKey(now), from: hhmm(from), to: hhmm(to), ...(todo ? { under: todo } : {}), ...(op ? { links: [op] } : {}), note: stepsSay },
    why: `"${m[0].trim().slice(0, 90)}" is next. ${said ? `You said ${clockSay(said)}.` : back && left ? `About ${length} minutes after ${scan.facts.away!.who} left at ${clockSay(left)}.` : "About an hour from now."}`,
    source: m[0].trim(),
  })
  if (!op) return
  const status = statusOf(scan, steps, clause)
  if (!status) return
  scan.facts.status = { operation: op, text: status }
  file(scan, { lane: "ops", title: `${op} status: "${status}" Kept on its notes${opStage(scan, op)}.`, file: { as: "status", title: op, note: status }, why: "What the next step waits on, and how close it is.", source: plan })
}

function opStage(scan: Scan, op: string): string {
  const stage = scan.ctx.operations?.find((o) => o.title === op)?.stage
  return stage === "planning" || stage === "paused" ? `; stage ${stage} → active` : ""
}

/** Wake first (`tracking.ts`), then these, then the one-instant company switch, which steps aside for a block. */
export function readBlocks(scan: Scan): void {
  readCompanyBlock(scan)
  readWorkingNow(scan)
  readNext(scan)
}

