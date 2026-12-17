/**
 * lib/filing-bimby/scan.ts — One line, cleaned once, shared by every lane reader (pure)
 *
 * Each lane BIMBY (`tracking.ts`, `items.ts`, `lists.ts`, `questions.ts`) reads the same `Scan` and adds its
 * filings and the facts the reply needs (`Facts`). The scan holds the mended text, its clauses, the people the
 * line names or means, and how hard it pushes.
 */

import { closeNames } from "@/lib/close-names"
import { holidaysForYears } from "@/lib/holidays"
import { drugIn } from "./meds"
import type { Choice, Filing, FilingContext } from "./types"
import { clausesOf, destretch, mendWords, pushOf, titleCase, unshort } from "./words"
import { peopleToday, wordsToday } from "./thread"

export interface Facts {
  /** `said`: the person gave the clock ("woke up at about noon"). */
  wake?: { from: Date; to: Date; said?: boolean }
  /** A company block was proposed (`blocks.ts`), so the one-instant company switch is not. */
  company?: { who: string; from: Date; to: Date }
  /**
   * A known person is here or with you now, said as the line's point ("Ada just got home", "hung out with Carl"):
   * enough for the line to be this BIMBY's even with nothing else in it (2026-12-16 loop).
   */
  here?: string[]
  /** That person left at `since` ("when he gets back"). */
  away?: { who: string; since: Date }
  /** Working on something now (`blocks.ts`). */
  working?: { what: string; from: Date; operation: boolean }
  /** A planned block (`blocks.ts`). */
  planned?: { what: string; from: Date; to: Date }
  /** An operation's status said on the line (`blocks.ts`). */
  status?: { operation: string; text: string }
  /** The day's must ("Garden"). */
  must?: string
  /** A quick fix said to come first ("Carl's login"). */
  fixFirst?: string
  /** An activity started now. `first`: said to come before the day's must. */
  start?: { activity: string; first: boolean }
  /** An errand needed today ("charger"). */
  need?: string
  todoCount?: number
  /** A holiday warning for an order, said in the reply. */
  late?: string
  trip?: { title: string; want?: string; linked?: string }
  plannedTrip?: { say: string }
  did?: string
  /** Open to-dos a clause said were finished (`done.ts`). */
  done?: string[]
  /** "Added under Christmas gifts." */
  under?: string
  event?: { title: string; day: Date }
  bug?: string
  ideas?: string[]
  dial?: boolean
  answer?: string[]
  /** A plan said as a sequence (`steps.ts`): its project, what is on now, how many steps, the first, the maybes. */
  steps?: { project: string | null; now: string | null; count: number; first: string; maybe: string[] }
  /** Earlier filings this line goes back to. */
  backs?: string[]
  /** One question BIM could not answer from the line ("When did you get up today?"), asked last. */
  ask?: string
  /** A note filed on yesterday's day (`readYesterday`). */
  yesterday?: string
  /** "<person> wants me to …" (`today.ts`). */
  asked?: { who: string; what: string }
  /** An activity started now for a while (`today.ts`): "cleaning, about 45 min, or longer, with music". */
  span?: { activity: string; mins: number; open: boolean; with?: string }
  /** Time pulled onto something else (`catchup.ts`): "couldn't stop working on merch". */
  pulled?: { what: string; from: Date }
  /** A to-do that slipped, and when its block moves to (`catchup.ts`). */
  slipped?: { what: string; from: Date }
  /** A medicine logged, and which dose of the day it is. */
  dose?: { name: string; nth: number | null }
}

export interface Scan {
  raw: string
  /** Destretched, short forms read whole, spelling mended. */
  text: string
  clauses: string[]
  /** Clauses of the raw line, same cuts, for force. */
  rawClauses: string[]
  ctx: FilingContext
  /** People named on this line, as the vault spells them. */
  people: string[]
  push: number
  filings: Filing[]
  choices: Choice[]
  facts: Facts
  trace: string[]
  mended: [string, string][]
  /** Clauses a reader claimed, by index. */
  taken: Set<number>
  /** Clauses a reader explained whole ("have to take off my jacket" is wearing it): no to-do is read from them. */
  explained: Set<number>
}

const STOP_NAMES = new Set(["will", "may", "june", "april", "august", "mark", "bill", "grant", "rob", "pat"])

/** The vault's and the close names, capitalised. */
export function knownPeople(ctx: FilingContext): string[] {
  const out = new Set<string>()
  for (const p of ctx.people) if (p.trim()) out.add(p.trim())
  for (const c of closeNames()) out.add(titleCase(c))
  return [...out]
}

function holidayWords(now: Date): string[] {
  return holidaysForYears(now.getFullYear(), now.getFullYear()).flatMap((h) => h.title.split(/[^A-Za-z']+/)).filter((w) => w.length >= 4)
}

export function scanLine(raw: string, ctx: FilingContext): Scan {
  const vault = knownPeople(ctx)
  const firstNames = vault.map((p) => p.split(/\s+/)[0]!)
  // Common spellings of Hanukkah are one word; the one-letter mend below is too strict for them.
  const pre = unshort(destretch(raw)).replace(/\b(?:hann?ukk?ah?|hann?uka|chanukk?ah?)\b/gi, "Hanukkah")
  const known = [...firstNames, ...holidayWords(ctx.now), ...wordsToday(ctx.thread).filter((w) => w.length >= 5), ...ctx.items.flatMap((i) => i.title.split(/\s+/)), "gifts", "Christmas", "Hanukkah", "dinner", "family"]
  const { text, fixed } = mendWords(pre, known)
  const clauses = clausesOf(text)
  const rawClauses = clausesOf(raw)
  const named: string[] = []
  for (const p of vault) {
    const first = p.split(/\s+/)[0]!
    if (STOP_NAMES.has(first.toLowerCase()) && !/^[A-Z]/.test(first)) continue
    if (new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) named.push(p)
  }
  // A short medicine name after a taking word ("take another addy") is the medicine, not a person called that.
  const asDrug = new Set(clauses.map(drugIn).filter((d) => d?.slang).map((d) => d!.word.toLowerCase()))
  // One person said once: "Carl" from close names and "Carl Jung" from the vault are the same person, the longer name kept.
  const people = named.filter((p) => !asDrug.has(p.split(/\s+/)[0]!.toLowerCase())).filter((p, _, all) => !all.some((q) => q !== p && q.length > p.length && q.split(/\s+/)[0]!.toLowerCase() === p.split(/\s+/)[0]!.toLowerCase()))
  const trace = [`Read ${clauses.length} clause${clauses.length === 1 ? "" : "s"}.`]
  for (const d of asDrug) if (named.some((p) => p.split(/\s+/)[0]!.toLowerCase() === d)) trace.push(`"${d}" here is a medicine, not a person.`)
  if (fixed.length) trace.push(`Mended: ${fixed.map(([a, b]) => `${a} → ${b}`).join(", ")}.`)
  if (people.length) trace.push(`People: ${people.join(", ")}.`)
  return { raw, text, clauses, rawClauses, ctx, people, push: pushOf(raw), filings: [], choices: [], facts: {}, trace, mended: fixed, taken: new Set(), explained: new Set() }
}

/** The person "he", "she" or "they" means: the last person named before it on this line, else today's most named. */
export function personMeant(scan: Scan, before: number): string | null {
  for (let i = before; i >= 0; i--) {
    const c = scan.clauses[i] ?? ""
    for (const p of [...scan.people].reverse()) if (new RegExp(`\\b${p.split(/\s+/)[0]}\\b`, "i").test(c)) return p
  }
  return scan.people[0] ?? peopleToday(scan.ctx.thread)[0] ?? null
}

/** The vault's spelling of a name said on the line ("carl" → "Carl"), or the word title-cased. */
export function nameAsKnown(scan: Scan, word: string): string {
  const hit = knownPeople(scan.ctx).find((p) => p.split(/\s+/)[0]!.toLowerCase() === word.toLowerCase())
  return hit ? hit.split(/\s+/)[0]! : titleCase(word)
}

/** The vault's spelling of an item named on the line ("garden" → "Garden"). */
export function itemAsKnown(scan: Scan, words: string): string | null {
  const w = words.toLowerCase()
  const hit = scan.ctx.items.find((i) => i.title.toLowerCase() === w) ?? scan.ctx.items.find((i) => new RegExp(`\\b${i.title.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(w))
  return hit?.title ?? null
}

/** Capitalise every name and known item in a title ("bake carl a cake" → "bake Carl a cake"). */
export function namesUp(scan: Scan, s: string): string {
  let out = s
  for (const p of knownPeople(scan.ctx)) {
    const first = p.split(/\s+/)[0]!
    out = out.replace(new RegExp(`\\b${first}\\b`, "gi"), first)
  }
  for (const i of scan.ctx.items) {
    if (i.title.length < 3) continue
    out = out.replace(new RegExp(`\\b${i.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), i.title)
  }
  return out
    .replace(/\bchristmas\b/gi, "Christmas")
    .replace(/\bhanukkah\b/gi, "Hanukkah")
    .replace(/\bamazon\b/gi, "Amazon")
    .replace(/\bbrain2\b/gi, "Brain2")
    .replace(/\bbim\b/gi, "BIM")
    .replace(/\bios\b/gi, "iOS")
    .replace(/\bollama\b/gi, "Ollama")
}

/** "3:22 PM" for an earlier line's ISO time. */
export const atSay = (iso: string): string => {
  const d = new Date(iso)
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`
}

/**
 * A remark about the rest, not a thing to do: "everything else is done", "the rest is finished". It closes the other
 * to-dos (the ops-ask lane's job) and was filed as a to-do of its own (2026-12-14 loop).
 */
const STATUS_REMARK = /^(?:and\s+|but\s+)?(?:everything|all|the\s+rest|everything\s+else|all\s+else|the\s+others?)(?:\s+else)?\s+(?:is|are|'s)\s+(?:already\s+)?(?:done|finished|complete(?:d)?|good|sorted|handled)\b/i

export function file(scan: Scan, f: Filing, clause?: number): void {
  if (f.file?.as === "todo" && STATUS_REMARK.test(f.file.title.trim())) {
    if (clause !== undefined) scan.taken.add(clause)
    return
  }
  const keyOf = (g: Filing) => `${g.lane}|${g.file?.as ?? ""}|${(g.file?.title ?? g.line ?? g.title).toLowerCase()}|${g.file?.note ?? ""}|${g.file?.under ?? ""}`
  const key = keyOf(f)
  if (scan.filings.some((g) => keyOf(g) === key)) return
  scan.filings.push(f)
  if (clause !== undefined) scan.taken.add(clause)
}
