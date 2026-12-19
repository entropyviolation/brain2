/**
 * lib/lists-helper/lasts.ts — "How long does X last me?" and "X ran out" (pure)
 *
 * A list with `List.lasts` pairs a start date (the check popup's date, else the day the item was checked off)
 * with a logged end date ("Ran out"). `lasts` reads every item with that name on such lists, takes every start
 * and every end from their logs, and pairs them first-in first-out: the oldest open one is the one that ran
 * out. The answer is the average and each pair, plus when the open one should run out. `logEvent` is the
 * chat way to mark the end: it plans the date for one item, logged like any other change, behind approval.
 */

import { attributeHistory, withAttributeLog } from "@/lib/attribute-log"
import { itemTitle } from "@/lib/item-utils"
import type { AttributeDefinition, List, Task } from "@/lib/types"
import { normalizeTitle } from "./duplicates"
import { dayKey } from "./lifecycle"
import { titleOf } from "./resolve"
import { fitsMustHave } from "./shopping"
import type { Plan, ToolCall, ToolResult, World } from "./types"

const DAY = 86_400_000
/** Container and article words dropped from "a bottle of shampoo". A class of words, not one item. */
const CONTAINER = /^(?:(?:a|an|the|one|my|our|1)\s+)?(?:(?:bottle|box|bag|pack|packet|tube|jar|can|tin|roll|pair|carton|bar|stick|pouch|refill|container|tub)s?\s+of\s+)?/i

export function lastsCore(words: string): string {
  return words.trim().replace(/[?.!]+$/, "").replace(CONTAINER, "").trim()
}

/** A date value (YYYY-MM-DD read as local midnight, or ISO) in ms, or null. */
function when(v: unknown): number | null {
  if (v == null || v === "") return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime()
  const s = String(v)
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const t = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : new Date(s).getTime()
  return Number.isNaN(t) ? null : t
}

const fmt = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
const days = (ms: number) => Math.max(0, Math.round(ms / DAY))
const span = (d: number) => (d >= 60 ? `${d} days (about ${(d / 30.44).toFixed(1)} months)` : `${d} day${d === 1 ? "" : "s"}`)

export function listDefs(w: World, l: List): AttributeDefinition[] {
  return [...(l.itemAttributes ?? []), ...w.types.filter((t) => String(t.id) === String(l.itemTypeId) || (l.itemTypeIds ?? []).map(String).includes(String(t.id))).flatMap((t) => t.attributes ?? [])]
}

/** Lists that track how long things last. */
export const lastingLists = (w: World) => w.lists.filter((l) => l.lasts?.endAttributeId)

/** Items with that name on a list that tracks lasting. Both ways: "shampoo" finds "Shampoo (Aveda)". */
export function lastingItems(w: World, words: string): { task: Task; list: List }[] {
  const core = lastsCore(words)
  if (!core) return []
  const lists = lastingLists(w)
  const out: { task: Task; list: List }[] = []
  for (const t of w.tasks) {
    const title = itemTitle(t) ?? ""
    if (!title.trim() || t.stepOf) continue
    const list = lists.find((l) => (t.lists ?? []).includes(l.id))
    if (!list) continue
    if (normalizeTitle(title) === normalizeTitle(core) || fitsMustHave(title, core) || fitsMustHave(core, title)) out.push({ task: t, list })
  }
  return out
}

type Mark = { at: number; kind: "start" | "end"; title: string }

export function lasts(w: World, c: Extract<ToolCall, { tool: "lasts" }>, now: Date): ToolResult {
  const core = lastsCore(c.words)
  if (!lastingLists(w).length) return { kind: "answer", text: `No list tracks how long things last yet. On a list, tell me: "let me mark that it ran out", and I will start keeping the days.` }
  const found = lastingItems(w, c.words)
  if (!found.length) return { kind: "answer", text: `I have nothing called "${core}" on a list that tracks how long things last.` }
  const trace: string[] = [`"${core}": ${found.length} matching item${found.length === 1 ? "" : "s"} (${[...new Set(found.map((f) => titleOf(f.task)))].slice(0, 5).join(", ")}).`]
  const marks: Mark[] = []
  for (const { task, list } of found) {
    const cfg = list.lasts!
    const starts = cfg.startAttributeId ? attributeHistory(task, cfg.startAttributeId).map((e) => when(e.value)) : []
    if (!starts.some((x) => x != null) && task.completedDate) starts.push(when(task.completedDate))
    const ends = attributeHistory(task, cfg.endAttributeId).map((e) => when(e.value))
    for (const at of new Set(starts.filter((x): x is number => x != null))) marks.push({ at, kind: "start", title: titleOf(task) })
    for (const at of new Set(ends.filter((x): x is number => x != null))) marks.push({ at, kind: "end", title: titleOf(task) })
  }
  // Starts before ends on the same day, so a same-day buy and run-out still pairs.
  marks.sort((a, b) => a.at - b.at || (a.kind === "start" ? -1 : 1))
  const open: Mark[] = []
  const pairs: { from: number; to: number }[] = []
  let orphanEnds = 0
  for (const m of marks) {
    if (m.kind === "start") open.push(m)
    else {
      const s = open.shift()
      if (s) pairs.push({ from: s.at, to: m.at })
      else orphanEnds++
    }
  }
  trace.push(`${marks.filter((m) => m.kind === "start").length} start dates, ${marks.filter((m) => m.kind === "end").length} end dates; paired oldest first: ${pairs.length} pair${pairs.length === 1 ? "" : "s"}.`)
  const rows = pairs.map((p) => `${fmt(p.from)} → ${fmt(p.to)}: ${span(days(p.to - p.from))}`)
  if (!pairs.length) {
    const startedAt = open[0]?.at
    return {
      kind: "answer",
      trace,
      text: startedAt
        ? `I can't tell yet: "${core}" started ${fmt(startedAt)} and has not run out since. When it does, mark it and I will have a first number.`
        : `I have no start dates for "${core}" yet. Check it off (and fill the date) when you get one.`,
    }
  }
  const avg = pairs.reduce((n, p) => n + (p.to - p.from), 0) / pairs.length
  const text = [`${pairs.length === 1 ? "Once so far" : `Over ${pairs.length} times`}, ${core} lasted ${pairs.length === 1 ? "" : "on average "}${span(days(avg))}.`]
  if (pairs.length > 1) {
    const ds = pairs.map((p) => days(p.to - p.from))
    text.push(`Shortest ${span(Math.min(...ds))}, longest ${span(Math.max(...ds))}.`)
  }
  const cur = open[open.length - 1]
  if (cur) {
    // Whole days on the calendar, so a daylight-saving hour does not move the day.
    const d = new Date(cur.at)
    d.setDate(d.getDate() + days(avg))
    const due = d.getTime()
    text.push(`The current one started ${fmt(cur.at)}; at that pace it runs out around ${fmt(due)}${due < now.getTime() ? " (that day has passed)" : ""}.`)
  }
  if (orphanEnds) text.push(`${orphanEnds} "ran out" day${orphanEnds === 1 ? " has" : "s have"} no start before it, so ${orphanEnds === 1 ? "it is" : "they are"} left out.`)
  return { kind: "answer", text: text.join(" "), rows, trace }
}

/** "Shampoo ran out" / "shampoo ran out yesterday" / "… on 2026-12-01": the day, or null when the words are not a day. */
export function eventDay(words: string | undefined, now: Date): string | null {
  const w = (words ?? "").trim().toLowerCase().replace(/^on\s+/, "")
  if (!w || w === "today") return dayKey(now)
  if (w === "yesterday") return dayKey(new Date(now.getTime() - DAY))
  const n = /^(\d+)\s+days?\s+ago$/.exec(w)
  if (n) return dayKey(new Date(now.getTime() - Number(n[1]) * DAY))
  const t = when(w) ?? when(`${w} ${now.getFullYear()}`)
  return t == null ? null : dayKey(new Date(t))
}

export function logEvent(w: World, c: Extract<ToolCall, { tool: "log-event" }>, now: Date): ToolResult {
  const task = w.tasks.find((t) => t.id === c.itemId)
  if (!task) return { kind: "error", text: "That item is gone." }
  const list = w.lists.find((l) => (task.lists ?? []).includes(l.id) && l.lasts?.endAttributeId === c.attributeId)
  const def = list ? listDefs(w, list).find((d) => d.id === c.attributeId) : undefined
  if (!list || !def) return { kind: "error", text: "That item is not on a list that tracks this." }
  const was = task.attributes?.[c.attributeId]
  if (was === c.date) return { kind: "answer", text: `"${titleOf(task)}" already says ${def.name} ${c.date}.` }
  const next = withAttributeLog(task, { ...task, attributes: { ...(task.attributes ?? {}), [c.attributeId]: c.date } }, w.lists, now)
  const plan: Plan = {
    tool: "log-event",
    title: `${titleOf(task)}: ${def.name} ${c.date}`,
    summary: [`"${titleOf(task)}" gets ${def.name} = ${c.date}. ${was ? `The earlier day (${String(was)}) stays in its log.` : "It is the first one logged."}`],
    impacts: [{ count: 1, label: `item gets ${def.name}` }],
    samples: [titleOf(task)],
    warnings: [],
    oneTime: true,
    changes: [{ id: task.id, title: titleOf(task), patch: { attributes: { [c.attributeId]: c.date }, attributeLog: next.attributeLog }, before: { attributes: { [c.attributeId]: was ?? null }, attributeLog: task.attributeLog ?? null }, note: `${def.name} → ${c.date}` }],
    setupAttrIds: [c.attributeId],
    total: 1,
    signature: JSON.stringify({ i: task.id, a: c.attributeId, d: c.date }),
  }
  return { kind: "plan", plan }
}
