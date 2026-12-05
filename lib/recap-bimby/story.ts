/**
 * lib/recap-bimby/story.ts — A told day, split into what it actually was
 *
 * "It was at least from 1:20ish to 2, then after the meeting we walked… got little chef… ice cream
 * (and dry cleaning)… took ibuprofen and worked until late. In the morning… picked up the ibuprofen
 * and stopped at Carl's bank." That is a day, not one activity. `readStory` puts the meeting on
 * its pen when one exists, food and a dose on Intake, a prescription pickup on Inventory, and a
 * present want ("I want it right now") on today. A beat with no clock is looked up in that day's
 * tracking (`when.ts`): one named stop is proposed, several are asked, and none stays a question.
 * A count that was not said is proposed (Ibuprofen 2, a refill +30) and asked. A pen is never taken
 * from the tail of a different noun. Pure.
 */

import { clock } from "@/lib/day-log-bimby/gather"
import { formatLocalDateKey } from "@/lib/date-utils"
import { readDay } from "@/lib/day-log-bimby/amend"
import { looksLikePage } from "@/lib/notes-bimby/read"
import { readTimes } from "./read"
import { dayWords } from "./render"
import type { Recap, RecapOp, RecapQuestion, RecapReading, RecapScope } from "./types"
import { hitLine, hitSpan, seekWhen, stopsIn, wokeMin, type WhenHit } from "./when"

const MEDS = "vyvanse|ritalin|concerta|ibuprofen|tylenol|melatonin|advil"
/** A dose named in DOSE_IF_UNSAID with no number is proposed as 2, and the card asks. Other drugs are asked with the count blank. */
const DOSE_IF_UNSAID: Record<string, number> = { ibuprofen: 2, advil: 2 }
/** A pickup with no number is proposed as a refill of 30, and the card asks. */
const FILL_IF_UNSAID = 30
const FILLER = new Set("a an the to of and for per on in my our it was were then got".split(" "))

/**
 * Which day a told story is about. A named day wins ("yesterday", "this morning"). Then the open recap.
 * With neither, it is yesterday: the story already happened, and the reply says so.
 */
export function storyDay(text: string, now: Date, openDate: string | null): string {
  return readDay(text, now) ?? openDate ?? formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
}

/** A narrative of a day: several beats, no row ref. A one-line correction is not one. */
export function isDayStory(text: string): boolean {
  if (/\b[EHT]\d{1,4}\b/.test(text)) return false
  // A pasted page ("50 scene ideas … then … after the meeting") is the Notes BIMBY's, never a day.
  if (looksLikePage(text)) return false
  const markers = text.match(/\b(?:then|after the|before the|in the morning|in the evening)\b/gi) ?? []
  return markers.length >= 2 && text.trim().split(/\s+/).length >= 12
}

const cap = (s: string) => s.trim().replace(/\s+/g, " ").replace(/(^|\s)([a-z])/g, (_, lead, c) => lead + c.toUpperCase())

function sayClock(min: number): string {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}`
}

function people(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\b([A-Za-z][a-z]+)'s\b/g)) {
    const n = m[1]!
    if (/^(?:it|that|what|let|there|here|today|yesterday)$/i.test(n)) continue
    const name = n[0]!.toUpperCase() + n.slice(1).toLowerCase()
    if (!out.includes(name)) out.push(name)
  }
  return out
}

function scopeOf(r: Recap, id: string): RecapScope | undefined {
  return r.scopes.find((s) => s.id === id || s.name.toLowerCase() === id)
}

const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ed|es|s)$/, "")

function penByStem(scope: RecapScope | undefined, root: string): string | null {
  if (!scope) return null
  const hit = scope.pens.find((p) => p.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w && (w === root || stem(w) === root)))
  return hit?.name ?? null
}

function personPen(scope: RecapScope | undefined, person: string): string | null {
  if (!scope) return null
  const want = person.toLowerCase()
  const hit = scope.pens.find((p) => p.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).every((w) => w === want))
  return hit?.name ?? null
}

function exactHabit(name: string, text: string): boolean {
  const n = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !FILLER.has(w))
  if (!n.length) return false
  const t = new Set(text.toLowerCase().split(/[^a-z0-9]+/))
  return n.every((w) => t.has(w))
}

function medOf(s: string): string | null {
  const w = s.trim().split(/\s+/)[0] ?? ""
  const m = new RegExp(`^(${MEDS})$`, "i").exec(w)
  return m ? cap(m[1]!) : null
}

interface Dose {
  name: string
  count?: number
  assumed: boolean
}
interface Fill {
  name: string
  delta: number
  assumed: boolean
}

interface Told {
  meeting?: { start: number; end: number; phrase: string; subject: string; hedged: boolean }
  morning?: string
  walk?: string
  meal?: string
  ice?: string
  loved?: boolean
  errand?: string
  dose?: Dose
  fill?: Fill
  bank?: string
  work?: boolean
  want?: boolean
  who?: string
}

function hedge(span: string): string {
  const least = /\bat least\b/i.test(span)
  const ish = /ish/i.test(span)
  return least && ish ? "at least about" : least ? "at least" : ish ? "about" : ""
}

function toldOf(text: string): Told {
  const out: Told = {}
  const who = people(text)[0]
  if (who) out.who = who

  const range = /(?:\bat least\b\s+)?\bfrom\s+\S+\s+to\s+\S+/i.exec(text)
  const times = range ? readTimes(range[0]) : readTimes(text)
  if (times?.startMin !== undefined && times.endMin !== undefined && /meeting|\bit was\b/i.test(text)) {
    const soft = range ? hedge(text.slice(Math.max(0, range.index - 12), range.index + range[0].length)) : ""
    const span = `${sayClock(times.startMin)}–${sayClock(times.endMin)}`
    const subject = /meeting/i.test(text) ? (who ? `${who}'s meeting` : "The meeting") : "It"
    out.meeting = { start: times.startMin, end: times.endMin, phrase: `${subject} was ${soft ? `${soft} ` : ""}${span}`.replace(/\s+/g, " "), subject, hedged: !!soft }
  }

  const morning = /in the morning\b([^.]*)/i.exec(text)?.[1] ?? ""
  if (morning) {
    const bits: string[] = []
    const pick = /pick(?:ed)? up (?:the |a |an )?(?:(\d+)\s+)?([a-z][a-z' -]*?)(?=\s+and\b|\s+then\b|[,.]|$)/i.exec(morning)
    if (pick) {
      const name = cap(pick[2]!)
      bits.push(pick[1] ? `picked up ${pick[1]} ${name}` : `picked up the ${name}`)
      const med = medOf(pick[2]!)
      if (med) {
        const said = pick[1] ? Number(pick[1]) : undefined
        out.fill = { name: med, delta: said ?? FILL_IF_UNSAID, assumed: said === undefined }
      }
    }
    const stop = /stopped at ([a-z][a-z' ]*?)(?=\s+and\b|\s+then\b|[,.]|$)/i.exec(morning)
    if (stop) {
      const where = stop[1]!.trim().replace(/^([a-z])/, (c) => c.toUpperCase())
      bits.push(`stopped at ${where}`)
      out.bank = where
    }
    if (bits.length) {
      const withWhom = who && new RegExp(who, "i").test(morning) ? `with ${who}` : /\bwe\b/i.test(morning) ? "together" : ""
      out.morning = `Before that${withWhom ? `, ${withWhom}` : ""}: ${bits.join(", then ")}.`
    }
  }

  const body = text.replace(/in the morning\b[^.]*/i, "").replace(/\bthen i took\b[^.]*/i, "")
  if (/\bwalk(?:ed|ing)?(?:\s+and\s+walk(?:ed|ing)?){1,}/i.test(body)) out.walk = /\bwe\b/i.test(body) ? "a long walk together" : "a long walk"
  else if (/\bwalk(?:ed|ing)?\b/i.test(body)) out.walk = /\bwe\b/i.test(body) ? "a walk together" : "a walk"

  const meal = /got\s+([a-z][a-z' ]+?)\s+then\s+ate\b/i.exec(body)
  if (meal) out.meal = cap(meal[1]!)

  if (/ice cream/i.test(body)) {
    const shop = /got\s+([a-z][a-z']+)\s+and their\b/i.exec(body)
    const flavor = /their\s+([a-z][a-z ]+?)\s+flavor/i.exec(body)
    const name = [shop ? cap(shop[1]!) : "", flavor ? cap(flavor[1]!) : "", "ice cream"].filter(Boolean).join(" ")
    out.ice = name
    out.loved = /\bso (?:freaking |really |very |damn )?good\b/i.test(body)
    out.want = /\bi want it\b/i.test(body)
  }

  const errand = /\((?:ans|and)\s+([^)]+)\)/i.exec(body)
  if (errand) out.errand = cap(errand[1]!)

  const dose = new RegExp(String.raw`\btook\s+(?:an?\s+|my\s+)?(?:(\d+)\s+)?(${MEDS})\b`, "i").exec(text.replace(/in the morning\b[^.]*/i, ""))
  if (dose) {
    const name = cap(dose[2]!)
    const said = dose[1] ? Number(dose[1]) : undefined
    const fallback = DOSE_IF_UNSAID[name.toLowerCase()]
    out.dose = { name, ...(said !== undefined ? { count: said } : fallback !== undefined ? { count: fallback } : {}), assumed: said === undefined && fallback !== undefined }
  }
  out.work = /\bwork(?:ed|ing)? until late\b/i.test(text)
  return out
}

function afterLine(t: Told): string | null {
  const bits: string[] = []
  if (t.walk) bits.push(t.walk)
  if (t.meal) bits.push(`${t.meal} (ate it)`)
  if (t.ice) bits.push(`${t.ice}${t.loved ? " (it was wonderful)" : ""}`)
  if (t.errand) bits.push(t.errand.toLowerCase())
  if (!bits.length) return null
  const body = bits.length === 1 ? bits[0]! : `${bits.slice(0, -1).join(", then ")}, and ${bits.at(-1)}`
  return `After the meeting: ${body}.`
}

function summaryOf(r: Recap, t: Told, now: Date, want: boolean): string {
  const when = dayWords(r.date, now).split(",")[0]!
  const lines = [`${when}, as I read it.`, t.meeting ? `${t.meeting.phrase}.` : "", t.morning ?? "", afterLine(t) ?? ""]
  if (t.dose || t.work) {
    const dose = t.dose ? (t.dose.count ? `${t.dose.count} ${t.dose.name}` : t.dose.name) : ""
    lines.push(`Then ${[dose, t.work ? "work until late" : ""].filter(Boolean).join(", and ")}.`)
  }
  if (t.dose?.assumed) lines.push(`The ${t.dose.name} dose is on the card as ${t.dose.count}, because you didn't say how many.`)
  if (t.fill?.assumed) lines.push(`The ${t.fill.name} pickup is a refill, on the card as +${t.fill.delta}. Change it if the bottle was a different count.`)
  if (want) lines.push("You want that ice cream again now. That one is today.")
  return lines.filter(Boolean).join("\n")
}

interface Placed {
  hit?: WhenHit
  many: WhenHit[]
}

/** One named stop is a proposal. Several are a question. A pen that only shares a stem is ignored. */
function place(r: Recap, phrase: string, from: number, to: number): Placed {
  const named = seekWhen(r, from, to, phrase).filter((h) => h.rank === 2)
  if (named.length === 1) return { hit: named[0], many: [] }
  return { many: named }
}

function cite(h: WhenHit): string {
  return `${hitLine(h)} is the only match in that stretch.`
}

function askWhich(what: string, window: string, hits: WhenHit[]): RecapQuestion {
  return {
    text: `${what}, ${window}. Which stop was it?`,
    choices: hits.slice(0, 4).map((h) => ({ label: `${h.label} ${hitSpan(h)}`, text: `${what} was ${clock(h.startMin)} to ${clock(h.endMin ?? h.startMin)}` })),
  }
}

function ask(questions: RecapQuestion[], what: string, window: string, p: Placed | undefined, none: string): void {
  if (!p || !what) return
  if (p.hit) questions.push({ text: `${what} — was that ${hitLine(p.hit)}? Reject that line if it was a different one.`, choices: [] })
  else if (p.many.length) questions.push(askWhich(what, window, p.many))
  else if (none) questions.push({ text: none, choices: [] })
}

/** The story as checked ops, or null when this line is not a told day. */
export function readStory(r: Recap, text: string, now: Date): RecapReading | null {
  if (!isDayStory(text)) return null
  const t = toldOf(text)
  const ops: RecapOp[] = []
  const questions: RecapQuestion[] = []
  const from = t.meeting?.start ?? 12 * 60
  const to = t.meeting?.end ?? from
  const morningFrom = wokeMin(r)

  let meetingOnPen = false
  if (t.meeting) {
    const pen = penByStem(scopeOf(r, "activity"), "meet")
    const view = scopeOf(r, "activity")
    if (pen && view) {
      meetingOnPen = true
      ops.push({ op: "add", view: view.name, pen, startMin: t.meeting.start, endMin: t.meeting.end, words: t.meeting.phrase })
    }
    const company = t.who ? personPen(scopeOf(r, "company"), t.who) : null
    const companyView = scopeOf(r, "company")
    if (company && companyView) ops.push({ op: "add", view: companyView.name, pen: company, startMin: t.meeting.start, endMin: t.meeting.end, words: `with ${t.who}, for the meeting` })
    if (t.meeting.hedged) questions.push({ text: `You said ${t.meeting.phrase}. The card uses ${clock(t.meeting.start)}–${clock(t.meeting.end)}. Change the end if it ran longer.`, choices: [] })
  }

  const bank = t.bank ? place(r, t.bank, morningFrom, from) : undefined
  const walk = t.walk ? place(r, t.walk, to, 24 * 60) : undefined
  const meal = t.meal ? place(r, t.meal, to, 24 * 60) : undefined
  const ice = t.ice ? place(r, t.ice, to, 24 * 60) : undefined
  const errand = t.errand ? place(r, t.errand, to, 24 * 60) : undefined
  const work = t.work ? place(r, "work", to, 24 * 60) : undefined

  if (t.meal) ops.push({ op: "intake", class: "food", what: t.meal, words: t.meal, ...(meal?.hit ? { minute: meal.hit.startMin, placed: `${t.meal} looks like ${cite(meal.hit)} Change the time if that wasn't it.` } : {}) })
  if (t.ice) ops.push({ op: "intake", class: "food", what: t.ice, words: t.loved ? `${t.ice}, and it was wonderful` : t.ice, ...(ice?.hit ? { minute: ice.hit.startMin, placed: `${t.ice} looks like ${cite(ice.hit)} Change the time if that wasn't it.` } : {}) })
  if (t.dose) ops.push({ op: "intake", class: "drug", what: t.dose.name, words: `took ${t.dose.name}`, ...(t.dose.count !== undefined ? { count: t.dose.count } : {}), ...(t.dose.assumed ? { assumed: true } : {}) })
  if (t.fill) ops.push({ op: "supply", what: t.fill.name, delta: t.fill.delta, words: `picked up the ${t.fill.name}`, ...(t.fill.assumed ? { assumed: true } : {}) })
  for (const h of r.habits) {
    if (exactHabit(h.name, text)) ops.push({ op: "habit", ref: h.ref, done: true, words: h.name })
  }

  const note = (words: string, why: string) => ops.push({ op: "note", words, why })
  if (t.meeting && !meetingOnPen) note(`${t.meeting.phrase}.`, "No Meeting pen, so the clock stays on the Day Log. Add a Meeting pen if you want it as a block.")
  if (t.bank) {
    if (bank?.hit) note(`Stopped at ${t.bank}. ${cite(bank.hit)}`, "The words name one stop in the morning, before the meeting. Reject this if that stop was something else.")
    else note(`Stopped at ${t.bank}, before the meeting. The time is still open.`, "No stop in the tracking is named for it, so nothing is written as a block.")
  }
  if (t.walk) {
    if (walk?.hit) note(`After the meeting: ${t.walk}. ${cite(walk.hit)}`, "The words name one walk after the meeting. Reject this if that block was a different walk.")
    else note(`After the meeting: ${t.walk}. The time is still open.`, "No walk in the tracking sits in that stretch, so nothing is written as a block.")
  }
  if (t.errand) {
    if (errand?.hit) note(`${t.errand}, after the meeting. ${cite(errand.hit)}`, "The words name one stop. Reject this if that stop was something else.")
    else note(`${t.errand}, after the meeting. The time is still open.`, "No stop is named for it. Dry cleaning is not the Cleaning pen.")
  }
  if (t.work) {
    if (work?.hit) note(`Worked until ${hitSpan(work.hit).split("–")[1] ?? hitSpan(work.hit)} (${hitLine(work.hit)}).`, "That is the only Work block after the meeting. Change it if late was later.")
    else note("Worked until late at night. The end is still open.", "No Work block after the meeting, so the end is not guessed.")
  }

  const loose = [
    t.meal && !meal?.hit && !meal?.many.length ? t.meal : "",
    t.errand && !errand?.hit && !errand?.many.length ? t.errand : "",
    t.ice && !ice?.hit && !ice?.many.length ? t.ice : "",
  ].filter(Boolean)
  const stretch = stopsIn(r, to, 24 * 60)
  if (loose.length) {
    const where = stretch.length ? `After ${clock(to)} the stops away from home are ${stretch.slice(0, 4).map(hitLine).join("; ")}.` : `After ${clock(to)} nothing away from home is on the phone.`
    questions.push({ text: `${where} ${loose.join(", ")} ${loose.length === 1 ? "has" : "have"} no clock. What time was each?`, choices: [] })
  }

  ask(questions, t.bank ?? "", `before ${clock(from)}`, bank, `${t.bank} was before ${clock(from)}, after ${clock(morningFrom)}. No stop away from home shows in that stretch. What time was it?`)
  ask(questions, t.walk ?? "", `after ${clock(to)}`, walk, `${t.walk}, after ${clock(to)}. Nothing in the tracking is named for it. What time was it?`)
  ask(questions, t.meal ?? "", `after ${clock(to)}`, meal, "")
  ask(questions, t.ice ?? "", `after ${clock(to)}`, ice, "")
  ask(questions, t.errand ?? "", `after ${clock(to)}`, errand, "")
  ask(questions, t.work ? "Work" : "", `after ${clock(to)}`, work, `You worked until late, after ${clock(to)}. No Work block shows then. What time did it end?`)

  if (t.dose?.assumed) questions.push({ text: `How many ${t.dose.name} was the dose? The card says ${t.dose.count}. Change Count if it wasn't.`, choices: [] })
  else if (t.dose && t.dose.count === undefined) questions.push({ text: `How many ${t.dose.name} was the dose? Set Count on the card.`, choices: [] })
  if (t.fill?.assumed) questions.push({ text: `The ${t.fill.name} pickup is a refill. The card adds ${t.fill.delta}. Change Add if you know the count, or say the number.`, choices: [] })

  const today = formatLocalDateKey(now)
  if (t.want && t.ice && today !== r.date) ops.push({ op: "note", date: today, words: `Wants ${t.ice} again.`, why: "You want it now, so this is today, not the day you were telling." })
  if (!ops.length) return null
  questions.sort((a, b) => Number(b.choices.length > 0) - Number(a.choices.length > 0))
  return { ops, questions, by: "code", summary: summaryOf(r, t, now, !!(t.want && t.ice && today !== r.date)) }
}
