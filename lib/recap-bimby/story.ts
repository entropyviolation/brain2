/**
 * lib/recap-bimby/story.ts — A told day, split into the beats the person said
 *
 * "Painted most of the morning, then Ada called with money stress, but then we went on a short walk and now
 * I'm doing forms." That is a day, not one activity. `readStory` splits it on the beat joiners (then, but then,
 * after that, a sentence end) and reads each beat in order: a dose and food go to Intake, a prescription
 * pickup to Inventory, a beat that names an activity pen goes on that pen (with its clock, or matched to the
 * day's tracking in `when.ts`), and every other beat stays the person's words on the Day Log. A present want
 * ("I want it right now") is today's. A count that was not said is proposed (Ibuprofen 2, a refill +30) and
 * asked. No beat gets a slot or an anchor the person did not say (2026-12-13). Pure.
 */

import { clock } from "@/lib/day-log-bimby/gather"
import { formatLocalDateKey } from "@/lib/date-utils"
import { readDay } from "@/lib/day-log-bimby/amend"
import { looksLikePage } from "@/lib/notes-bimby/read"
import { readTimes } from "./read"
import { dayWords } from "./render"
import type { Recap, RecapOp, RecapQuestion, RecapReading, RecapScope } from "./types"
import { hitLine, hitSpan, seekWhen, wokeMin, type WhenHit } from "./when"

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
  const hit = scope.pens.find((p) => {
    if (p.name.length > 72) return false
    return p.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w && (w === root || stem(w) === root))
  })
  return hit?.name ?? null
}

function personPen(scope: RecapScope | undefined, person: string): string | null {
  if (!scope) return null
  const want = person.toLowerCase()
  const hit = scope.pens.find((p) => p.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).every((w) => w === want))
  return hit?.name ?? null
}

/** A habit name said in one beat (not every word scattered across a long dump). */
function exactHabit(name: string, beatWords: string): boolean {
  const parts = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !FILLER.has(w))
  if (!parts.length) return false
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
  if (new RegExp(`\\b${escaped}\\b`, "i").test(beatWords)) return true
  if (parts.length === 1) return new RegExp(`\\b${parts[0]}\\b`, "i").test(beatWords)
  return false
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

/** One beat of a told day, in the order said. */
interface Beat {
  words: string
  /** A clock range said in this beat. */
  start?: number
  end?: number
  hedged?: string
}

/**
 * Where a told day turns to its next beat: a sentence end, "then", "but then", "after that", "and now", or a
 * named part of the day ("in the morning"). 2026-12-13: the reader had fixed slots for one day's shape (a
 * meeting, a bank, a walk, ice cream) and wrote "After the meeting: a walk" for a day with no meeting.
 */
const JOIN = /\s*[.;!]+\s+|,?\s+(?:and\s+then|but\s+then|so\s+then|then|after\s+that|afterwards|and\s+now|but\s+now|now)\s+|,\s+(?:and|but)\s+|,?\s+(?=(?:in\s+the\s+(?:morning|afternoon|evening)|before\s+that)\b)/i
const LEAD_WORDS = /^(?:(?:and|but|so|also|then|just|ok|okay|like|i\s+mean)\b[\s,]*)+/i

function beatsOf(text: string): Beat[] {
  const out: Beat[] = []
  for (const raw of text.replace(/\s+/g, " ").split(JOIN)) {
    const words = raw.replace(LEAD_WORDS, "").replace(/[\s,.;!]+$/, "").trim()
    if (words.split(" ").length < 2 && !/\d/.test(words)) continue
    const range = /(?:\bat least\b\s+)?\bfrom\s+\S+\s+(?:to|until|till|-)\s+\S+/i.exec(words)
    const times = range ? readTimes(range[0]) : null
    const beat: Beat = { words }
    if (times?.startMin !== undefined && times.endMin !== undefined) {
      beat.start = times.startMin
      beat.end = times.endMin
      beat.hedged = hedge(words.slice(Math.max(0, range!.index - 12), range!.index + range![0].length))
    }
    out.push(beat)
  }
  return out
}

function hedge(span: string): string {
  const least = /\bat least\b/i.test(span)
  const ish = /ish/i.test(span)
  return least && ish ? "at least about" : least ? "at least" : ish ? "about" : ""
}

const said = (s: string) => {
  const t = s.trim().replace(/\bi\b/g, "I")
  return t ? t[0]!.toUpperCase() + t.slice(1) : t
}

/** An activity pen named by a word of the beat ("painted" → Painting, "walk" → Walking). Never a stem of a longer noun. */
function penIn(scope: RecapScope | undefined, words: string): string | null {
  for (const w of words.toLowerCase().split(/[^a-z]+/)) {
    if (w.length < 4 || FILLER.has(w)) continue
    const hit = penByStem(scope, stem(w))
    if (hit) return hit
  }
  return null
}

function doseIn(words: string): Dose | null {
  const m = new RegExp(String.raw`\btook\s+(?:an?\s+|my\s+)?(?:(\d+)\s+)?(${MEDS})\b`, "i").exec(words)
  if (!m) return null
  const name = cap(m[2]!)
  const n = m[1] ? Number(m[1]) : undefined
  const fallback = DOSE_IF_UNSAID[name.toLowerCase()]
  return { name, ...(n !== undefined ? { count: n } : fallback !== undefined ? { count: fallback } : {}), assumed: n === undefined && fallback !== undefined }
}

function fillIn(words: string): Fill | null {
  const m = /pick(?:ed)?\s+up\s+(?:the\s+|a\s+|an\s+|my\s+)?(?:(\d+)\s+)?([a-z]+)/i.exec(words)
  const med = m ? medOf(m[2]!) : null
  if (!m || !med) return null
  const n = m[1] ? Number(m[1]) : undefined
  return { name: med, delta: n ?? FILL_IF_UNSAID, assumed: n === undefined }
}

/** "ate a burrito", or "got pho" then "ate it": a food, as said. */
function foodIn(beat: string, before: string | undefined): string | null {
  const ate = /^(?:(?:we|i)\s+)?(?:ate|had)\s+(?:some\s+|a\s+|an\s+|the\s+)?(.+)$/i.exec(beat)
  if (!ate) return null
  if (/^(?:it|that|them|those)$/i.test(ate[1]!.trim())) {
    // "we walked for a bit and got pho" then "ate it": the last thing got in the beat before.
    const got = before ? /\b(?:got|grabbed|picked\s+up|ordered)\s+(?:some\s+|a\s+|an\s+)?((?:(?!\b(?:and|then|but)\b)[^,.;])+)$/i.exec(before) : null
    return got ? cap(got[1]!) : null
  }
  return /^(?:a|an|some)?\s*(?:hard|rough|good|great|long|bad|fun|nice)\s+(?:time|day|talk)\b/i.test(ate[1]!) || /\b(?:stress|time|talk|fight|chat|call|meeting|idea)\b/i.test(ate[1]!) ? null : cap(ate[1]!)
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
    text: `${what}, ${window}. Which one was it?`,
    choices: hits.slice(0, 4).map((h) => ({ label: `${h.label} ${hitSpan(h)}`, text: `${what} was ${clock(h.startMin)} to ${clock(h.endMin ?? h.startMin)}` })),
  }
}

/**
 * The story as checked ops, or null when this line is not a told day. Each beat, in order: a dose, a pickup or a
 * food goes to Intake or Inventory; a beat that names an activity pen goes on it when a clock was said, or is
 * matched to that day's tracking (one hit proposed, several asked, none asked with no guess); every other beat
 * stays the person's words on the Day Log. A beat is tied only to a clock or a beat the person named, never to a
 * slot of its own.
 */
export function readStory(r: Recap, text: string, now: Date): RecapReading | null {
  if (!isDayStory(text)) return null
  const beats = beatsOf(text)
  if (beats.length < 2) return null
  const ops: RecapOp[] = []
  const questions: RecapQuestion[] = []
  const notes: RecapOp[] = []
  const lines: string[] = []
  const activity = scopeOf(r, "activity")
  const companyView = scopeOf(r, "company")
  const who = people(text)
  let after = wokeMin(r)
  let lastFood: string | null = null
  let dose: Dose | null = null
  let fill: Fill | null = null

  beats.forEach((b, i) => {
    const words = said(b.words)
    const d = doseIn(b.words)
    const f = fillIn(b.words)
    const food = foodIn(b.words, beats[i - 1]?.words)
    if (d && !dose) {
      dose = d
      ops.push({ op: "intake", class: "drug", what: d.name, words: `took ${d.name}`, ...(d.count !== undefined ? { count: d.count } : {}), ...(d.assumed ? { assumed: true } : {}) })
    }
    if (f && !fill) {
      fill = f
      ops.push({ op: "supply", what: f.name, delta: f.delta, words: `picked up the ${f.name}`, ...(f.assumed ? { assumed: true } : {}) })
    }
    if (food) {
      lastFood = food
      const p = place(r, food, after, 24 * 60)
      ops.push({ op: "intake", class: "food", what: food, words: food, ...(p.hit ? { minute: p.hit.startMin, placed: `${food} looks like ${cite(p.hit)} Change the time if that wasn't it.` } : {}) })
    }
    const pen = d || f || food ? null : penIn(activity, b.words)
    if (b.start !== undefined && b.end !== undefined) {
      const span = `${b.hedged ? `${b.hedged} ` : ""}${clock(b.start)}–${clock(b.end)}`
      lines.push(`${words}.`)
      if (pen && activity) ops.push({ op: "add", view: activity.name, pen, startMin: b.start, endMin: b.end, words })
      else notes.push({ op: "note", words: `${words}.`, why: `The clock you said (${span}) stays on the Day Log: no pen is named in those words.` })
      const person = who.find((p) => new RegExp(`\\b${p}\\b`, "i").test(b.words))
      const company = person ? personPen(companyView, person) : null
      if (company && companyView) ops.push({ op: "add", view: companyView.name, pen: company, startMin: b.start, endMin: b.end, words: `with ${person}` })
      if (b.hedged) questions.push({ text: `You said ${span}. The card uses ${clock(b.start)}–${clock(b.end)}. Change the end if it ran longer.`, choices: [] })
      after = b.end
      return
    }
    lines.push(`${words}.`)
    // "ate it" is all Intake; a beat with a dose or a pickup keeps its words too ("took ibuprofen and filed forms").
    if (food && !d && !f) return
    if (d || f) {
      notes.push({ op: "note", words: `${words}.` })
      return
    }
    if (pen) {
      const p = place(r, pen, after, 24 * 60)
      if (p.hit) {
        notes.push({ op: "note", words: `${words}. ${cite(p.hit)}`, why: `The words name ${pen}, and one ${pen} block sits after the beat before. Reject this if that block was a different one.` })
        questions.push({ text: `${words} — was that ${hitLine(p.hit)}? Reject that line if it was a different one.`, choices: [] })
        after = p.hit.endMin ?? p.hit.startMin
      } else if (p.many.length) {
        notes.push({ op: "note", words: `${words}.`, why: `Several ${pen} blocks fit, so the time is asked.` })
        questions.push(askWhich(words, `after ${clock(after)}`, p.many))
      } else {
        notes.push({ op: "note", words: `${words}.`, why: `No ${pen} block shows after ${clock(after)}, so nothing is written as a block.` })
        questions.push({ text: `${words}: no ${pen} block shows after ${clock(after)}. What time was it?`, choices: [] })
      }
      return
    }
    notes.push({ op: "note", words: `${words}.` })
  })

  const habitDone = new Set<string>()
  for (const h of r.habits) {
    for (const b of beats) {
      if (habitDone.has(h.ref)) break
      if (exactHabit(h.name, b.words)) {
        habitDone.add(h.ref)
        ops.push({ op: "habit", ref: h.ref, done: true, words: h.name })
      }
    }
  }
  ops.push(...notes)

  const today = formatLocalDateKey(now)
  const wantNow = !!lastFood && /\bi\s+(?:want|crave|need)\b[^.]*\b(?:now|rn|right\s+now)\b/i.test(text) && today !== r.date
  if (wantNow) ops.push({ op: "note", date: today, words: `Wants ${lastFood} again.`, why: "You want it now, so this is today, not the day you were telling." })

  const d = dose as Dose | null
  const f = fill as Fill | null
  if (d?.assumed) questions.push({ text: `How many ${d.name} was the dose? The card says ${d.count}. Change Count if it wasn't.`, choices: [] })
  else if (d && d.count === undefined) questions.push({ text: `How many ${d.name} was the dose? Set Count on the card.`, choices: [] })
  if (f?.assumed) questions.push({ text: `The ${f.name} pickup is a refill. The card adds ${f.delta}. Change Add if you know the count, or say the number.`, choices: [] })
  if (!ops.length) return null
  questions.sort((a, b) => Number(b.choices.length > 0) - Number(a.choices.length > 0))

  const when = dayWords(r.date, now).split(",")[0]!
  const summary = [`${when}, as I read it, in the order you said it:`, ...lines.map((l) => `· ${l}`)]
  if (d?.assumed) summary.push(`The ${d.name} dose is on the card as ${d.count}, because you didn't say how many.`)
  if (f?.assumed) summary.push(`The ${f.name} pickup is a refill, on the card as +${f.delta}. Change it if the bottle was a different count.`)
  if (wantNow) summary.push(`You want ${lastFood} again now. That one is today.`)
  return { ops, questions, by: "code", summary: summary.join("\n") }
}
