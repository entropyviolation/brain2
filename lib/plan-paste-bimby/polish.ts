/**
 * lib/plan-paste-bimby/polish.ts — A model pass over each section: clearer titles, missed work, non-work unticked
 *
 * The rules read first and the card shows at once. Then the local model reads
 * one section at a time, with the items code found in it, and answers
 * `{ thought, retitle, add, drop }`. Code checks every answer against the
 * section's own words before anything changes:
 * - a new title must share a word with what the item came from, and every
 *   number in it must be in that text;
 * - an added item must quote the section word for word; its day is read from
 *   the quote by code, never taken from the model;
 * - a drop only unticks an item, with the model's reason. It is never removed.
 * A section whose answer fails the checks keeps the code's items unchanged.
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import { datesIn, dayOf, planDay } from "./dates"
import type { PlanBreakdown, PlanItem, PlanItemKind } from "./extract"

const RETITLE_KINDS = new Set<PlanItemKind>(["phase", "step", "todo", "check", "deadline", "part"])
const ADD_KINDS = new Set<PlanItemKind>(["todo", "check", "deadline"])
const DROP_KINDS = new Set<PlanItemKind>(["todo", "check", "step"])
const MAX_ADD = 8
const SECTION_CHARS = 5000

export const POLISH_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    retitle: {
      type: "array",
      maxItems: 40,
      items: { type: "object", properties: { id: { type: "string" }, title: { type: "string", maxLength: 100 } }, required: ["id", "title"] },
    },
    add: {
      type: "array",
      maxItems: MAX_ADD,
      items: {
        type: "object",
        properties: { kind: { type: "string", enum: ["todo", "check", "deadline"] }, title: { type: "string", maxLength: 100 }, quote: { type: "string", maxLength: 400 } },
        required: ["kind", "title", "quote"],
      },
    },
    drop: {
      type: "array",
      maxItems: 20,
      items: { type: "object", properties: { id: { type: "string" }, why: { type: "string", maxLength: 160 } }, required: ["id", "why"] },
    },
  },
  required: ["thought", "retitle", "add", "drop"],
}

export interface PolishState {
  state: "running" | "done" | "off"
  model?: string
  /** Sections read so far, of `total`. */
  done: number
  total: number
  /** One line each, said by code: what the model changed and what was refused. */
  changes: string[]
  /** Why there was no pass, or what stopped it. */
  note?: string
}

const STOP = new Set(
  "the a an and or of to in on for with at by from is are be it its this that these those your you our we they them their as into than then so if not no".split(" "),
)

/** Lowercase, straight quotes and dashes, one space. For "is this quote in the text". */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
}

function words(text: string): Set<string> {
  return new Set(
    norm(text)
      .split(/[^a-z0-9$%]+/)
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => w.replace(/(?:ing|ed|es|s)$/, "")),
  )
}

function numbers(text: string): string[] {
  return norm(text).match(/\d[\d.,]*/g) ?? []
}

/** Every number in `title` is in `text`, and they share a content word. */
function backedBy(title: string, text: string): boolean {
  const have = norm(text)
  if (numbers(title).some((n) => !have.includes(n))) return false
  const src = words(text)
  return [...words(title)].some((w) => src.has(w))
}

function cleanTitle(raw: unknown): string {
  if (typeof raw !== "string") return ""
  const t = raw.replace(/\s+/g, " ").replace(/^[\s"'“”-]+|[\s.;:,]+$/g, "").trim()
  return t ? t[0]!.toUpperCase() + t.slice(1) : ""
}

const REPEAT = /\b(twice a day|three times a day|every day|daily|each day|every morning|every evening|nightly|weekly|every week|every \d+ hours|(?:a|per) day)\b/i
const CUE = /\b(?:by|before|until|through|thru|no later than|due)\s+$/i

export function polishPrompt(plan: PlanBreakdown, section: string, text: string, items: readonly PlanItem[]): { system: string; user: string } {
  const system = [
    "You are the Plan Paste BIMBY. Code already read one section of a pasted plan into items. You tidy them. Answer JSON only.",
    "retitle: for items whose title is long, vague or not a plain action, give a short clear title (under 70 characters). To-dos, steps and checks start with a verb. Keep names, numbers and days exactly as the text says them. Never add facts. Leave good titles out.",
    "add: work a person must do that the section asks for and the list misses. kind is todo, check (it repeats) or deadline (a day something must be done by). quote is the exact words from the section it comes from, copied character for character. Nothing that is only background, a price, a description or a rule.",
    "drop: ids of items that are not work at all (a description, a strategy statement, a fact), with a short why.",
    "Empty lists are fine. Do not repeat an item that is already in the list.",
  ].join("\n")
  const list = items.map((i) => `${i.id} · ${i.kind}${i.due ? ` · ${i.due}` : ""} · ${i.title}`).join("\n")
  const body = text.length > SECTION_CHARS ? `${text.slice(0, SECTION_CHARS - 1)}…` : text
  const user = [
    `Plan: ${plan.title || "untitled"}${plan.day ? ` (written ${plan.day})` : ""}`,
    `Section: ${section || "untitled"}`,
    "",
    "Section text:",
    body,
    "",
    "Items code read from it (id · kind · day · title):",
    list || "(none)",
  ].join("\n")
  return { system, user }
}

export interface SectionPolish {
  retitle: { id: string; title: string }[]
  add: PlanItem[]
  drop: { id: string; why: string }[]
  refused: string[]
  thought: string
}

/** The model's answer for one section, checked against the section text. Ids for added items come from `nextId`. */
export function checkPolish(
  raw: unknown,
  ctx: { plan: PlanBreakdown; section: string; text: string; items: readonly PlanItem[]; nextId: () => string; ref: Date },
): { ok: true; value: SectionPolish } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [])
  const byId = new Map(ctx.items.map((i) => [i.id, i]))
  const refused: string[] = []
  const sectionNorm = norm(ctx.text)
  const taken = new Set(ctx.plan.items.map((i) => norm(i.title)))

  const retitle: SectionPolish["retitle"] = []
  for (const row of list(r.retitle)) {
    const item = byId.get(String(row.id ?? "").trim())
    const title = cleanTitle(row.title)
    if (!item || !RETITLE_KINDS.has(item.kind) || !title || title === item.title) continue
    const from = [item.source, item.detail ?? "", item.title].join(" ")
    if (title.length > 90 || title.length < 3) refused.push(`Kept “${item.title}”: the new title was ${title.length < 3 ? "empty" : "too long"}.`)
    else if (!backedBy(title, from)) refused.push(`Kept “${item.title}”: “${title}” says something the plan does not.`)
    else if (taken.has(norm(title))) refused.push(`Kept “${item.title}”: “${title}” is already another item.`)
    else {
      retitle.push({ id: item.id, title })
      taken.add(norm(title))
    }
  }

  const add: PlanItem[] = []
  for (const row of list(r.add).slice(0, MAX_ADD)) {
    const kind = String(row.kind ?? "") as PlanItemKind
    const title = cleanTitle(row.title)
    const quote = typeof row.quote === "string" ? row.quote.trim() : ""
    if (!ADD_KINDS.has(kind) || !title) continue
    if (quote.length < 8 || !sectionNorm.includes(norm(quote))) {
      refused.push(`Left out “${title}”: its quote is not in the section.`)
      continue
    }
    if (!backedBy(title, quote) || title.length > 90) {
      refused.push(`Left out “${title}”: it says more than its quote.`)
      continue
    }
    if (taken.has(norm(title)) || ctx.plan.items.some((i) => i.kind === kind && norm(i.source).includes(norm(quote)))) continue
    const item: PlanItem = { id: ctx.nextId(), kind, title, detail: quote, section: ctx.section, source: quote, by: "model", added: true }
    // Days come from the quote, read by code.
    const plainQuote = quote.replace(/“[^”]*”|"[^"]*"/g, (q) => " ".repeat(q.length))
    const dated = datesIn(plainQuote, ctx.ref).find((d) => CUE.test(quote.slice(0, d.index)))
    if (kind === "deadline") {
      if (!dated) {
        refused.push(`Left out deadline “${title}”: its quote names no day to be done by.`)
        continue
      }
      item.due = dated.end
    } else if (kind === "check") {
      const every = REPEAT.exec(quote)?.[1]
      if (!every) {
        refused.push(`Left out check “${title}”: its quote says no repeat.`)
        continue
      }
      item.every = every
    } else if (dated) item.due = dated.end
    add.push(item)
    taken.add(norm(title))
  }

  const drop: SectionPolish["drop"] = []
  for (const row of list(r.drop)) {
    const item = byId.get(String(row.id ?? "").trim())
    const why = typeof row.why === "string" ? row.why.trim().slice(0, 160) : ""
    if (item && DROP_KINDS.has(item.kind) && !item.added) drop.push({ id: item.id, why: why || "not work" })
  }

  return { ok: true, value: { retitle, add, drop, refused, thought: typeof r.thought === "string" ? r.thought.trim() : "" } }
}

/** Sections in card order, each with its text (the section note) and the items the model may touch. */
export function polishSections(plan: PlanBreakdown): { section: string; text: string; items: PlanItem[] }[] {
  return plan.items
    .filter((i) => i.kind === "note")
    .map((n) => ({
      section: n.section,
      text: n.detail ?? "",
      items: plan.items.filter((i) => i.section === n.section && RETITLE_KINDS.has(i.kind)),
    }))
    .filter((s) => s.text.trim())
}

/** Apply one checked section to the plan. Returns the plan and the ids to untick. */
export function mergePolish(plan: PlanBreakdown, value: SectionPolish): { plan: PlanBreakdown; untick: string[]; lines: string[] } {
  const titles = new Map(value.retitle.map((r) => [r.id, r.title]))
  const whys = new Map(value.drop.map((d) => [d.id, d.why]))
  const lines: string[] = []
  const items = plan.items.map((item) => {
    const title = titles.get(item.id)
    const why = whys.get(item.id)
    if (!title && !why) return item
    if (title) lines.push(`Retitled “${item.title}” → “${title}”.`)
    if (why) lines.push(`Unticked “${title ?? item.title}”: ${why}.`)
    return { ...item, ...(title ? { title, codeTitle: item.codeTitle ?? item.title, by: "model" as const } : {}), ...(why ? { why } : {}) }
  })
  // An added item goes right after the last item of its section and kind, else at the end of its section.
  for (const add of value.add) {
    let at = -1
    items.forEach((i, n) => {
      if (i.section === add.section && i.kind === add.kind) at = n
    })
    if (at < 0) items.forEach((i, n) => {
      if (i.section === add.section && i.kind !== "note") at = n
    })
    items.splice(at < 0 ? items.length : at + 1, 0, add)
    lines.push(`Added ${add.kind === "todo" ? "to-do" : add.kind} “${add.title}”${add.due ? ` (${add.due})` : ""}.`)
  }
  return { plan: { ...plan, items }, untick: value.drop.map((d) => d.id), lines }
}

/** The plan's own day, for reading dates in quotes. */
export function planRef(plan: PlanBreakdown, now = new Date()): Date {
  return (plan.day ? dayOf(plan.day) : null) ?? planDay("", now)
}

export interface PolishModel {
  call: ModelCall | null
  ladder: string[]
}

/**
 * Read every section with the model, in order. `onStep` gets the plan after each
 * section, with the ids to untick so far. `stopped()` ends the pass early (the
 * card was filed or dismissed). Never throws.
 */
export async function polishPlan(
  plan: PlanBreakdown,
  model: PolishModel,
  opts: { now?: Date; onStep?: (plan: PlanBreakdown, untick: string[]) => void; stopped?: () => boolean } = {},
): Promise<{ plan: PlanBreakdown; untick: string[] }> {
  const sections = polishSections(plan)
  const state: PolishState = { state: "running", done: 0, total: sections.length, changes: [] }
  let current: PlanBreakdown = { ...plan, polish: state }
  const untick: string[] = []
  if (!model.call || !model.ladder.length) {
    current = { ...current, polish: { ...state, state: "off", note: "No local model is on, so the rules' reading stands." } }
    opts.onStep?.(current, untick)
    return { plan: current, untick }
  }
  const ref = planRef(plan, opts.now)
  let n = 0
  const nextId = () => `m${++n}`
  opts.onStep?.(current, untick)
  for (const s of sections) {
    if (opts.stopped?.()) {
      current = { ...current, polish: { ...current.polish!, state: "done", note: "Stopped: the card was answered." } }
      break
    }
    const prompt = polishPrompt(current, s.section, s.text, current.items.filter((i) => i.section === s.section && RETITLE_KINDS.has(i.kind)))
    let lines: string[] = []
    let used = current.polish!.model
    for (const name of model.ladder) {
      try {
        const raw = await model.call({ model: name, ...prompt, schema: POLISH_SCHEMA, maxTokens: 1200, temperature: 0.1 })
        const checked = checkPolish(raw, { plan: current, section: s.section, text: s.text, items: s.items, nextId, ref })
        if (!checked.ok) {
          lines = [`${s.section}: ${name} answered badly (${checked.why}); the rules' items stand.`]
          continue
        }
        const merged = mergePolish(current, checked.value)
        current = merged.plan
        untick.push(...merged.untick)
        lines = [...merged.lines, ...checked.value.refused].map((l) => `${s.section}: ${l}`)
        used = name
        break
      } catch (error) {
        lines = [`${s.section}: ${name} failed (${error instanceof Error ? error.message : String(error)}).`]
      }
    }
    const prev = current.polish!
    current = { ...current, polish: { ...prev, model: used, done: prev.done + 1, changes: [...prev.changes, ...lines] } }
    opts.onStep?.(current, [...untick])
  }
  current = { ...current, polish: { ...current.polish!, state: "done" } }
  opts.onStep?.(current, [...untick])
  return { plan: current, untick }
}
