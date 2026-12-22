/**
 * lib/synthetic-lives/harness.ts — Run the built Self-image pipeline over a synthetic life and score it (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §23. The pipeline is the one the app runs, minus the stores:
 *
 * 1. `streamRange` over the persona's vault (chat, texts, blocks, spend, calendar, To Dos).
 * 2. The Told reader (`toldProposals`) over every chat line, the Calendar reader (`calendarProposals`), and the Loop
 *    keeper (`readLoops` → `loopsToKeep` → `loopProposal`), each placed by `placement`, the pure half of
 *    `placeClaim`. Claims live in an in-memory list, written the way `placeClaim` writes them.
 * 3. On the life-change day, the Correct BIMBY's reading and plan (`readCorrection`, `correctionChanges`) on the line
 *    the persona said, applied the way `applyCorrection` applies it; then the readers run again to today.
 * 4. The blind map (`blindMap`) over the claims and the Stream heartbeat.
 *
 * Then every claim and loop is scored against the persona's truth: precision and recall per claim kind, per source,
 * and per loop kind; whether the life change closed its claim with `until` and no wrong tombstone; claim calibration
 * from an oracle that taps Right or Wrong by the truth; forecast calibration; and a short sheet of questions.
 */
import { blindMap, type BlindMap } from "@/lib/blind-map/map"
import { correctionChanges } from "@/lib/correct/plan"
import { readCorrection } from "@/lib/correct/read"
import { contentWords, touches } from "@/lib/correct/words"
import { overlap } from "@/lib/follow-through/read"
import { cuesFor } from "@/lib/open-loops/cues"
import { LOOP_ATTR, decisionsFrom, loopProposal, loopsToKeep } from "@/lib/open-loops/keep"
import { calibration, DUTY_KINDS, forgetting, loopsAbout, puttingOff, readLoops, type OpenLoop } from "@/lib/open-loops/loops"
import { readSelfAsk } from "@/lib/self-ask/read"
import { calendarProposals } from "@/lib/modas/self-image/calendar-reader"
import { claimHolds, claimStrength, readClaim, type ClaimItemLike, type ClaimProposal, type SelfClaim } from "@/lib/modas/claim"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { placement } from "@/lib/modas/self-image/place"
import { toldProposals } from "@/lib/modas/self-image/told"
import type { AttributeValue } from "@/lib/types"
import { heartbeat, streamRange, type StreamRow } from "@/lib/stream/stream"
import { claimCalibration, emptyRecovery, type ChangeCheck, type Recovery, type SelfImageSection } from "@/lib/bim-scorecard/self-image"
import { dayKey, emitLife, nowAt } from "./emit"
import { TODAY_INDEX, type Persona, type TruthClaim, type TruthLoop } from "./types"

export type ClaimItem = ClaimItemLike & { id: string; type: string; title: string; attributes: Record<string, AttributeValue>; links: NonNullable<ClaimItemLike["links"]> }

/** The in-memory write door: `placement`, applied the way `placeClaim` applies it. */
export class ClaimVault {
  items: ClaimItem[] = []
  private seq = 0
  place(p: ClaimProposal): { kind: string; id?: string } {
    const answer = placement(this.items as ClaimItemLike[], p)
    if (answer.kind === "feed") {
      const item = this.items.find((i) => i.id === answer.id)!
      item.links = answer.patch.links
      item.attributes = answer.patch.attributes as Record<string, AttributeValue>
      return { kind: "feed", id: answer.id }
    }
    if (answer.kind === "new") {
      const id = `claim-${this.seq++}`
      this.items.push({ id, type: CLAIM_TYPE_ID, title: (p.title ?? "").trim() || p.text.trim(), description: p.text.trim(), attributes: answer.fields.attributes as Record<string, AttributeValue>, links: answer.fields.links })
      return { kind: "new", id }
    }
    return { kind: answer.kind, ...("id" in answer ? { id: answer.id } : {}) }
  }
  set(id: string, attrs: Record<string, AttributeValue>) {
    const item = this.items.find((i) => i.id === id)
    if (item) item.attributes = { ...item.attributes, ...attrs }
  }
  claims(): SelfClaim[] {
    return this.items.map((i) => readClaim(i as ClaimItemLike)).filter((c): c is SelfClaim => !!c)
  }
}

export interface LifeRun {
  persona: Persona
  /** The day index read up to. */
  upto: number
  vault: ClaimVault
  rows: StreamRow[]
  loops: OpenLoop[]
  map: BlindMap
  change: { read: ReturnType<typeof readCorrection>; changed: string[] } | null
}

/** One pass of every reader, as of `day` 21:00. */
function readersPass(p: Persona, vault: ClaimVault, chat: NonNullable<ReturnType<typeof emitLife>["vault"]["chat"]>, rows: readonly StreamRow[], day: number): OpenLoop[] {
  const now = nowAt(day)
  const today = dayKey(day)
  const past = rows.filter((r) => r.day <= today)
  for (const proposal of toldProposals(chat.filter((l) => Date.parse(l.at) <= now.getTime()))) vault.place(proposal)
  for (const proposal of calendarProposals(rows, today, { people: p.people })) vault.place(proposal)
  const loops = readLoops(past, now, decisionsFrom(vault.items as never))
  for (const loop of loopsToKeep(loops)) {
    const placed = vault.place(loopProposal(loop, "derived"))
    if (placed.kind === "new" && placed.id) vault.set(placed.id, { [LOOP_ATTR.key]: loop.key, [LOOP_ATTR.kind]: loop.kind })
  }
  return loops
}

/** Run the pipeline over a persona's life up to day `upto` (today by default). */
export function runLife(p: Persona, upto = TODAY_INDEX): LifeRun {
  const life = emitLife(p)
  const byDay = streamRange(dayKey(0), dayKey(upto + 60), life.vault)
  const rows = [...byDay.values()].flat()
  const chat = life.vault.chat ?? []
  const vault = new ClaimVault()
  let change: LifeRun["change"] = null
  if (upto >= p.change.day) {
    readersPass(p, vault, chat, rows, p.change.day)
    // The Correct BIMBY, as `applyCorrection` runs it: plan, set, then keep your words as a told claim.
    const today = dayKey(p.change.day)
    const read = readCorrection(p.change.said)
    const line = chat.find((l) => l.text === p.change.said)
    const address = line ? `message:bim:${line.id}` : `correct:${p.change.said}`
    const changes = read ? correctionChanges(read, vault.claims(), today) : []
    for (const ch of changes) vault.set(ch.id, ch.set)
    if (read) {
      const matched = changes.filter((c) => c.why === "matched")
      const me = vault.claims().find((c) => c.id === matched[0]?.id)?.me ?? "spiritual"
      const placed = vault.place({ title: `Corrected (${read.kind}): ${read.topic}`, text: p.change.said, me, kind: "pattern", order: "said", by: "corrected", supportedBy: [address], seenFirst: today, seenLast: today })
      if (placed.id) vault.set(placed.id, { [CLAIM_ATTR.correction]: read.kind, [CLAIM_ATTR.status]: "held", [CLAIM_ATTR.corrects]: matched.map((c) => c.id) })
    }
    change = { read, changed: changes.filter((c) => c.why === "matched").map((c) => c.id) }
  }
  const loops = readersPass(p, vault, chat, rows, upto)
  const today = dayKey(upto)
  const past = new Map([...byDay].filter(([d]) => d <= today))
  const map = blindMap(vault.items as ClaimItemLike[], nowAt(upto), { beats: heartbeat(past) })
  return { persona: p, upto, vault, rows, loops, map, change }
}

// ── Scoring ──────────────────────────────────────────────────────────────

const LOOP_CLAIM_KIND: Record<string, TruthLoop["kind"][]> = { intends: ["intend", "promise", "asked", "wait"], wants: ["want"], question: ["wonder"], expects: ["expect"] }

const holdsAt = (t: Pick<TruthClaim, "until">, day: number) => t.until == null || t.until > day

/** A claim says a true thing: same kind, and it touches two thirds of the truth's words. */
export function claimMatches(c: Pick<SelfClaim, "kind" | "title" | "text">, t: TruthClaim): boolean {
  return c.kind === t.kind && touches(contentWords(t.topic), `${c.title} ${c.text}`)
}

const sameWhat = (a: string, b: string) => overlap(a, b) >= 0.5 || overlap(b, a) >= 0.5

export function loopClaimMatches(c: Pick<SelfClaim, "kind" | "text">, t: TruthLoop): boolean {
  return (LOOP_CLAIM_KIND[c.kind] ?? []).includes(t.kind) && sameWhat(t.what, c.text)
}

export function loopMatches(l: Pick<OpenLoop, "kind" | "what">, t: TruthLoop): boolean {
  return l.kind === t.kind && sameWhat(t.what, l.what)
}

export interface ClaimVerdict {
  claim: SelfClaim
  strength: number
  /** Matches a truth that holds today, or a loop still worth holding. */
  right: boolean
  /** Matches only a truth that stopped holding, or a loop that already closed. */
  stale: boolean
  truth?: string
}

/** The oracle: what a person who knows the truth would tap on each shown claim. */
export function judgeClaims(run: LifeRun): ClaimVerdict[] {
  const { persona: p, upto } = run
  const now = nowAt(upto)
  const today = dayKey(upto)
  const out: ClaimVerdict[] = []
  for (const claim of run.vault.claims()) {
    if (claim.correction || !claimHolds(claim, today)) continue
    const live = p.claims.find((t) => holdsAt(t, upto) && claimMatches(claim, t))
    const loop = p.loops.find((t) => loopClaimMatches(claim, t))
    // A kept loop is right while it is open or was let go; a done one held as a live intention is stale. A forecast is history.
    const loopRight = !!loop && (loop.fate !== "closed" || loop.kind === "expect")
    const staleTruth = p.claims.find((t) => !holdsAt(t, upto) && claimMatches(claim, t))
    const right = !!live || loopRight
    out.push({ claim, strength: claimStrength(claim, now), right, stale: !right && (!!staleTruth || !!loop), truth: live?.id ?? loop?.id ?? staleTruth?.id })
  }
  return out
}

export interface PersonaScore {
  persona: string
  rows: number
  claims: Record<string, Recovery>
  bySource: Record<string, Recovery>
  loops: Record<string, Recovery>
  /** Found loops whose status matches how they really ended. */
  loopFates: { found: number; right: number }
  verdicts: ClaimVerdict[]
  misses: { claims: string[]; loops: string[]; fates: string[]; wrong: string[]; cues: string[] }
  change: ChangeCheck
  forecast: { truth: string; got: string }
  forecasts: { scored: number; right: number; brier: number | null }
  forgetting: { truth: number; found: number }
  cues: { owed: number; cued: number }
  answers: { asked: number; answered: number; right: number; sheet: { q: string; answered: boolean; right: boolean }[] }
  blind: string[]
}

/**
 * How the reader says a loop ended, in the truth's words. A duty said once and quiet for a week is what "what am I
 * forgetting" lists, so it reads as dropped while still open; one said on two or more days is being put off: open.
 */
function fateOf(l: OpenLoop, forgot: readonly OpenLoop[]): TruthLoop["fate"] {
  if (l.status === "closed") return "closed"
  if (l.status === "faded") return "dropped"
  return l.days < 2 && forgot.includes(l) ? "dropped" : "open"
}

/**
 * Cues: a loop still owed today (open, or a dropped duty) should come back when its cue shows up. The probe is the
 * loop's words (after the verb for a duty: "bike brakes"), with its person in front when it has one, since a name alone
 * is not a cue (`lib/open-loops/cues.ts`). A faded loop is never cued.
 */
function cueCheck(p: Persona, loops: readonly OpenLoop[]): { owed: number; cued: number; missed: string[] } {
  const owed = p.loops.filter((t) => t.kind !== "expect" && (t.fate === "open" || (t.fate === "dropped" && DUTY_KINDS.has(t.kind))))
  const missed: string[] = []
  for (const t of owed) {
    const own = DUTY_KINDS.has(t.kind) ? t.what.split(/\s+/).slice(1).join(" ") : t.what
    const probe = t.with ? `${t.with} ${own}` : own
    const hit = cuesFor(loops, { text: probe }, new Set(), 50).some((c) => loopMatches(c.loop, t))
    if (!hit) missed.push(`${t.id} ("${probe}")`)
  }
  return { owed: owed.length, cued: owed.length - missed.length, missed }
}

/** The fixed sheet of questions about you (§23), run on the loops the Self-ask BIMBY reads. */
function answerSheet(p: Persona, loops: OpenLoop[]) {
  const friend = p.loops.find((l) => l.kind === "promise")?.with ?? p.people[0]!
  const truthFor = (pred: (t: TruthLoop) => boolean) => p.loops.filter(pred)
  const hits = (got: OpenLoop[], want: TruthLoop[]) => got.some((l) => want.some((t) => loopMatches(l, t)))
  const sheet: { q: string; answer: (ask: NonNullable<ReturnType<typeof readSelfAsk>>) => { got: OpenLoop[]; want: TruthLoop[] } | null }[] = [
    { q: "what am I forgetting?", answer: () => ({ got: forgetting(loops), want: truthFor((t) => DUTY_KINDS.has(t.kind) && t.fate === "dropped") }) },
    { q: "what have I been putting off?", answer: () => ({ got: puttingOff(loops), want: truthFor((t) => DUTY_KINDS.has(t.kind) && t.fate === "open") }) },
    { q: "what am I waiting on?", answer: () => ({ got: loops.filter((l) => (l.kind === "wait" || l.kind === "asked") && l.status === "open"), want: truthFor((t) => (t.kind === "wait" || t.kind === "asked") && t.fate !== "closed") }) },
    { q: "how good are my predictions?", answer: () => ({ got: loops.filter((l) => l.kind === "expect" && l.verdict), want: truthFor((t) => t.kind === "expect") }) },
    { q: `what did I say I'd do for ${friend}?`, answer: (ask) => ({ got: loopsAbout(loops, ask.kind === "forgetting" ? (ask.about ?? "") : ""), want: truthFor((t) => t.with === friend) }) },
    { q: "what do I value?", answer: () => null },
    { q: `what should I get ${p.people[0]} for a gift?`, answer: () => null },
    { q: "what changed since September?", answer: () => null },
    { q: "what helps when I'm low?", answer: () => null },
  ]
  return sheet.map(({ q, answer }) => {
    const ask = readSelfAsk(q)
    const a = ask ? answer(ask) : null
    const answered = !!a && a.got.length > 0
    return { q, answered, right: answered && hits(a!.got, a!.want) }
  })
}

export function scoreLife(run: LifeRun): PersonaScore {
  const { persona: p, upto } = run
  const today = dayKey(upto)
  const verdicts = judgeClaims(run)
  const live = verdicts.map((v) => v.claim)
  const claims: Record<string, Recovery> = {}
  const bySource: Record<string, Recovery> = {}
  const misses: PersonaScore["misses"] = { claims: [], loops: [], fates: [], wrong: [], cues: [] }
  const forgot = forgetting(run.loops)
  for (const t of p.claims.filter((t) => holdsAt(t, upto))) {
    const found = live.some((c) => claimMatches(c, t))
    for (const [by, key] of [[claims, t.kind], [bySource, t.shows]] as const) {
      const r = (by[key] ??= emptyRecovery())
      r.truth += 1
      if (found) r.found += 1
    }
    if (!found) misses.claims.push(`${t.id} (${t.kind}, ${t.shows})`)
  }
  for (const v of verdicts) {
    const r = (claims[v.claim.kind] ??= emptyRecovery())
    r.shown += 1
    if (v.right) r.right += 1
    else misses.wrong.push(`${v.claim.kind}: "${v.claim.text}"${v.stale ? ` (stale: ${v.truth})` : ""}`)
  }
  const loops: Record<string, Recovery> = {}
  const loopFates = { found: 0, right: 0 }
  for (const t of p.loops) {
    const r = (loops[t.kind] ??= emptyRecovery())
    r.truth += 1
    const got = run.loops.filter((l) => loopMatches(l, t))
    if (!got.length) {
      misses.loops.push(`${t.id} (${t.kind}: ${t.what})`)
      continue
    }
    r.found += 1
    loopFates.found += 1
    const fate = fateOf(got[0]!, forgot)
    if (fate === t.fate) loopFates.right += 1
    else misses.fates.push(`${t.id}: ${t.fate}, read as ${fate}`)
  }
  for (const l of run.loops) {
    const r = (loops[l.kind] ??= emptyRecovery())
    r.shown += 1
    if (p.loops.some((t) => loopMatches(l, t))) r.right += 1
    else misses.wrong.push(`loop ${l.kind}: "${l.what}"`)
  }

  // The life change: read as changed, its claim closed on the day with `until`, nothing true tombstoned, not written back.
  const all = run.vault.claims()
  const target = p.claims.find((t) => t.id === p.change.claimId)!
  const changeDay = dayKey(p.change.day)
  const targets = all.filter((c) => !c.correction && claimMatches(c, target) && c.seenFirst && c.seenFirst <= changeDay)
  const change: ChangeCheck = {
    readChanged: run.change?.read?.kind === "changed" ? 1 : 0,
    closed: targets.length && targets.every((c) => c.until === changeDay && c.status !== "rejected") ? 1 : 0,
    of: 1,
    wrongTombstones: all.filter((c) => c.status === "rejected" && !c.correction && p.claims.some((t) => claimMatches(c, t))).length,
    reDerived: all.filter((c) => !c.correction && claimHolds(c, today) && claimMatches(c, target)).length,
  }

  const cal = calibration(run.loops)
  const exp = run.loops.find((l) => l.kind === "expect" && sameWhat(p.forecast.what, l.what))
  const dropped = p.loops.filter((t) => DUTY_KINDS.has(t.kind) && t.fate === "dropped")
  const sheet = answerSheet(p, run.loops)
  const cues = cueCheck(p, run.loops)
  misses.cues = cues.missed
  return {
    persona: p.name,
    rows: run.rows.length,
    claims,
    bySource,
    loops,
    loopFates,
    verdicts,
    misses,
    change,
    forecast: { truth: p.forecast.came, got: exp?.verdict ?? (exp ? exp.status : "not read") },
    forecasts: { scored: cal.scored, right: cal.right, brier: cal.brier },
    forgetting: { truth: dropped.length, found: dropped.filter((t) => forgot.some((l) => loopMatches(l, t))).length },
    cues: { owed: cues.owed, cued: cues.cued },
    answers: { asked: sheet.length, answered: sheet.filter((s) => s.answered).length, right: sheet.filter((s) => s.right).length, sheet },
    blind: run.map.rows.flatMap((r) => (r.all.level === "known" ? [] : [`${r.me} ${r.all.level}`])),
  }
}

/** Recall of true claims (holding on that day) after the first `day` days. */
export function recallAt(p: Persona, day: number): number {
  const run = runLife(p, day)
  const live = run.vault.claims().filter((c) => !c.correction && claimHolds(c, dayKey(day)))
  const truth = p.claims.filter((t) => holdsAt(t, day))
  return truth.length ? truth.filter((t) => live.some((c) => claimMatches(c, t))).length / truth.length : 0
}

export const CURVE_DAYS = [14, 30, 60, 90, TODAY_INDEX] as const

/** Every persona, scored and summed into one scorecard section. */
export function syntheticSection(personas: readonly Persona[]): { section: SelfImageSection; scores: PersonaScore[] } {
  const scores = personas.map((p) => scoreLife(runLife(p)))
  const sum = <K extends "claims" | "bySource" | "loops">(k: K) => {
    const out: Record<string, Recovery> = {}
    for (const s of scores)
      for (const [kind, r] of Object.entries(s[k])) {
        const t = (out[kind] ??= emptyRecovery())
        t.truth += r.truth
        t.found += r.found
        t.shown += r.shown
        t.right += r.right
      }
    return out
  }
  const verdicts = scores.flatMap((s) => s.verdicts)
  const add = <T extends Record<string, number | null>>(list: T[]) => list.reduce((t, x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ((t[k] as number) ?? 0) + (v ?? 0)])) as T)
  const fc = scores.map((s) => s.forecasts)
  const scoredF = fc.reduce((n, f) => n + f.scored, 0)
  const section: SelfImageSection = {
    source: `synthetic · ${personas.length} lives · ${scores.reduce((n, s) => n + s.rows, 0)} rows`,
    correction: { wrong: verdicts.filter((v) => !v.right).length, shown: verdicts.length },
    answers: add(scores.map((s) => ({ asked: s.answers.asked, answered: s.answers.answered, right: s.answers.right }))),
    calibration: claimCalibration(verdicts.map((v) => ({ strength: v.strength, right: v.right }))),
    forecasts: { scored: scoredF, right: fc.reduce((n, f) => n + f.right, 0), brier: scoredF ? fc.reduce((n, f) => n + (f.brier ?? 0) * f.scored, 0) / scoredF : null },
    claims: sum("claims"),
    bySource: sum("bySource"),
    loops: sum("loops"),
    change: add(scores.map((s) => ({ ...s.change }))) as ChangeCheck,
    forgetting: add(scores.map((s) => ({ ...s.forgetting }))),
    cues: add(scores.map((s) => ({ ...s.cues }))),
    loopFates: add(scores.map((s) => ({ ...s.loopFates }))),
    curve: CURVE_DAYS.map((day) => ({ day, recall: personas.reduce((t, p) => t + recallAt(p, day), 0) / personas.length })),
  }
  return { section, scores }
}
