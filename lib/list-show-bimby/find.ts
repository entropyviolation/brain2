/**
 * lib/list-show-bimby/find.ts — Which list a BIM line asks to see (pure)
 *
 * Two shapes:
 * - A period To Do: "to do list for next month", "what do I have to do this week?". Read as a scheduled window
 *   (day, week, month), because the app's "To Do - December 2026" lists are filled by schedule, not membership.
 * - A list by its title: "what books do I own?" finds "Books I Own", "what's on my shopping list" finds
 *   "shopping list". Every content word of the line must be in the title, so a question about something else
 *   ("what did Carl say about books?") is never taken. The title with the most words matched wins, so
 *   "Books I Own" beats "Books" and "books i want to own".
 */

import { contentWords } from "@/lib/bim-flow/vault-search"

export type ShowPeriod = { kind: "day" | "week" | "month"; date: string; label: string }

/** Words that ask to see a list. A line without one, and without "?", is not a show request. */
const ASKS =
  /^(?:what|which|whats|what's|show|list|display|pull up|open|see|give me|tell me|read|can you (?:show|list|pull|read|give|take)|do i have|how many|bim,? (?:show|what)|(?:please |pls )?(?:take|bring) me (?:to|into)|(?:jump|navigate) to)\b|\?\s*$/i
/** Words that change a list. Those lines belong to the lanes that file. */
const WRITES = /\b(?:add|put|move|remove|delete|drop|file|rename|make|create|mark|check off|cross off)\b/i

/** Words a show request says that are not the list's name. */
const FILLER = new Set(
  `list lists item items thing things content contents whole entire everything stuff show display pull open see give tell read
  please bim whats what inside currently right take bring jump navigate`.split(/\s+/),
)
/**
 * Filler that still names a list when it is in the title. "tell carl" is a list of things to tell Carl, so
 * "who is carl?" (which says neither "tell" nor "list") is about the person, not that list.
 */
const ACTS = new Set("show display pull open see give tell read".split(" "))
/** A question about who or what someone is. Goes to the Ask (their person page), unless it says "list". */
const ABOUT = /^(?:who(?:'s|’s| is| was| are)?\b|tell me (?:about|more about)\b|what do (?:you|we|i) know about\b|what about\b|anything (?:about|on)\b)/i

/** What you do with a list's things. "what films do I want to watch" still names Films. */
const VERBS = new Set("watch read buy try visit cook listen learn wear play eat drink order keep".split(" "))

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(singular)

const same = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))

/** A line that asks to see a list: an ask word or "?", or a bare "… list" / "to do list for …". Never a write. */
export function asksToSee(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 160 || WRITES.test(t)) return false
  return ASKS.test(t) || /^(?:my |the )?[\p{L}\p{N}' -]{2,40} list(?: for [\p{L}\p{N} ]{2,30})?[.!]?$/iu.test(t)
}

const pad = (n: number) => String(n).padStart(2, "0")
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** "next month", "this week", "today", "in january": the window a To Do ask names. Null when it names none. */
export function readPeriod(text: string, now: Date): ShowPeriod | null {
  const t = text.toLowerCase()
  if (!/\bto[\s-]?dos?\b|\btodos?\b|\bhave to do\b|\bneed to do\b|\bgot to do\b|\bplanned\b|\bscheduled\b/.test(t)) return null
  const day = (offset: number, label: string): ShowPeriod => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    return { kind: "day", date: ymd(d), label }
  }
  if (/\btoday\b|\btonight\b/.test(t)) return day(0, "today")
  if (/\btomorrow\b/.test(t)) return day(1, "tomorrow")
  if (/\bnext week\b/.test(t)) return { kind: "week", date: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7)), label: "next week" }
  if (/\bthis week\b|\bthe week\b/.test(t)) return { kind: "week", date: ymd(now), label: "this week" }
  const monthOf = (d: Date, label: string): ShowPeriod => ({ kind: "month", date: ymd(new Date(d.getFullYear(), d.getMonth(), 1)), label })
  if (/\bnext month\b/.test(t)) return monthOf(new Date(now.getFullYear(), now.getMonth() + 1, 1), "next month")
  if (/\bthis month\b|\bthe month\b/.test(t)) return monthOf(now, "this month")
  const named = MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(t))
  if (named >= 0) {
    // A month already past this year means next year's.
    const year = named < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear()
    const name = MONTHS[named]!
    return monthOf(new Date(year, named, 1), name[0]!.toUpperCase() + name.slice(1))
  }
  // "What is my to do list?" names no window: it means today's To Do. On 2026-12-02 it went to the Ask, which
  // read message rows and answered with a cooking list.
  if (/\b(?:my|the)\s+(?:to[\s-]?dos?|todos?)(?:\s+list)?\b/.test(t)) return day(0, "today")
  return null
}

/** Words a folder ask says that are not the folder's name: "take me to all items list in next actions". */
const FOLDER_FILLER = new Set([...FILLER, "all", "folder"])

/**
 * The folder whose All Items a line asks for: "take me to all items list in next actions", "show next actions all
 * items", "open the next actions folder". Every content word must be in the folder's name, and every word of the
 * name said. On 2026-12-18 the first line had no list to match, and the Kitchen lane kept it as a cooking idea.
 */
export function findFolderAll(text: string, folders: readonly { id: string; name: string }[]): { id: string; name: string } | null {
  const said = tokens(text)
  const content = contentWords(text).map(singular).filter((w) => !FOLDER_FILLER.has(w))
  if (content.length === 0) return null
  let best: { id: string; name: string; n: number } | null = null
  for (const f of folders) {
    const name = tokens(f.name).filter((w) => !FOLDER_FILLER.has(w))
    if (name.length === 0) continue
    if (!content.every((c) => name.some((w) => same(c, w)))) continue
    if (!contentWords(f.name).map(singular).every((w) => said.some((s) => same(s, w)))) continue
    if (!best || name.length > best.n) best = { id: f.id, name: f.name.trim(), n: name.length }
  }
  return best ? { id: best.id, name: best.name } : null
}

export interface ListHit {
  /** Every list with this name (case and spacing aside): "Reading List" kept three times is one list to you. */
  ids: string[]
  name: string
  /** Title words the line said. */
  matched: number
}

/**
 * The list a line names, by title. Null when no title holds every content word of the line.
 * `skip` is the lists never shown (Instagram follows, word decks, Completed, All Items).
 */
export function findList(text: string, lists: { id: string; name: string }[], skip: Set<string> = new Set()): ListHit | null {
  const said = tokens(text)
  const saysList = said.includes("list")
  if (!saysList && ABOUT.test(text.trim())) return null
  const content = contentWords(text).map(singular).filter((w) => !FILLER.has(w))
  if (content.every((w) => VERBS.has(w))) return null
  if (content.length === 0) return null
  const byName = new Map<string, { ids: string[]; name: string }>()
  for (const l of lists) {
    if (skip.has(l.id) || !l.name.trim()) continue
    const key = tokens(l.name).join(" ")
    const had = byName.get(key)
    if (had) had.ids.push(l.id)
    else byName.set(key, { ids: [l.id], name: l.name.trim() })
  }
  let best: (ListHit & { extra: number; exact: number }) | null = null
  for (const [key, l] of byName) {
    const title = key.split(" ").filter((w) => w && !FILLER.has(w))
    if (title.length === 0) continue
    if (!content.every((c) => VERBS.has(c) || title.some((w) => same(c, w)))) continue
    // A content word of the title the line never said ("want" in "books i want to own") rules the title out.
    const titleContent = contentWords(l.name).map(singular).filter((w) => !FILLER.has(w))
    if (!titleContent.every((w) => said.some((s) => same(s, w)))) continue
    // An act word in the title ("tell" in "tell carl") must be said too, or "list": a name alone is the person.
    if (!saysList && key.split(" ").some((w) => ACTS.has(w) && !said.some((s) => same(s, w)))) continue
    const matched = title.filter((w) => said.some((s) => same(s, w))).length
    // A word said whole beats a shared stem: "grocery list" is "grocery list", not "groc".
    const exact = title.filter((w) => said.includes(w)).length
    const extra = title.length - matched
    const better = !best || matched > best.matched || (matched === best.matched && (exact > best.exact || (exact === best.exact && extra < best.extra)))
    if (better) best = { ...l, matched, exact, extra }
  }
  return best ? { ids: best.ids, name: best.name, matched: best.matched } : null
}
