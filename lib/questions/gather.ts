/**
 * lib/questions/gather.ts — The runner: a plan gathers evidence from claims, open loops, the Stream and Threads (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §13 step 2. Rows are handed in (`QuestionWorld`), so the same world gives the same
 * evidence in tests and in chat. Each evidence line keeps its order (`said`, `counted`, `inferred`) and the rows or
 * items it stands on. Machine rows are never evidence (law 11). Absence is said only for days a source was live
 * (law 12): a falling-contact line needs texts on in the recent half. `looked` says what was read, so an empty
 * answer can say what it looked at.
 */

import type { PlanThread, QuestionPlan } from "@/lib/graph/question-plan"
import type { OpenLoop } from "@/lib/open-loops/loops"
import { claimHolds, claimStrength, dayOf, meCircle, meRoot, type SelfClaim } from "@/lib/modas/claim"
import { FACES, type Face } from "@/lib/modas/claim-type"
import { passesFace } from "@/lib/modas/sources"
import type { SourceBeat, StreamRow, StreamSource } from "@/lib/stream/stream"
import { contentWords, overlap, stem, touches } from "@/lib/correct/words"

const DAY_MS = 86_400_000

/** An Item as the runner needs it: projects, people, inventory rows. */
export interface ThreadItem {
  id: string
  title: string
  type?: string
  lists?: readonly string[]
  completed?: boolean
}

export interface QuestionWorld {
  claims: readonly SelfClaim[]
  loops: readonly OpenLoop[]
  /** Stream rows in the plan's window (or longer; the runner cuts to the window). */
  rows: readonly StreamRow[]
  items: readonly ThreadItem[]
  /** Item types that are projects (Operations and computer projects). */
  projectTypes: readonly string[]
  /** Item type of a person. */
  personType: string
  /** The Inventory list's id: an item on it is owned. */
  inventoryListId?: string
  /** Source heartbeat over the window, for law 12. */
  beats?: readonly SourceBeat[]
}

export type EvidenceOrder = "said" | "counted" | "inferred"

export interface EvidenceLine {
  /** `e1`, `e2`, … in order, the id a phrasing sentence cites. */
  id: string
  /** The heading it is grouped under in the code answer. */
  group: string
  order: EvidenceOrder
  text: string
  /** Stream addresses and item ids it stands on. */
  cites: string[]
  /** The claim it reads, for Right / Wrong. */
  claimId?: string
}

export interface Gathered {
  plan: QuestionPlan
  lines: EvidenceLine[]
  /** What was read: "9 wants and likes claims", "40 inventory items". */
  looked: string[]
  /** What was left out and why: "Film camera: owned (Inventory)". */
  leftOut: string[]
  /** Me's the answer leans on, for the blind-map lean note. */
  leansOn: string[]
  /** Stream sources it read, for the blind-map gap note. */
  sources: StreamSource[]
  /** Things it could not cover, said plainly ("texts were off on most recent days"). */
  notCovered: string[]
}

const plural = (n: number, w: string, many = `${w}s`) => `${n} ${n === 1 ? w : many}`
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })

/** Words that say wanting or liking, not the thing: "Wants a film camera" → film, camera. */
/** Stemmed, as `contentWords` returns them: "times" comes back as "tim". */
const WANT_WORDS = new Set(["want", "wants", "wanted", "like", "likes", "liked", "love", "loves", "loved", "wish", "need", "needs", "buy", "get", "really", "always", "time", "times"].map(stem))
export function thingWords(text: string): string[] {
  return contentWords(text).filter((w) => !WANT_WORDS.has(w) && !/^\d+$/.test(w))
}

/** A thing named by both: two thirds of the smaller side's words. */
export function sameThing(a: string, b: string): boolean {
  const wa = thingWords(a)
  const wb = thingWords(b)
  if (!wa.length || !wb.length) return false
  return wa.length <= wb.length ? touches(wa, b) : touches(wb, a)
}

function claimMatches(c: SelfClaim, plan: QuestionPlan, today: string): boolean {
  if (!claimHolds(c, today) || c.correction) return false
  if (plan.kind[0] === "none") return false
  if (plan.kind.length && !plan.kind.includes(c.kind)) return false
  // Faces are filters over sources (M1b). Unsaid needs strength, so it never passes here; `whole` matches nothing.
  if (plan.face.length && !plan.face.some((f) => (FACES as readonly string[]).includes(f) && passesFace(c, f as Face))) return false
  if (plan.me.length) {
    const ok = plan.me.some((m) => (m.includes(":") ? m.toLowerCase() === c.me.toLowerCase() : meRoot(c.me) === m))
    if (!ok) return false
  }
  if (plan.about && overlap(contentWords(plan.about), `${c.title} ${c.text}`) < 0.5) return false
  return true
}

function claimLine(c: SelfClaim, group: string): Omit<EvidenceLine, "id"> {
  const when = c.seenLast ? (c.seenFirst && c.seenFirst !== c.seenLast ? ` (${shortDay(c.seenFirst)} to ${shortDay(c.seenLast)})` : ` (${shortDay(c.seenLast)})`) : ""
  return { group, order: c.order, text: `${c.text}${when}`, cites: c.evidence.filter((l) => l.relation === "supported-by").map((l) => l.targetId), claimId: c.id }
}

function loopText(l: OpenLoop): string {
  const first = l.mentions[0]?.day
  const said = l.days > 1 ? `said on ${plural(l.days, "day")} since ${first ? shortDay(first) : "?"}` : first ? `said ${shortDay(first)}` : "said once"
  return `${l.what} (${said}${l.quiet >= 7 ? `, quiet ${plural(l.quiet, "day")}` : ""})`
}

const loopCites = (l: OpenLoop) => l.mentions.map((m) => m.address)

function loopsFor(plan: QuestionPlan, loops: readonly OpenLoop[]): OpenLoop[] {
  const closers = plan.threads.filter((t) => t.startsWith("loops:")).map((t) => t.slice(6))
  const any = plan.threads.includes("loops")
  if (!any && !closers.length) return []
  return loops.filter((l) => l.status === "open" && !l.soon && (any || closers.includes(l.closeBy)) && (!plan.about || overlap(contentWords(plan.about), l.what) >= 0.5))
}

const has = (plan: QuestionPlan, t: PlanThread) => plan.threads.includes(t)

/** Rows a person said or did: never machine rows. */
const human = (rows: readonly StreamRow[]) => rows.filter((r) => !r.machine)

function inWindow(rows: readonly StreamRow[], plan: QuestionPlan, now: Date): StreamRow[] {
  const from = dayOf(new Date(now.getTime() - plan.windowDays * DAY_MS))
  const today = dayOf(now)
  return human(rows).filter((r) => r.day >= from && r.day <= today)
}

// ── Predictors ─────────────────────────────────────────────────────────────

function gift(plan: QuestionPlan, w: QuestionWorld, now: Date, out: Builder): void {
  const today = dayOf(now)
  const claims = w.claims.filter((c) => claimMatches(c, plan, today))
  const owned = has(plan, "inventory") && w.inventoryListId ? w.items.filter((i) => i.lists?.includes(w.inventoryListId!) && !i.completed) : []
  const rows = inWindow(w.rows, plan, now)
  const bought = has(plan, "spend") ? rows.filter((r) => r.source === "spend") : []
  out.looked.push(`${plural(claims.length, "wants and likes claim")} on your money, things, values and aims`)
  if (has(plan, "inventory")) out.looked.push(`${plural(owned.length, "item")} on Inventory`)
  if (has(plan, "spend")) out.looked.push(`${plural(bought.length, "purchase")} in the last ${plan.windowDays} days`)
  out.sources.push("chat", ...(has(plan, "spend") ? (["spend"] as const) : []))
  const scored = claims.map((c) => ({ c, s: claimStrength(c, now) })).sort((a, b) => b.s - a.s || (b.c.seenLast ?? "").localeCompare(a.c.seenLast ?? ""))
  for (const { c } of scored) {
    const own = owned.find((i) => sameThing(i.title, c.text))
    if (own) {
      out.leftOut.push(`${c.title}: owned (Inventory, "${own.title}")`)
      continue
    }
    const buy = bought.find((r) => sameThing(c.text, r.text))
    if (buy) {
      out.leftOut.push(`${c.title}: bought ${shortDay(buy.day)} ("${buy.text}")`)
      continue
    }
    out.add({ ...claimLine(c, c.kind === "wants" ? "You said you want" : "You like"), cites: claimLine(c, "").cites })
    if (!out.leansOn.includes(meRoot(c.me) ?? "spiritual")) out.leansOn.push(meRoot(c.me) ?? "spiritual")
  }
  const loops = loopsFor(plan, w.loops).filter((l) => l.kind === "want" || l.closeBy === "buy")
  if (plan.threads.some((t) => t.startsWith("loops"))) out.looked.push(`${plural(loops.length, "open loop")} to buy`)
  for (const l of loops) {
    if (owned.some((i) => sameThing(i.title, l.what)) || out.lines.some((e) => sameThing(e.text, l.what))) continue
    out.add({ group: "Still open to buy", order: "said", text: loopText(l), cites: loopCites(l) })
  }
  if (!out.leansOn.length) out.leansOn.push("material", "spiritual")
}

/** Days with no touch before a project counts as gone quiet. */
export const QUIET_DAYS = 14

function staleThreads(plan: QuestionPlan, w: QuestionWorld, now: Date, out: Builder): void {
  const today = dayOf(now)
  const quietFrom = dayOf(new Date(now.getTime() - QUIET_DAYS * DAY_MS))
  const rows = inWindow(w.rows, plan, now)
  const projects = w.items.filter((i) => w.projectTypes.includes(i.type ?? "") && !i.completed && (!plan.about || overlap(contentWords(plan.about), i.title) >= 0.5))
  const loops = loopsFor(plan, w.loops)
  out.looked.push(`${plural(projects.length, "open project")}`, `${plural(rows.length, "Stream row")} over ${plan.windowDays} days`)
  if (loops.length || plan.threads.some((t) => t.startsWith("loops"))) out.looked.push(`${plural(loops.length, "open loop")}`)
  out.sources.push("chat", "activity", "block")
  const ranked: { p: ThreadItem; score: number; text: string; cites: string[] }[] = []
  for (const p of projects) {
    const words = contentWords(p.title)
    const touchesP = rows.filter((r) => r.itemIds?.includes(p.id) && (r.source === "activity" || r.source === "block" || r.source === "item"))
    const mentions = rows.filter((r) => (r.source === "chat" || r.source === "ingest") && !r.itemIds?.includes(p.id) && words.length && touches(words, r.text))
    const before = touchesP.filter((r) => r.day < quietFrom)
    const recent = touchesP.filter((r) => r.day >= quietFrom)
    const pLoops = loops.filter((l) => words.length && touches(words, l.what))
    if (recent.length) continue
    if (before.length + mentions.length + pLoops.length < 2) continue
    const last = [...before].sort((a, b) => b.day.localeCompare(a.day))[0]?.day
    const lastMention = [...mentions].sort((a, b) => b.day.localeCompare(a.day))[0]?.day
    const parts = [
      before.length ? `touched ${plural(before.length, "time")} until ${shortDay(last!)}, none in ${QUIET_DAYS} days` : `never touched in ${plan.windowDays} days`,
      mentions.length ? `named in ${plural(mentions.length, "line")}${lastMention ? `, last ${shortDay(lastMention)}` : ""}` : "",
      pLoops.length ? `${plural(pLoops.length, "open loop")}: ${pLoops.map((l) => l.what).join("; ")}` : "",
    ].filter(Boolean)
    ranked.push({ p, score: before.length + mentions.length * 0.5 + pLoops.length, text: `${p.title}: ${parts.join(", ")}`, cites: [p.id, ...before.slice(-3).map((r) => r.address), ...mentions.slice(-3).map((r) => r.address), ...pLoops.flatMap(loopCites)] })
  }
  ranked.sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title))
  for (const r of ranked.slice(0, 7)) out.add({ group: "Projects gone quiet, most used before first", order: "counted", text: r.text, cites: r.cites })
  const claims = w.claims.filter((c) => claimMatches(c, plan, today) && ranked.some((r) => touches(contentWords(r.p.title), c.text)))
  for (const c of claims.slice(0, 5)) out.add(claimLine(c, "What you said about them"))
  // Loops of yours that went quiet and name no project: still worth a look, said once.
  if (!ranked.length) {
    const quiet = loops.filter((l) => l.quiet >= QUIET_DAYS && l.days >= 2).slice(0, 5)
    for (const l of quiet) out.add({ group: "Said more than once, quiet since", order: "said", text: loopText(l), cites: loopCites(l) })
  }
  out.leansOn.push("material")
}

/** A person's name matches a row's other side or its words. */
function namesPerson(name: string, r: StreamRow): boolean {
  const n = name.trim().toLowerCase()
  if (!n) return false
  const first = n.split(/\s+/)[0]!
  const w = (r.with ?? "").trim().toLowerCase()
  if (w && (w === n || w === first || w.startsWith(`${n} `) || n.startsWith(`${w} `))) return true
  return false
}

function fallingContact(plan: QuestionPlan, w: QuestionWorld, now: Date, out: Builder): void {
  const today = dayOf(now)
  const rows = inWindow(w.rows, plan, now)
  const mid = dayOf(new Date(now.getTime() - (plan.windowDays / 2) * DAY_MS))
  const people = new Map<string, { name: string; id?: string }>()
  for (const i of w.items) if (i.type === w.personType && !i.completed) people.set(i.title.trim().toLowerCase(), { name: i.title.trim(), id: i.id })
  for (const c of w.claims) {
    const who = meCircle(c.me)
    if (who && claimHolds(c, today) && !people.has(who.toLowerCase())) people.set(who.toLowerCase(), { name: who })
  }
  if (plan.about) for (const k of [...people.keys()]) if (overlap(contentWords(plan.about), k) < 0.5) people.delete(k)
  const contact = rows.filter((r) => r.source === "text" || r.source === "calendar" || r.source === "block" || r.source === "chat")
  out.looked.push(`${plural(people.size, "person", "people")} (People and the social Me)`, `${plural(contact.filter((r) => r.source === "text").length, "text")} and ${plural(contact.filter((r) => r.source !== "text").length, "other row")} over ${plan.windowDays} days`)
  out.sources.push("text", "calendar")
  // Law 12: falling contact is said only when texts were on for most of the recent half.
  const recentDays = Math.max(1, Math.round(plan.windowDays / 2))
  const beats = w.beats?.filter((b) => b.source === "text" && b.day >= mid && b.day <= today)
  const liveRecent = beats ? beats.filter((b) => b.state === "on").length : recentDays
  if (beats && liveRecent < recentDays / 2) {
    out.notCovered.push(`Texts were on for ${liveRecent} of the last ${recentDays} days, so a drop in contact there is not counted.`)
    return
  }
  const ranked: { name: string; early: number; late: number; last?: string; cites: string[] }[] = []
  for (const { name, id } of people.values()) {
    const mine = contact.filter((r) => (id && r.itemIds?.includes(id)) || namesPerson(name, r))
    const early = mine.filter((r) => r.day < mid).length
    const late = mine.filter((r) => r.day >= mid).length
    if (early < 3 || late > early / 2) continue
    const last = [...mine].sort((a, b) => b.day.localeCompare(a.day))[0]?.day
    if (last && Date.parse(`${last}T12:00:00`) > now.getTime() - QUIET_DAYS * DAY_MS) continue
    ranked.push({ name, early, late, ...(last ? { last } : {}), cites: [...(id ? [id] : []), ...mine.slice(-4).map((r) => r.address)] })
  }
  ranked.sort((a, b) => b.early - b.late - (a.early - a.late) || a.name.localeCompare(b.name))
  for (const r of ranked.slice(0, 7)) {
    out.add({ group: "Contact fell", order: "counted", text: `${r.name}: ${r.early} in the first ${recentDays} days, ${r.late} in the last ${recentDays}${r.last ? `; last ${shortDay(r.last)}` : ""}`, cites: r.cites })
    out.leansOn.push(`social:${r.name}`)
    for (const c of w.claims.filter((c) => claimMatches(c, plan, today) && meCircle(c.me)?.toLowerCase() === r.name.toLowerCase()).slice(0, 2)) out.add(claimLine(c, "What you said about them"))
  }
  if (!out.leansOn.length) out.leansOn.push("social")
}

function livedVsTold(plan: QuestionPlan, w: QuestionWorld, now: Date, out: Builder): void {
  const today = dayOf(now)
  const told = w.claims.filter((c) => claimMatches(c, plan, today))
  const rows = inWindow(w.rows, plan, now)
  const minutes = new Map<string, { n: number; cites: string[] }>()
  if (has(plan, "blocks"))
    for (const r of rows.filter((r) => r.source === "block" && r.startMin != null && r.endMin != null)) {
      const key = r.text.trim()
      const m = minutes.get(key) ?? { n: 0, cites: [] }
      m.n += Math.max(0, r.endMin! - r.startMin!)
      if (m.cites.length < 4) m.cites.push(r.address)
      minutes.set(key, m)
    }
  const spend = new Map<string, { n: number; cites: string[] }>()
  if (has(plan, "spend"))
    for (const r of rows.filter((r) => r.source === "spend" && r.cents)) {
      const key = (r.kind || r.with || r.text).trim()
      const m = spend.get(key) ?? { n: 0, cites: [] }
      m.n += r.cents!
      if (m.cites.length < 4) m.cites.push(r.address)
      spend.set(key, m)
    }
  out.looked.push(`${plural(told.length, "told value")}`, `${plural(minutes.size, "area")} of time blocks`, `${plural(spend.size, "place")} money went`)
  out.sources.push("chat", "block", "spend")
  for (const c of told) out.add(claimLine(c, "What you said you value"))
  const top = <T extends { n: number }>(m: Map<string, T>) => [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5)
  const hours = (min: number) => (min >= 90 ? `${Math.round(min / 6) / 10} hours` : `${min} minutes`)
  const timeTop = top(minutes)
  const spendTop = top(spend)
  for (const [k, v] of timeTop) out.add({ group: `Where time went, last ${plan.windowDays} days`, order: "counted", text: `${k}: ${hours(v.n)}`, cites: v.cites })
  for (const [k, v] of spendTop) out.add({ group: `Where money went, last ${plan.windowDays} days`, order: "counted", text: `${k}: $${(v.n / 100).toFixed(0)}`, cites: v.cites })
  // Code's own reading of the two sides, marked inferred and naming both.
  for (const c of told) {
    const hitT = timeTop.find(([k]) => sameThing(k, c.text))
    const hitS = spendTop.find(([k]) => sameThing(k, c.text))
    const text = hitT || hitS ? `${c.title}: told, and in what you do (${[hitT?.[0], hitS?.[0]].filter(Boolean).join(", ")})` : `${c.title}: told, and not among where time or money went most`
    out.add({ group: "Told against lived", order: "inferred", text, cites: [c.id, ...(hitT?.[1].cites ?? []), ...(hitS?.[1].cites ?? [])], claimId: c.id })
  }
  out.leansOn.push("spiritual")
}

function listPlan(plan: QuestionPlan, w: QuestionWorld, now: Date, out: Builder): void {
  const today = dayOf(now)
  const claims = w.claims.filter((c) => claimMatches(c, plan, today)).sort((a, b) => claimStrength(b, now) - claimStrength(a, now))
  out.looked.push(`${plural(claims.length, "matching claim")}`)
  for (const c of claims.slice(0, 10)) {
    out.add(claimLine(c, "Claims, strongest first"))
    const root = meRoot(c.me) ?? "spiritual"
    if (!out.leansOn.includes(c.me.includes(":") ? c.me : root)) out.leansOn.push(c.me.includes(":") ? c.me : root)
  }
  const loops = loopsFor(plan, w.loops)
  if (plan.threads.some((t) => t.startsWith("loops"))) out.looked.push(`${plural(loops.length, "open loop")}`)
  for (const l of loops.slice(0, 7)) out.add({ group: "Open loops", order: "said", text: loopText(l), cites: loopCites(l) })
  out.sources.push("chat")
  if (!out.leansOn.length) out.leansOn.push(...(plan.me.length ? plan.me : ["material", "social", "spiritual"]))
}

// ── Run ────────────────────────────────────────────────────────────────────

interface Builder extends Omit<Gathered, "plan"> {
  add(line: Omit<EvidenceLine, "id">): void
}

/** Run a plan over the world. Never reads a store. */
export function gather(plan: QuestionPlan, world: QuestionWorld, now: Date): Gathered {
  const b: Builder = {
    lines: [],
    looked: [],
    leftOut: [],
    leansOn: [],
    sources: [],
    notCovered: [],
    add(line) {
      this.lines.push({ ...line, id: `e${this.lines.length + 1}` })
    },
  }
  if (plan.predictor === "gift") gift(plan, world, now, b)
  else if (plan.predictor === "stale-threads") staleThreads(plan, world, now, b)
  else if (plan.predictor === "falling-contact") fallingContact(plan, world, now, b)
  else if (plan.predictor === "lived-vs-told") livedVsTold(plan, world, now, b)
  else listPlan(plan, world, now, b)
  const { add: _add, ...rest } = b
  return { plan, ...rest, sources: [...new Set(rest.sources)], leansOn: [...new Set(rest.leansOn)] }
}
