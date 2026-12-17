/**
 * lib/operation-bimby/panels.ts — Which panels this operation can fill
 *
 * Pure. A panel turns on only where this operation already has rows for it
 * (to-dos, phases, parts, deadlines, people, a shop, files, a log, a list
 * folder, an itinerary). An empty instrument is filled from the brief alone:
 * a date becomes a deadline, and a "then" chain becomes phases. Nothing here
 * writes the store.
 */

import { datesIn } from "@/lib/plan-paste-bimby/dates"
import { EXTRA_OPERATION_PANEL_IDS, workspacePanelLabel, type WorkspacePanelId } from "@/lib/operation-extra-panels"
import {
  OPERATION_PANEL_IDS,
  canonicalOperationPanelId,
  sortOperationPanelIds,
  type OperationPanelId,
} from "@/lib/operation-types"

export type PanelAsk = "do" | "ask"

export interface PanelFacts {
  openTodos: number
  doneTodos: number
  phases: number
  parts: number
  deadlines: number
  shop: number
  people: number
  library: number
  resources: number
  sittings: number
  extraLists: number
  /** 1 when an itinerary module is already linked. */
  places: number
  brief: string
  /** Panel ids already showing, house and extra. */
  on: string[]
}

export interface PanelMilestone {
  name: string
  date: string
}

export interface PanelPlan {
  /** Every panel this operation can fill, locked ones excluded. */
  wanted: WorkspacePanelId[]
  /** Wanted panels that are not on yet. */
  turnOn: WorkspacePanelId[]
  deadlines: PanelMilestone[]
  phases: string[]
}

const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)\w*$/i

/** "create and populate all of the optimal panels for this operation", or a question about them. */
export function readOptimalPanelsAsk(text: string): PanelAsk | null {
  const line = text.trim()
  if (!line || line.length > 240 || line.includes("\n")) return null
  if (!/\bpanels?\b/i.test(line)) return null
  if (/\b(?:rename|turn off|disable|remove)\b/i.test(line)) return null
  if (/^add\b/i.test(line) && !/\b(?:all|optimal|right|every)\b/i.test(line)) return null
  const question = /^(?:what|which|show)\b/i.test(line) || /\?\s*$/.test(line)
  const order = /\b(?:create|make|build|set up|turn on|populate|fill|give me|add)\b/i.test(line)
  const aboutThese = /\b(?:optimal|right|best|needed|proper|should|every|all)\b/i.test(line) || /\b(?:populate|fill|set up|turn on)\b/i.test(line)
  if (order && aboutThese && !(question && !/\b(?:create|make|build|set up|turn on|populate|fill|add)\b/i.test(line))) return "do"
  if (question && /\b(?:optimal|right|best|needed|proper|should)\b/i.test(line)) return "ask"
  return null
}

const GLUE = /^(?:and|then|by|before|until|through|thru|on|at)$/i

function cleanName(raw: string): string {
  const bits: string[] = []
  for (const word of raw.replace(/\s+/g, " ").trim().split(" ")) {
    const bare = word.replace(/^[,;.:]+|[,;.:]+$/g, "")
    if (!bare || WEEKDAY.test(bare) || GLUE.test(bare)) continue
    bits.push(word.includes(",") ? `${bare},` : bare)
  }
  const name = bits.join(" ").replace(/,(?=\S)/g, ", ").replace(/,\s*$/, "").trim()
  if (name.length < 3) return ""
  return name[0]!.toUpperCase() + name.slice(1)
}

function clauseStart(text: string, index: number, prevEnd: number): number {
  const head = text.slice(0, index)
  const marks = [prevEnd]
  for (const token of [". ", "; ", ", "]) {
    const at = head.lastIndexOf(token)
    if (at >= 0) marks.push(at + token.length)
  }
  const thenAt = head.toLowerCase().lastIndexOf(" then ")
  if (thenAt >= 0) marks.push(thenAt + " then ".length)
  return Math.max(0, ...marks.filter((mark) => mark <= index))
}

/**
 * Dates in the brief, one deadline each. The name is the clause in front of
 * the date. A second date on the same day is skipped.
 */
export function milestonesIn(text: string, ref: Date): PanelMilestone[] {
  const body = text.trim()
  if (!body || body.length > 600) return []
  const out: PanelMilestone[] = []
  const seen = new Set<string>()
  let prevEnd = 0
  for (const date of datesIn(body, ref)) {
    if (seen.has(date.start)) {
      prevEnd = date.index + date.raw.length
      continue
    }
    seen.add(date.start)
    const name = cleanName(body.slice(clauseStart(body, date.index, prevEnd), date.index))
    prevEnd = date.index + date.raw.length
    if (!name) continue
    out.push({ name: name.length > 80 ? `${name.slice(0, 77).replace(/\s+\S*$/, "")}…` : name, date: date.start })
  }
  return out.slice(0, 6)
}

const SAID_DATE =
  /\b(?:by|before|until|through|thru|on)\s+(?:(?:mon|tue|wed|thu|fri|sat|sun)\w*\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?/gi

/** "A, then B" in a short brief. A comma splits a beat only when each side names a date. */
export function phasesInBrief(text: string): string[] {
  const body = text.trim()
  if (!body || body.length > 600 || !/\bthen\b/i.test(body)) return []
  const beats: string[] = []
  for (const chunk of body.split(/\bthen\b/i)) {
    const pieces = chunk.split(",")
    const dated = pieces.filter((piece) => /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(piece)).length
    beats.push(...(dated >= 2 ? pieces : [chunk]))
  }
  const parts = beats
    .map((part) => cleanName(part.replace(SAID_DATE, "")))
    .map((part) => (part.length > 80 ? `${part.slice(0, 77).replace(/\s+\S*$/, "")}…` : part))
    .filter((part) => part.length > 3)
  const unique: string[] = []
  for (const part of parts) {
    if (unique.some((row) => row.toLowerCase() === part.toLowerCase())) continue
    unique.push(part)
  }
  return unique.length >= 2 ? unique.slice(0, 6) : []
}

function orderPanels(ids: readonly WorkspacePanelId[]): WorkspacePanelId[] {
  const house = sortOperationPanelIds(
    ids.filter((id): id is OperationPanelId => (OPERATION_PANEL_IDS as readonly string[]).includes(id)),
  ).filter((id) => ids.includes(id))
  const extras = EXTRA_OPERATION_PANEL_IDS.filter((id) => ids.includes(id))
  return [...house, ...extras]
}

/** The panels to show, and the brief rows to file when that instrument is empty. */
export function planOptimalPanels(facts: PanelFacts, now = new Date()): PanelPlan {
  const deadlines = facts.deadlines > 0 ? [] : milestonesIn(facts.brief, now)
  const phases = facts.phases > 0 ? [] : phasesInBrief(facts.brief)
  const wanted = new Set<WorkspacePanelId>()
  if (facts.openTodos + facts.doneTodos > 0) wanted.add("tasks")
  if (facts.phases > 0 || phases.length > 0) wanted.add("phases")
  if (facts.parts > 0) wanted.add("parts")
  if (facts.sittings > 0) wanted.add("log")
  if (facts.resources > 0) wanted.add("resources")
  if (facts.openTodos > 0) wanted.add("queue")
  if (facts.deadlines > 0 || deadlines.length > 0) wanted.add("deadlines")
  if (facts.people > 0) wanted.add("people")
  if (facts.shop > 0) wanted.add("shop")
  if (facts.library > 0) wanted.add("library")
  if (facts.extraLists > 0) wanted.add("lists")
  if (facts.places > 0) {
    wanted.add("timeline")
    wanted.add("locations")
  }
  const ordered = orderPanels([...wanted])
  const on = new Set(facts.on)
  return {
    wanted: ordered,
    turnOn: ordered.filter((id) => !on.has(id)),
    deadlines,
    phases,
  }
}

export function panelLabel(id: string): string {
  return canonicalOperationPanelId(id) ? workspacePanelLabel(id) : workspacePanelLabel(id)
}

function joinLabels(ids: readonly string[]): string {
  const labels = ids.map((id) => panelLabel(id))
  if (labels.length <= 1) return labels[0] ?? ""
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** What the operation holds, counted. Filed rows from the brief are included. */
export function panelInventory(facts: PanelFacts, plan: PanelPlan): string {
  const bits: string[] = []
  const todos = facts.openTodos + facts.doneTodos
  if (todos) {
    const open = count(facts.openTodos, "open to-do", "open to-dos")
    bits.push(facts.doneTodos ? `${open}, ${count(facts.doneTodos, "done", "done")}` : open)
  }
  const phases = facts.phases + plan.phases.length
  if (phases) bits.push(count(phases, "phase", "phases"))
  if (facts.parts) bits.push(count(facts.parts, "part", "parts"))
  const deadlines = facts.deadlines + plan.deadlines.length
  if (deadlines) bits.push(count(deadlines, "deadline", "deadlines"))
  if (facts.people) bits.push(count(facts.people, "person", "people"))
  if (facts.shop) bits.push(count(facts.shop, "shop row", "shop rows"))
  if (facts.library) bits.push(count(facts.library, "file", "files"))
  if (facts.resources) bits.push(count(facts.resources, "resource", "resources"))
  if (facts.sittings) bits.push(count(facts.sittings, "sitting", "sittings"))
  if (facts.extraLists) bits.push(count(facts.extraLists, "list", "lists"))
  if (facts.places) bits.push("an itinerary")
  if (!bits.length) return ""
  if (bits.length === 1) return bits[0]!
  return `${bits.slice(0, -1).join(", ")}, and ${bits[bits.length - 1]}`
}

/**
 * The answer. It names the panels and the counts. It does not say they were
 * written; the Written list does that.
 */
export function optimalPanelsText(facts: PanelFacts, plan: PanelPlan): string {
  const held = panelInventory(facts, plan)
  if (!plan.wanted.length) {
    return "There isn't enough on this operation yet to choose panels. A to-do, a phase, a part, a date in the brief, a person, or a shop row gives it a shape."
  }
  const names = joinLabels(plan.wanted)
  const fromBrief = plan.deadlines.length || plan.phases.length ? " The brief supplies the empty ones." : ""
  if (!plan.turnOn.length && !plan.deadlines.length && !plan.phases.length) {
    return `The panels already match what this operation holds: ${names}. ${held}.`
  }
  const verb = plan.wanted.length === 1 ? "is the panel" : "are the panels"
  return held
    ? `${names} ${verb} this operation can fill: ${held}.${fromBrief}`
    : `${names} ${verb} this operation can fill.${fromBrief}`
}
