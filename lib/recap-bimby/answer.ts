/**
 * lib/recap-bimby/answer.ts — A question about the open recap, answered from its own rows
 *
 * While a recap is open, "how much did I sleep and when", "where all did I go and when", "how much
 * screen time", "what did I eat", "did I do skincare", "what did I say about rent" and the like are
 * answered in code from the day already said back. Nothing is filed, no model is asked. A line that
 * is a correction (a ref, a habit change, a new block) is left to `read.ts`; a line about another day
 * or a week/month/year is left to the lanes after the recap. Pure.
 */

import { clock, coveredMinutes, duration } from "@/lib/day-log-bimby/gather"
import type { Evidence } from "@/lib/day-log-bimby/types"
import { habitScore, readTimes } from "./read"
import { dayWords, screenBlockLines, summaryLines } from "./render"
import type { Recap, RecapHabit, RecapStop, RecapTodo } from "./types"

export type RecapQuestionKind = "sleep" | "places" | "activity" | "screen" | "food" | "habits" | "todos" | "people" | "body" | "mood" | "company" | "docs" | "plans" | "said" | "tracking" | "summary"

export interface RecapAnswer {
  kind: RecapQuestionKind
  text: string
}

const of = (ev: readonly Evidence[], ...sources: Evidence["source"][]) => ev.filter((e) => sources.includes(e.source))
const head = (e: Evidence) => e.what.split(" · ")[0]!.trim()
const len = (e: Evidence) => (e.startMin !== null && e.endMin !== undefined ? Math.max(0, e.endMin - e.startMin) : 0)
const span = (e: Evidence) => (e.startMin === null ? "" : e.endMin !== undefined ? `${clock(e.startMin)}–${clock(e.endMin)}` : clock(e.startMin))
const stopSpan = (s: RecapStop) => (s.endMin !== undefined && s.endMin > s.startMin ? `${clock(s.startMin)}–${clock(s.endMin)}` : clock(s.startMin))
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t)
const dayName = (r: Recap, now: Date) => dayWords(r.date, now).replace(/^(?:Today|Yesterday), /, "")
const noDay = (what: string, r: Recap, now: Date) => `No ${what} was recorded for ${dayName(r, now)}.`
const habitState = (h: RecapHabit) => (h.met ? "done" : h.missed ? "missed" : "not done")
const habitAmount = (h: RecapHabit) =>
  h.kind === "goal" && h.value !== undefined ? ` ${h.value}${h.goal ? `/${h.goal}` : ""}${h.unit ? ` ${h.unit}` : ""}` : h.kind === "text" && h.text ? ` “${h.text}”` : ""
/** A habit named in a question: any word of its name four letters or longer, or the full name (typos too). */
const habitNamed = (h: RecapHabit, text: string): boolean => {
  const said = new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? [])
  const nameWords = h.name.toLowerCase().match(/[a-z]{4,}/g) ?? []
  return nameWords.some((w) => said.has(w)) || habitScore(h.name, text) >= 0.8
}

const todoState = (t: RecapTodo) =>
  t.done
    ? `finished${t.doneAt ? ` at ${clock(new Date(t.doneAt).getHours() * 60 + new Date(t.doneAt).getMinutes())}` : ""}`
    : "open"
const refsText = (list: number[]) => {
  const unique = [...new Set(list)].sort((a, b) => a - b)
  const shown = unique.slice(0, 14).map((n) => `E${n}`)
  return `${shown.join(" ")}${unique.length > 14 ? ` +${unique.length - 14}` : ""}`
}
const foodName = (e: Evidence): string => {
  const parts = e.what.split(" · ").filter((p) => !/^\d+\s*kcal$/i.test(p))
  return e.source === "intake" ? parts.slice(1).join(" · ") || e.what : parts.length > 1 ? parts.slice(1).join(" · ") : parts[0]!
}

const QUESTION =
  /\?|\b(?:how many|how much|how long|how often|what did|what was|what were|what's|whats|when did|when was|when is|where did|where was|where is|who did|who was|who is|which|did i|did we|was i|were we|have i|has it|is there|are there)\b|^\s*(?:also\s+|and\s+|so\s+|but\s+)?(?:how|what|when|where|who|which|did|do|does|was|were|is|are)\b/i
const WINDOW = /\b(?:this|last|next)\s+(?:week|month|year)\b|\b(?:week|month|year|all\s+time|last\s+\d+\s+days?)\b/i
/** Questions the nutrient and place-history lanes answer better than one day's rows. */
const OTHER_LANE = /\b(?:sodium|caffeine|protein|nutrient|nutrients|vitamin|fiber|sugar|carbs?|cholesterol|potassium|calcium|iron|magnesium|calories|kcal|water)\b|\b(?:last\s+(?:time|go|went|visit)|ever|usually|average|on\s+average|history)\b/i

/** Which part of the open day the line asks about, or null when it is not a question about that day. */
export function readRecapQuestion(text: string): RecapQuestionKind | null {
  const t = text.trim()
  if (!t || t.length > 300 || WINDOW.test(t) || OTHER_LANE.test(t) || !QUESTION.test(t)) return null
  if (/\b(?:sleep|slept|sleeping|nap|wake|woke|woken|bedtime|bed|all-nighter)\b/i.test(t)) return "sleep"
  if (/\b(?:gym|workout|work out|exercise|walk|walked|run|ran|hike|hiked|yoga)\b/i.test(t)) return "activity"
  if (/\b(?:where\s+(?:all\s+)?(?:did|was|were|have|has)\s+(?:i|we)\s+(?:go|going|gone|went|travel|drive|drove|stay|stayed|be|been)|where\s+(?:all\s+)?(?:was|were)\s+(?:i|we)|where\s+(?:all\s+)?have\s+(?:i|we)\s+been|what\s+places|which\s+places)\b/i.test(t)) return "places"
  if (/\bwho\s+(?:was|were|did)\s+(?:i|we)\s+(?:with|hang|hanging)\b|\bwith\s+who\b/i.test(t)) return "company"
  if (/\bwho\s+(?:all\s+)?(?:did|have|has|was|were)\s+(?:i|we)\b.*\b(?:text|texted|call|called|talk|talked|speak|spoke|message|messaged|with|see|saw|hang|hanging)\b/i.test(t)) return "people"
  if (/\b(?:screen\s*time|screens?|computer|mac|apps?)\b|\b(?:on\s+(?:my|the)\s+phone|phone\s+(?:screen|time|use)|use\s+(?:my|the)\s+phone)\b/i.test(t)) return "screen"
  if (/\b(?:eat|ate|eaten|eating|food|meal|snack|drank|drink|drunk|intake|calorie|calories|kcal|sodium|caffeine|water|protein)\b/i.test(t)) return "food"
  if (/\b(?:said|say|saying|told|tell|mention|mentioned|logged|log)\b/i.test(t)) return "said"
  if (/\b(?:habit|habits|skincare|brush|meditat|stretch|puzzle|dance|journal|practice|read|reading|clean)\b/i.test(t)) return "habits"
  if (/\b(?:to\s*-?\s*do|todos?|task|tasks|errand|finish|finished)\b/i.test(t)) return "todos"
  if (/\b(?:steps|apple\s*health|health|heart(?:\s*rate)?|flights|distance|active\s*calories)\b/i.test(t)) return "body"
  if (/\b(?:mood|feel|felt|feeling|anxious|happy|sad|tired|stressed)\b/i.test(t)) return "mood"
  if (/\b(?:doc|docs|document|documents|write|wrote|writing)\b/i.test(t)) return "docs"
  if (/\b(?:plan|plans|planned|calendar|event|events|schedule)\b/i.test(t)) return "plans"
  if (/\b(?:track|tracks|tracked|tracking|other tracking)\b/i.test(t)) return "tracking"
  if (/\b(?:what did i (?:do|work|walk|run|cook|clean|shower)|what was i doing|did i (?:work|worked|clean|cleaned|cook|cooked|shower|showered)|was i working|how long did i (?:work|clean|cook|shower)|activity|activities)\b/i.test(t)) return "activity"
  if (/\b(?:summary|summarize|overview|rundown|recap|at a glance|how was my day)\b/i.test(t)) return "summary"
  return null
}

// ------------------------------------------------------------------ the parts

function sleepAnswer(r: Recap, now: Date): string {
  const rows = of(r.evidence, "sleep")
  const lines = [`■ SLEEP · ${dayName(r, now)}`]
  if (!rows.length) {
    lines.push("No sleep row was recorded, so I can't say when you fell asleep or how long you slept.")
    const words = r.evidence.filter((e) => e.ownWords && /\b(?:woke|wake|woken|slept|sleep|bed|nap)\b/i.test(e.ownWords)).slice(-2)
    for (const e of words) if (e.startMin !== null) lines.push(`Your own words at ${clock(e.startMin)}: “${cut(e.ownWords!, 120)}” [E${e.n}].`)
    if (!words.length) lines.push("Nothing you said on this day mentions sleep either.")
    return lines.join("\n")
  }
  for (const e of rows) {
    const when = e.startMin === null ? "time unknown" : clock(e.startMin)
    lines.push(`· ${when} ${e.what}${e.ownWords ? ` — “${cut(e.ownWords, 100)}”` : ""} [E${e.n}]`)
  }
  const woke = rows.find((e) => e.what.startsWith("Woke"))
  const slept = /after\s+(\d+\s*h(?:\s*\d+\s*min)?)/i.exec(woke?.what ?? "")?.[1]
  if (slept) lines.push(`You slept ${slept}.`)
  return lines.join("\n")
}

function placesAnswer(r: Recap, now: Date): string {
  const p = r.places
  const lines = [`■ PLACES · ${dayName(r, now)}`]
  if (!p || !p.stops.length) {
    const rows = of(r.evidence, "place")
    if (!rows.length) return `${lines[0]}\n${noDay("place", r, now)}`
    for (const e of rows.slice(0, 12)) lines.push(`· ${span(e)} ${e.what} [E${e.n}]`)
    if (rows.length > 12) lines.push(`+${rows.length - 12} more in the recap.`)
    return lines.join("\n")
  }
  const nameOf = (key?: string) => (key ? p.places[key]?.name || key : "")
  const stays = p.stops.filter((s) => s.kind === "stay")
  const legs = p.stops.filter((s) => s.kind === "leg")
  const keys = [...new Set(stays.map((s) => s.key))]
  for (const key of keys) {
    const there = stays.filter((s) => s.key === key)
    const mins = there.reduce((n, s) => n + Math.max(0, (s.endMin ?? s.startMin) - s.startMin), 0)
    lines.push(`· ${nameOf(key)} ${there.map(stopSpan).join(", ")}${mins ? ` (${duration(mins)})` : ""}`)
  }
  if (legs.length) {
    lines.push("In transit:")
    for (const s of legs) {
      const route = s.from || s.to ? `${nameOf(s.from) || "?"} → ${nameOf(s.to) || "?"}` : (s.said ?? "").split(" · ").slice(-1)[0] || ""
      lines.push(`· ${stopSpan(s)} ${route}`)
    }
  }
  lines.push(`Refs: ${refsText(p.stops.flatMap((s) => s.refs))}`)
  if (p.pings.length) lines.push(`${p.pings.length} phone ping${p.pings.length === 1 ? "" : "s"} left out.`)
  return lines.join("\n")
}

function activityAnswer(r: Recap, text: string, now: Date): string {
  const rows = of(r.evidence, "activity").filter((e) => e.startMin !== null && !e.what.startsWith("Text log"))
  const thoughts = of(r.evidence, "activity").filter((e) => e.what.startsWith("Text log"))
  const times = readTimes(text)
  let picked = rows
  let window = ""
  if (times?.startMin !== undefined) {
    const from = times.startMin
    const to = times.endMin ?? from + 1
    picked = rows.filter((e) => e.startMin! < to && (e.endMin ?? e.startMin! + 1) > from)
    window = times.endMin !== undefined ? `${clock(from)}–${clock(to)}` : `around ${clock(from)}`
  }
  const lines = [`■ ACTIVITY · ${dayName(r, now)}${window ? ` · ${window}` : ""}`]
  if (!picked.length) lines.push(window ? `No Activity block covers ${window}.` : "No timed Activity block was recorded.")
  const shown = picked.length ? picked : rows
  for (const e of shown.slice(0, 12)) lines.push(`· ${span(e)} ${e.what}${len(e) ? ` (${duration(len(e))})` : ""} [E${e.n}]`)
  if (shown.length > 12) lines.push(`+${shown.length - 12} more in the recap.`)
  if (rows.length) lines.push(`Tracked ${duration(coveredMinutes(r.evidence, ["activity"]))} in all.`)
  if (thoughts.length) {
    lines.push(`${thoughts.length} text-log thought${thoughts.length === 1 ? "" : "s"} (not activity):`)
    for (const e of thoughts.slice(-6)) lines.push(`· ${clock(e.startMin!)} ${cut(e.what.replace(/^Text log · /, ""), 110)} [E${e.n}]`)
    if (thoughts.length > 6) lines.push(`+${thoughts.length - 6} more in the recap.`)
  }
  return lines.join("\n")
}

function screenAnswer(r: Recap, text: string, now: Date): string {
  const phoneOnly = /\b(?:phone|iphone)\b/i.test(text) && !/\b(?:computer|mac|macbook)\b/i.test(text)
  const macOnly = /\b(?:computer|mac|macbook)\b/i.test(text) && !/\b(?:phone|iphone)\b/i.test(text)
  const sources: ("screen-mac" | "screen-phone")[] = phoneOnly ? ["screen-phone"] : macOnly ? ["screen-mac"] : ["screen-mac", "screen-phone"]
  const lines = [`■ SCREEN TIME · ${dayName(r, now)}`]
  for (const source of sources) {
    const label = source === "screen-mac" ? "Computer" : "Phone"
    const body = screenBlockLines(r.evidence, source)
    if (!body.length) lines.push(`${label}: none recorded.`)
    else lines.push(`${label}:`, ...body.map((line) => `  ${line}`))
  }
  return lines.join("\n")
}

function foodAnswer(r: Recap, text: string, now: Date): string {
  const all = of(r.evidence, "food", "intake")
  const words = keyWords(text)
  const named = words.length ? all.filter((e) => words.some((w) => e.what.toLowerCase().includes(w))) : []
  const rows = named.length ? named : all
  const lines = [`■ FOOD AND INTAKE · ${dayName(r, now)}`]
  if (!rows.length) lines.push(named.length ? `Nothing on this day matches “${words.join(" ")}”.` : noDay("food or intake", r, now))
  else {
    for (const e of rows.slice(0, 12)) lines.push(`· ${e.startMin !== null ? clock(e.startMin) : "—"} ${foodName(e)}${e.kcal ? ` (${Math.round(e.kcal)} kcal)` : ""} [E${e.n}]`)
    if (rows.length > 12) lines.push(`+${rows.length - 12} more in the recap.`)
    const kcal = rows.reduce((n, e) => n + (e.kcal ?? 0), 0)
    if (kcal) lines.push(`${Math.round(kcal)} kcal${named.length ? " in those" : " in all"}.`)
  }
  if (/\bwater\b/i.test(text)) {
    const h = r.habits.find((habit) => /water/i.test(habit.name))
    if (h) lines.push(`Habit “${h.name}”: ${habitState(h)} [${h.ref}].`)
  }
  return lines.join("\n")
}

function habitsAnswer(r: Recap, text: string, now: Date): string {
  const lines = [`■ HABITS · ${dayName(r, now)}`]
  if (!r.habits.length) return `${lines[0]}\nNo daily habits are set.`
  const named = r.habits.find((h) => habitNamed(h, text))
  if (named) {
    lines.push(`${named.ref} ${named.name}: ${habitState(named)}${habitAmount(named)}${named.reason ? ` (why: ${named.reason})` : ""}.`)
    return lines.join("\n")
  }
  const done = r.habits.filter((h) => h.met)
  lines.push(`${done.length} of ${r.habits.length} done${done.length ? ` · ${done.slice(0, 4).map((h) => h.name).join(", ")}` : ""}.`)
  const wantsMissed = /\b(?:miss|missed|not done|left|remaining|skipped|which)\b/i.test(text)
  const wantsDone = /\b(?:did|done|complete|completed|finish)\b/i.test(text) && !wantsMissed
  const list = wantsMissed ? r.habits.filter((h) => !h.met) : wantsDone ? done : r.habits
  for (const h of list.slice(0, 20)) lines.push(`· ${h.ref} ${habitState(h)}${habitAmount(h)}: ${h.name}`)
  if (list.length > 20) lines.push(`+${list.length - 20} more in the recap.`)
  if (!list.length) lines.push(wantsMissed ? "None were missed." : "None were done.")
  return lines.join("\n")
}

function todosAnswer(r: Recap, text: string, now: Date): string {
  const lines = [`■ TO DO · ${dayName(r, now)}`]
  if (!r.todos.length) return `${lines[0]}\nNothing was planned for this day, due on it, or finished on it.`
  const scored = r.todos.map((t) => ({ t, score: habitScore(t.title, text) })).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score)
  const named = scored[0]?.t
  if (named) {
    lines.push(`${named.ref} ${named.title}: ${todoState(named)}${named.why === "deadline" ? " (due this day)" : named.why === "scheduled" ? " (planned for this day)" : ""}.`)
    return lines.join("\n")
  }
  for (const t of r.todos) lines.push(`· ${t.ref} ${todoState(t)}: ${t.title}${t.why === "deadline" ? " (due this day)" : t.why === "scheduled" ? " (planned for this day)" : ""}`)
  return lines.join("\n")
}

function peopleAnswer(r: Recap, text: string, now: Date): string {
  const onlyText = /\btext/i.test(text) && !/\bcall/i.test(text)
  const onlyCall = /\bcall/i.test(text) && !/\btext/i.test(text)
  const rows = of(r.evidence, "text", "call").filter((e) => (onlyText ? e.source === "text" : onlyCall ? e.source === "call" : true))
  const lines = [`■ CALLS AND TEXTS · ${dayName(r, now)}`]
  if (!rows.length) return `${lines[0]}\nNo ${onlyCall ? "call" : onlyText ? "text" : "call or text"} was recorded.`
  const by = new Map<string, { in: number; out: number; calls: number; callMin: number }>()
  for (const e of rows) {
    const who = e.person ?? "a service"
    const p = by.get(who) ?? { in: 0, out: 0, calls: 0, callMin: 0 }
    if (e.source === "call") {
      p.calls++
      p.callMin += len(e)
    } else if (e.dir === "out") p.out++
    else p.in++
    by.set(who, p)
  }
  const words = keyWords(text).filter((w) => !/^(?:call|calls|text|texts|who|did|tell|said|talk|talked|message|messages|people|person)$/.test(w))
  const named = [...by].filter(([who]) => words.length && words.some((w) => who.toLowerCase().includes(w)))
  const shown = named.length ? named : [...by].sort((a, b) => b[1].in + b[1].out + b[1].calls - (a[1].in + a[1].out + a[1].calls))
  for (const [who, p] of shown.slice(0, 12)) {
    const bits = [p.out ? `${p.out} sent` : "", p.in ? `${p.in} received` : "", p.calls ? `${p.calls} call${p.calls === 1 ? "" : "s"}${p.callMin ? ` (${duration(p.callMin)})` : ""}` : ""].filter(Boolean)
    lines.push(`· ${who}: ${bits.join(", ")}`)
  }
  if (shown.length > 12) lines.push(`+${shown.length - 12} more in the recap.`)
  return lines.join("\n")
}

function bodyAnswer(r: Recap, now: Date): string {
  const health = of(r.evidence, "health")[0]
  return `■ BODY · ${dayName(r, now)}\n${health ? health.what : "No Apple Health row was recorded."}`
}

function moodAnswer(r: Recap, now: Date): string {
  const moods = of(r.evidence, "mood")
  const lines = [`■ MOOD · ${dayName(r, now)}`]
  if (!moods.length) return `${lines[0]}\nNo mood was recorded.`
  for (const e of moods) lines.push(`· ${span(e)} ${e.what}${e.ownWords ? ` — “${cut(e.ownWords, 100)}”` : ""} [E${e.n}]`)
  return lines.join("\n")
}

function companyAnswer(r: Recap, now: Date): string {
  const company = of(r.evidence, "company")
  const lines = [`■ COMPANY · ${dayName(r, now)}`]
  if (!company.length) return `${lines[0]}\nNo company was recorded.`
  for (const e of company) lines.push(`· ${span(e)} ${e.person ?? head(e)}${e.ownWords ? ` — “${cut(e.ownWords, 100)}”` : ""} [E${e.n}]`)
  return lines.join("\n")
}

function docsAnswer(r: Recap, now: Date): string {
  const docs = of(r.evidence, "doc")
  const lines = [`■ DOCS · ${dayName(r, now)}`]
  if (!docs.length) return `${lines[0]}\nNo doc was started or edited.`
  for (const e of docs) lines.push(`· ${span(e)} ${e.what} [E${e.n}]`)
  return lines.join("\n")
}

function plansAnswer(r: Recap, now: Date): string {
  const plans = of(r.evidence, "plan")
  const events = of(r.evidence, "event")
  const lines = [`■ PLANS AND CALENDAR · ${dayName(r, now)}`]
  if (!plans.length && !events.length) return `${lines[0]}\nNo plan or calendar event was recorded.`
  for (const e of plans) lines.push(`· ${span(e)} ${e.what} [E${e.n}]`)
  for (const e of events) lines.push(`· ${span(e)} ${e.what} [E${e.n}]`)
  return lines.join("\n")
}

function saidAnswer(r: Recap, text: string, now: Date): string {
  const all = [...of(r.evidence, "bim", "telegram", "log", "day-note"), ...of(r.evidence, "activity").filter((e) => e.what.startsWith("Text log"))]
  const words = keyWords(text).filter((w) => !/^(?:said|say|saying|told|tell|mention|mentioned|logged|log|about|what|did|day|today)$/.test(w))
  const named = words.length ? all.filter((e) => words.some((w) => (e.ownWords ?? e.what).toLowerCase().includes(w))) : []
  const rows = named.length ? named : all
  const lines = [`■ SAID AND LOGGED · ${dayName(r, now)}`]
  if (!rows.length) lines.push(noDay("BIM, Telegram or log line", r, now))
  else {
    for (const e of rows.slice(-12)) {
      const when = e.startMin === null ? "—" : clock(e.startMin)
      lines.push(`· ${when} ${cut(e.ownWords ?? e.what.replace(/^Text log · /, ""), 140)} [E${e.n}]`)
    }
    if (rows.length > 12) lines.push(`+${rows.length - 12} earlier in the recap.`)
  }
  return lines.join("\n")
}

function trackingAnswer(r: Recap, now: Date): string {
  const rows = of(r.evidence, "tracking")
  const lines = [`■ OTHER TRACKING · ${dayName(r, now)}`]
  if (!rows.length) return `${lines[0]}\nNo other tracking view had a row.`
  for (const e of rows.slice(0, 20)) lines.push(`· ${span(e)} ${e.what} [E${e.n}]`)
  if (rows.length > 20) lines.push(`+${rows.length - 20} more in the recap.`)
  return lines.join("\n")
}

function summaryAnswer(r: Recap, now: Date): string {
  return [`■ SUMMARY · ${dayName(r, now)}`, ...summaryLines(r).map((line) => `· ${line}`)].join("\n")
}

const STOP = new Set("a an the i i'm im my me was were is it its it's that this to at on in of for and or but with from by did do done had have has not no also actually just really then some any about today yesterday".split(" "))
function keyWords(text: string): string[] {
  return [...new Set((text.toLowerCase().replace(/[’']/g, "").match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)))]
}

/** A question about the open day, answered from the recap. Null leaves it to the correction reader or the next lane. */
export function answerRecapQuestion(r: Recap, text: string, now = new Date()): RecapAnswer | null {
  const kind = readRecapQuestion(text)
  if (!kind) return null
  switch (kind) {
    case "sleep":
      return { kind, text: sleepAnswer(r, now) }
    case "places":
      return { kind, text: placesAnswer(r, now) }
    case "activity": {
      // "Did I exercise?" is the habit's yes/no; "what did I do for work?" is the day's blocks.
      const asksDone = /^\s*(?:also\s+|and\s+)?(?:did|have|has|was|were|is|are)\s+(?:i|we)\b/i.test(text) || /\bhabits?\b/i.test(text)
      const habit = asksDone ? r.habits.find((h) => habitNamed(h, text)) : undefined
      if (habit) return { kind: "habits", text: habitsAnswer(r, text, now) }
      return { kind, text: activityAnswer(r, text, now) }
    }
    case "screen":
      return { kind, text: screenAnswer(r, text, now) }
    case "food":
      return { kind, text: foodAnswer(r, text, now) }
    case "habits": {
      if (!r.habits.some((h) => habitNamed(h, text)) && /\b(?:work out|workout|exercise|walk|run|gym|clean|cook|shower)\b/i.test(text)) return { kind: "activity", text: activityAnswer(r, text, now) }
      return { kind, text: habitsAnswer(r, text, now) }
    }
    case "todos":
      return { kind, text: todosAnswer(r, text, now) }
    case "people":
      return { kind, text: peopleAnswer(r, text, now) }
    case "body":
      return { kind, text: bodyAnswer(r, now) }
    case "mood":
      return { kind, text: moodAnswer(r, now) }
    case "company":
      return { kind, text: companyAnswer(r, now) }
    case "docs":
      return { kind, text: docsAnswer(r, now) }
    case "plans":
      return { kind, text: plansAnswer(r, now) }
    case "said":
      return { kind, text: saidAnswer(r, text, now) }
    case "tracking":
      return { kind, text: trackingAnswer(r, now) }
    case "summary":
      return { kind, text: summaryAnswer(r, now) }
  }
}

