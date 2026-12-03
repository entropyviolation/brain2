/**
 * lib/geniuses/visit.ts — Drop by and talk with a keeper, with no task on the table
 *
 * A mission talk argues one assignment. A visit is company: you open a friend's Genius page and talk about what it
 * keeps. The keeper speaks first, from code: what changed in its area since your last talk (steps done, steps added, a
 * quiet stretch). Then the model answers you in its tone, from the same facts and its memory. It may suggest one open
 * step (only a title that is really open in its area) and offer to remember something you said. Nothing writes until
 * you press a key. Five exchanges at most, then it says goodbye. The talk is kept as memory, `kind: "visit"`.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { VISIT_SCHEMA, promptFor, type PromptOverrides, type PromptPair } from "./prompts"
import { areaItemIds, type AreaRead, type AreaVault } from "./read"
import { CANT, namedTime, SHAME, sentences, type Checked } from "./reply"
import { askModel, baseSlots, fill, threadLines, turnOf, type GeniusContext, type ModelRun, type Sent } from "./run"
import { clip, LINE_MAX } from "./sanitize"
import type { Genius, GeniusTalk, VisitReply } from "./types"

export const VISIT_TURNS = 5
const DAY = 86_400_000

export type VisitNews = {
  /** When you last talked with this genius (any talk), or null the first time. */
  since: string | null
  sinceDays: number | null
  done: string[]
  added: string[]
}

const stamp = (d: unknown): number => (d instanceof Date || typeof d === "string" ? new Date(d).getTime() : NaN)

/** The newest talk with this genius, of either kind, leaving out the one being had now. */
export function lastTalkAt(geniusId: string, talks: GeniusTalk[], exceptTalkId?: string): string | null {
  const mine = talks.filter((t) => t.geniusId === geniusId && t.id !== exceptTalkId && t.lines.length)
  const at = mine.map((t) => t.lines.at(-1)?.at ?? t.startedAt).sort()
  return at.at(-1) ?? null
}

/** What happened in the area since `since`: steps done and steps added, newest first. The first visit looks back a week. */
export function newsSince(g: Genius, v: AreaVault, since: string | null): VisitNews {
  const now = (v.now ?? new Date()).getTime()
  const from = since ? Date.parse(since) : now - 7 * DAY
  const ids = areaItemIds(g, v.tasks)
  const rows = v.tasks.filter((t) => ids.has(t.id))
  const done = rows
    .filter((t) => t.completed && stamp(t.completedDate) > from)
    .sort((a, b) => stamp(b.completedDate) - stamp(a.completedDate))
    .map((t) => itemTitleOrUntitled(t))
  const added = rows
    .filter((t) => !t.completed && !isClearedFromWork(t) && stamp(t.createdAt) > from)
    .sort((a, b) => stamp(b.createdAt) - stamp(a.createdAt))
    .map((t) => itemTitleOrUntitled(t))
  return { since, sinceDays: since ? Math.max(0, Math.floor((now - from) / DAY)) : null, done, added }
}

const quoteList = (titles: string[], n = 2): string => {
  const shown = titles.slice(0, n).map((t) => `“${t}”`)
  return titles.length > n ? `${shown.join(", ")} and ${titles.length - n} more` : shown.join(" and ")
}
const ago = (days: number | null): string => (days === null ? "this week" : days === 0 ? "earlier today" : days === 1 ? "yesterday" : `${days} days ago`)

/** The news as prompt lines. Facts only. */
export function newsLines(n: VisitNews): string {
  const out = [n.since ? `LAST TALK: ${ago(n.sinceDays)}` : "LAST TALK: never (this is your first; news covers the past week)"]
  out.push(n.done.length ? `DONE SINCE: ${n.done.slice(0, 6).join("; ")}` : "DONE SINCE: nothing")
  out.push(n.added.length ? `ADDED SINCE: ${n.added.slice(0, 6).join("; ")}` : "ADDED SINCE: nothing")
  return out.join("\n")
}

/** The keeper's first line, from code. Grounded in what changed; never a made-up stake. */
export function openingLine(g: Genius, read: AreaRead, news: VisitNews): string {
  const area = g.area.trim() || "what I keep"
  if (read.unbound) return `Hello. I keep nothing yet. Make me the keeper of an operation or a project, and I will watch it for you.`
  const open = read.openCount ? `${read.openCount} still open.` : "Nothing is left open."
  if (news.done.length) return `${news.done.length === 1 ? "One step" : `${news.done.length} steps`} done in ${area} ${news.since ? "since we last talked" : "this past week"}: ${quoteList(news.done)}. ${open}`
  if (news.added.length) return `Something new in ${area}: ${quoteList(news.added)}. ${open}`
  if (read.stalledDays !== null && read.stalledDays >= 3) return `${area} has been quiet for ${read.stalledDays} days.${read.open[0] ? ` “${read.open[0].title}” is still at the top.` : ""}`
  if (!news.since) return `Hello. I keep ${area}. ${open}${read.doneThisWeek ? ` ${read.doneThisWeek} done this week.` : ""}`
  return `All quiet in ${area} since ${ago(news.sinceDays)}. ${open}`
}

export function visitPrompt(c: GeniusContext, news: VisitNews, talk: Pick<GeniusTalk, "lines">, said: string, overrides?: PromptOverrides): PromptPair {
  return fill(promptFor("visit", overrides), {
    ...baseSlots(c),
    news: newsLines(news),
    thread: threadLines(talk.lines, c.genius.name),
    said: said.trim(),
    turn: Math.min(turnOf(talk.lines), VISIT_TURNS),
    maxTurns: VISIT_TURNS,
  })
}

/** Closed JSON, at most three sentences, no shame words. A suggestion that is not an open step in the area is dropped. */
export function checkVisit(raw: unknown, read: AreaRead): Checked<VisitReply & { suggestId?: string }> {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  if (typeof o.line !== "string" || !o.line.trim()) return { ok: false, why: "no line" }
  if (o.line.length > LINE_MAX) return { ok: false, why: `line over ${LINE_MAX} characters` }
  const line = sentences(o.line, 3)
  if (SHAME.test(line)) return { ok: false, why: "shame or pressure words" }
  const out: VisitReply & { suggestId?: string } = { line }
  const want = clip(o.suggest, 200).toLowerCase().replace(/^[“"']|[”"']$/g, "")
  const hit = want ? read.open.find((s) => s.title.toLowerCase() === want) : undefined
  if (hit) {
    out.suggest = hit.title
    out.suggestId = hit.id
  }
  const keep = clip((o.keep && typeof o.keep === "object" ? (o.keep as Record<string, unknown>) : {}).said, 200)
  if (keep) out.keep = { said: keep, about: null }
  return { ok: true, value: out }
}

/** The script answers when the model is off, down, or failed a check. */
export function scriptedVisit(input: { turn: number; said: string; read: AreaRead; area: string }): VisitReply & { suggestId?: string } {
  const top = input.read.open[0]
  const area = input.area.trim() || "what I keep"
  if (input.turn >= VISIT_TURNS) return { line: "Good talk. Come by again when you like." }
  const later = namedTime(input.said)
  if (later) return { line: `Then I will look for you ${later}.` }
  if (CANT.test(input.said)) return { line: `Rest counts. ${area} will be here when you are.` }
  if (/\?\s*$/.test(input.said.trim()) && top) return { line: `If I were picking: “${top.title}”. It sits at the top of my list.`, suggest: top.title, suggestId: top.id }
  if (input.read.unbound) return { line: "Tell me what you would like me to keep, and I will watch it with you." }
  return { line: `I am listening. What is on your mind about ${area}?` }
}

export function visit(input: {
  context: GeniusContext
  news: VisitNews
  talk: Pick<GeniusTalk, "lines">
  said: string
  run: ModelRun
  prompt?: PromptPair
  overrides?: PromptOverrides
}): Promise<Sent<VisitReply & { suggestId?: string }>> {
  const turn = Math.min(turnOf(input.talk.lines), VISIT_TURNS)
  const prompt = input.prompt ?? visitPrompt(input.context, input.news, input.talk, input.said, input.overrides)
  const script = () => scriptedVisit({ turn, said: input.said, read: input.context.read, area: input.context.genius.area })
  return askModel(prompt, input.run, VISIT_SCHEMA, (raw) => checkVisit(raw, input.context.read), script)
}
