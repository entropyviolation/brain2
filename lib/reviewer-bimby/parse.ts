/**
 * lib/reviewer-bimby/parse.ts — Check what Claude answered, place hunches, number questions (pure)
 *
 * The model proposes; code places (law 1). A reading, hunch or question that cites no ref the material holds is
 * dropped. A hunch's strength is computed here from the days and rows it stands on, never taken from the model.
 */
import { CLAIM_KINDS, ME_ROOTS } from "@/lib/modas/claim-type"
import { DAY_QUESTIONS, WEEK_QUESTIONS } from "./prompts"
import { LENSES, type AnswerKey, type Hunch, type KeyEffect, type Lens, type Reading, type ReviewQuestion, type ReviewScope } from "./types"

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const isLens = (v: unknown): v is Lens => (LENSES as readonly string[]).includes(v as string)

/** Refs in the answer that the material holds, in order, once each. Brackets are tolerated. */
export function keepRefs(raw: unknown, allowed: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const r of arr(raw)) {
    const ref = str(r).replace(/^\[|\]$/g, "")
    if (allowed.has(ref) && !out.includes(ref)) out.push(ref)
  }
  return out
}

export function readReadings(raw: unknown, allowed: ReadonlySet<string>): Reading[] {
  const out: Reading[] = []
  for (const r of arr(raw)) {
    if (!isObj(r) || !isLens(r.lens) || !str(r.text)) continue
    const refs = keepRefs(r.refs, allowed)
    if (refs.length) out.push({ lens: r.lens, text: str(r.text), refs })
  }
  return out
}

export function readConvoNotes(raw: unknown, allowed: ReadonlySet<string>, convoIds: ReadonlySet<string>): { convoId: string; readings: Reading[] }[] {
  if (!isObj(raw)) return []
  return arr(raw.convos)
    .filter(isObj)
    .map((c) => ({ convoId: str(c.convoId), readings: readReadings(c.readings, allowed) }))
    .filter((c) => convoIds.has(c.convoId) && c.readings.length)
}

/** 0 to 1. Days seen weigh most (a pattern, not one day), then rows: 1 day with 2 rows ≈ 0.28; 5 days with 10 rows ≈ 0.81. */
export function hunchStrength(days: number, refs: number): number {
  const d = 1 - Math.exp(-days / 3)
  const r = 1 - Math.exp(-refs / 6)
  return Math.round((0.7 * d + 0.3 * r) * 100) / 100
}

export interface ProposedHunch {
  key: string
  continues: string
  lens: Lens
  text: string
  refs: string[]
}

export function readProposedHunches(raw: unknown, allowed: ReadonlySet<string>): ProposedHunch[] {
  const out: ProposedHunch[] = []
  for (const h of arr(raw)) {
    if (!isObj(h) || !isLens(h.lens) || !str(h.text) || !str(h.key)) continue
    const refs = keepRefs(h.refs, allowed)
    if (refs.length) out.push({ key: str(h.key), continues: str(h.continues), lens: h.lens, text: str(h.text), refs })
  }
  return out
}

/**
 * Proposed hunches onto the kept ones. A hunch that continues an open one adds its rows and the day; a new one
 * opens. Returns every hunch after, and the map from the model's keys to kept ids (questions cite either).
 */
export function placeHunches(
  kept: readonly Hunch[],
  proposed: readonly ProposedHunch[],
  daysOf: (p: ProposedHunch) => string[],
  newId: () => string,
): { hunches: Hunch[]; ids: Map<string, string>; touched: string[] } {
  const byId = new Map(kept.map((h) => [h.id, { ...h, refs: [...h.refs], days: [...h.days] }]))
  const ids = new Map<string, string>()
  const touched: string[] = []
  for (const p of proposed) {
    const days = [...new Set(daysOf(p))].sort()
    if (!days.length) continue
    const old = p.continues ? byId.get(p.continues) : undefined
    if (old && old.status === "open") {
      old.refs = [...new Set([...old.refs, ...p.refs])]
      old.days = [...new Set([...old.days, ...days])].sort()
      old.lastSeen = old.days.at(-1)!
      old.strength = hunchStrength(old.days.length, old.refs.length)
      ids.set(p.key, old.id)
      if (!touched.includes(old.id)) touched.push(old.id)
      continue
    }
    const id = newId()
    byId.set(id, { id, lens: p.lens, text: p.text, refs: p.refs, days, strength: hunchStrength(days.length, p.refs.length), status: "open", firstSeen: days[0]!, lastSeen: days.at(-1)! })
    ids.set(p.key, id)
    touched.push(id)
  }
  return { hunches: [...byId.values()], ids, touched }
}

const EFFECTS: readonly KeyEffect[] = ["confirms", "denies", "neither"]

export function readQuestions(
  raw: unknown,
  o: { scope: ReviewScope; period: string; allowed: ReadonlySet<string>; hunchIds: ReadonlyMap<string, string>; keptIds: ReadonlySet<string>; askedAt: string; newId: () => string; asked: readonly string[] },
): ReviewQuestion[] {
  const cap = o.scope === "day" ? DAY_QUESTIONS.max : WEEK_QUESTIONS.max
  const seen = new Set(o.asked.map((q) => q.toLowerCase()))
  const out: ReviewQuestion[] = []
  for (const q of arr(raw)) {
    if (out.length >= cap) break
    if (!isObj(q) || !str(q.text) || seen.has(str(q.text).toLowerCase())) continue
    const keys: AnswerKey[] = arr(q.keys)
      .filter(isObj)
      .map((k) => ({ label: str(k.label), effect: (EFFECTS as readonly string[]).includes(k.effect as string) ? (k.effect as KeyEffect) : "neither" }))
      .filter((k) => k.label)
      .slice(0, 4)
    if (keys.length < 2) continue
    const hunchIds = arr(q.hunches)
      .map((h) => o.hunchIds.get(str(h)) ?? (o.keptIds.has(str(h)) ? str(h) : ""))
      .filter((h, i, all) => h && all.indexOf(h) === i)
    const refs = keepRefs(q.refs, o.allowed)
    if (!refs.length && !hunchIds.length) continue
    const kind = (CLAIM_KINDS as readonly string[]).includes(q.claimKind as string) ? str(q.claimKind) : "pattern"
    const root = (ME_ROOTS as readonly string[]).includes(q.claimRoot as string) ? str(q.claimRoot) : "material"
    seen.add(str(q.text).toLowerCase())
    out.push({
      id: o.newId(),
      scope: o.scope,
      period: o.period,
      text: str(q.text),
      why: str(q.why),
      hunchIds,
      keys,
      claim: { text: str(q.claimText) || str(q.text), kind, root },
      refs,
      askedAt: o.askedAt,
    })
  }
  return out
}
