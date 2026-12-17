/**
 * lib/modas/claim.ts — Self-claims: read, check, fade, sort (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §3 and §5, slice S2. The model proposes, code places: `checkClaim` is the code side.
 * A proposal that fails it is never written. A claim never says what you **are**; it says what was seen, how
 * often, from when to when. Strength comes from `lib/belief-strength.ts` and then fades by kind with age, so a
 * claim nobody feeds drifts back to "no net evidence" (0.5).
 */
import { explainBeliefStrength, type BeliefStrengthExplained, type SourceLike } from "@/lib/belief-strength"
import { isMachineAddress } from "@/lib/running-self/types"
import type { AttributeValue, ItemLink } from "@/lib/types"
import {
  CLAIM_ATTR,
  CLAIM_BY,
  CLAIM_KINDS,
  CLAIM_ORDERS,
  CLAIM_STATUSES,
  CLAIM_TIERS,
  CLAIM_TYPE_ID,
  CORRECTION_KINDS,
  FACES,
  type ClaimBy,
  type ClaimKind,
  type ClaimOrder,
  type ClaimStatus,
  type ClaimTier,
  type CorrectionKind,
  type Face,
  type MeRoot,
} from "@/lib/modas/claim-type"
import { claimModaKey, type Moda } from "@/lib/modas/moda-type"
import { CLAIM_SOURCES as CLAIM_SOURCE_LIST, deriveSources, faceTag, isCharged, passesFace, readSources, type ClaimSource } from "@/lib/modas/sources"

export interface SelfClaim {
  id: string
  /** Short title. May be shorter than `text`; the sentence stays. */
  title: string
  text: string
  me: string
  /** The evidence families it stands on (M1b). Faces are filters over these (`lib/modas/sources.ts`). */
  sources: ClaimSource[]
  /** One face for a single-tag screen, computed from `sources` (`faceTag`). Never stored, never unsaid. */
  face: Face
  kind: ClaimKind
  order: ClaimOrder
  index: string
  by: ClaimBy
  status: ClaimStatus
  /** Local `YYYY-MM-DD`. */
  seenFirst?: string
  seenLast?: string
  etc?: string
  standsOn: string[]
  /** Evidence links (`supported-by` / `refuted-by`) to Stream addresses or items. */
  evidence: ItemLink[]
  /** `YYYY-MM-DD` it stopped holding (a **changed** correction). A closed claim feeds no present answer. */
  until?: string
  tier?: ClaimTier
  /** Set when something it stands on was corrected; the claim is back to `proposed` until re-derived. */
  recheck?: string
  /** On a correction you said. */
  correction?: CorrectionKind
  offTopic?: string
  corrects: string[]
  /** The moda it belongs to (M2). Unset: the person's `self` moda. */
  modaId?: string
  /** Sensors that were needed to place it, kept after the trace compacts (M6). Never evidence. Unset reads as none. */
  viaSensors?: ViaSensor[]
}

/** One sensor behind a claim: the id and the version that fired. */
export interface ViaSensor {
  sensorId: string
  version: number
}

/** What a model (or a person, or a reader) proposes. Code fills the rest. */
export interface ClaimProposal {
  title?: string
  text: string
  me: string
  /**
   * Sources no evidence address shows (`charge`, `outward`). The rest are derived from `supportedBy`,
   * `refutedBy` and `by`, so a reader names none of them. Faces are not proposed: they are filters (M1b).
   */
  sources?: ClaimSource[]
  kind: ClaimKind
  order: ClaimOrder
  index?: string
  by: ClaimBy
  /** Stream addresses (`message:…`, `block:…`, `activity:…`) or item ids the claim stands on. */
  supportedBy: string[]
  refutedBy?: string[]
  seenFirst?: string
  seenLast?: string
  etc?: string
  standsOn?: string[]
  /** The moda it goes on. Unset: the `self` moda. */
  modaId?: string
  /** Sensors that were needed. Written through; a sensor is never evidence. */
  viaSensors?: readonly ViaSensor[]
}

/** Items carrying a claim: the fields this module reads. */
export interface ClaimItemLike {
  id: string
  title?: string
  description?: string
  type?: string
  attributes?: Record<string, AttributeValue>
  links?: ItemLink[]
}

const str = (v: AttributeValue | undefined): string => (typeof v === "string" ? v : v == null ? "" : String(v))
const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T => ((list as readonly string[]).includes(v) ? (v as T) : fallback)

/** `sensorId|version` entries. A missing version reads as 1. Duplicates keep the first. */
export function readViaSensors(v: AttributeValue | undefined): ViaSensor[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []
  const seen = new Set<string>()
  const out: ViaSensor[] = []
  for (const item of raw) {
    if (typeof item !== "string") continue
    const [id = "", ver = ""] = item.split("|")
    const sensorId = id.trim()
    if (!sensorId || seen.has(sensorId)) continue
    seen.add(sensorId)
    const version = Number(ver)
    out.push({ sensorId, version: Number.isInteger(version) && version > 0 ? version : 1 })
  }
  return out
}

export function formatViaSensor(v: ViaSensor): string {
  return `${v.sensorId}|${v.version > 0 ? v.version : 1}`
}

/** The stored list plus any new sensors, first write wins per id. */
export function mergeViaSensors(stored: AttributeValue | undefined, extra: readonly ViaSensor[] | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of [...readViaSensors(stored), ...(extra ?? [])]) {
    if (seen.has(v.sensorId)) continue
    seen.add(v.sensorId)
    out.push(formatViaSensor(v))
  }
  return out
}

export function isClaimItem(item: Pick<ClaimItemLike, "type">): boolean {
  return item.type === CLAIM_TYPE_ID
}

/** Root of a Me: `social:Ada Lovelace` → `social`. Unknown roots read as `null`. */
export function meRoot(me: string): MeRoot | null {
  const root = me.split(":")[0]!.trim().toLowerCase()
  return root === "material" || root === "social" || root === "spiritual" ? root : null
}

/** `social:<who>` → `who`; other Me's have no circle. */
export function meCircle(me: string): string | null {
  const at = me.indexOf(":")
  return meRoot(me) === "social" && at > 0 ? me.slice(at + 1).trim() || null : null
}

export function readClaim(item: ClaimItemLike): SelfClaim | null {
  if (!isClaimItem(item)) return null
  const a = item.attributes ?? {}
  const text = str(a[CLAIM_ATTR.text]).trim() || (item.description ?? "").trim()
  const standsOn = Array.isArray(a[CLAIM_ATTR.standsOn]) ? (a[CLAIM_ATTR.standsOn] as unknown[]).map(String) : []
  const evidence = (item.links ?? []).filter((l) => l.relation === "supported-by" || l.relation === "refuted-by")
  const by = oneOf(CLAIM_BY, str(a[CLAIM_ATTR.by]), "derived")
  const sources = readSources({ stored: a[CLAIM_ATTR.sources], evidence, by, oldFace: str(a[CLAIM_ATTR.face]) })
  return {
    id: item.id,
    title: (item.title ?? "").trim() || text,
    text,
    me: str(a[CLAIM_ATTR.me]).trim() || "spiritual",
    sources,
    face: faceTag({ sources }),
    kind: oneOf(CLAIM_KINDS, str(a[CLAIM_ATTR.kind]), "pattern"),
    order: oneOf(CLAIM_ORDERS, str(a[CLAIM_ATTR.order]), "inferred"),
    index: str(a[CLAIM_ATTR.index]).trim() || "always",
    by,
    status: oneOf(CLAIM_STATUSES, str(a[CLAIM_ATTR.status]), "proposed"),
    seenFirst: str(a[CLAIM_ATTR.seenFirst]) || undefined,
    seenLast: str(a[CLAIM_ATTR.seenLast]) || undefined,
    etc: str(a[CLAIM_ATTR.etc]) || undefined,
    standsOn,
    evidence,
    until: DAY.test(str(a[CLAIM_ATTR.until])) ? str(a[CLAIM_ATTR.until]) : undefined,
    tier: (CLAIM_TIERS as readonly string[]).includes(str(a[CLAIM_ATTR.tier])) ? (str(a[CLAIM_ATTR.tier]) as ClaimTier) : undefined,
    recheck: str(a[CLAIM_ATTR.recheck]) || undefined,
    correction: (CORRECTION_KINDS as readonly string[]).includes(str(a[CLAIM_ATTR.correction])) ? (str(a[CLAIM_ATTR.correction]) as CorrectionKind) : undefined,
    offTopic: str(a[CLAIM_ATTR.offTopic]) || undefined,
    corrects: Array.isArray(a[CLAIM_ATTR.corrects]) ? (a[CLAIM_ATTR.corrects] as unknown[]).map(String) : [],
    modaId: str(a[CLAIM_ATTR.modaId]).trim() || undefined,
    viaSensors: readViaSensors(a[CLAIM_ATTR.viaSensors]),
  }
}

/** A claim that holds today: not a tombstone, and not closed by a **changed** correction on or before `today`. */
export function claimHolds(claim: Pick<SelfClaim, "status" | "until">, today: string): boolean {
  return claim.status !== "rejected" && !(claim.until && claim.until <= today)
}

// ── Wording (Korzybski: no "is" of identity) ──────────────────────────────────

const IDENTITY = /\b(?:you\s+are|you'?re|i\s+am|i'?m|im)\s+(?:(?:not|so|very|really|always|never|such|just|kind\s+of|a|an|the)\s+)*([a-z][\w-]*)/gi
/** Words after "I am" / "you are" that place you in time or space, not name a trait. */
const SITUATIONAL = new Set(["at", "in", "on", "with", "from", "to", "out", "back", "home", "away", "off", "going", "here", "there", "done", "about", "into", "over", "up", "down", "busy", "free", "booked"])

/** A trait stated as what someone is. Returns the trait word, or `null` when the sentence is clean. */
export function identityTrait(text: string): string | null {
  for (const m of text.matchAll(IDENTITY)) {
    const word = m[1]!.toLowerCase()
    // "a morning person" names a kind of person; "going home" does not.
    const named = /\b(?:a|an|the|such)\s+$/i.test(m[0].slice(0, m[0].length - m[1]!.length))
    if (!named && (SITUATIONAL.has(word) || word.endsWith("ing"))) continue
    return word
  }
  return null
}

// ── Check a proposal (law 1, 2, 3) ────────────────────────────────────────────

export type ClaimProblem =
  | "empty-text"
  | "too-long"
  | "identity"
  | "bad-me"
  | "bad-field"
  | "no-evidence"
  | "inferred-needs-claims"
  | "counted-needs-count"
  /** A claim about a charged Thread is a count (`charge` source needs `order: counted`). */
  | "charged-needs-count"
  | "bad-date"
  /** The words touch a topic you put off limits (`lib/correct/`). Only a correction you said may name it. */
  | "off-limits"
  /** Evidence names a machine record (a self-sheet, a narration): Brain2 never cites itself (law 11). */
  | "cites-machine"
  /** `modaId` names no moda the person has (M2). */
  | "no-moda"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Local `YYYY-MM-DD`. */
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** What `checkClaim` may look up. Without `modas`, the moda checks are skipped (pure callers, old tests). */
export interface ClaimCheckContext {
  modas?: readonly Moda[]
}

export function checkClaim(p: ClaimProposal, ctx: ClaimCheckContext = {}): ClaimProblem[] {
  const problems: ClaimProblem[] = []
  const text = p.text.trim()
  if (!text) problems.push("empty-text")
  if (text.length > 280) problems.push("too-long")
  if (p.order !== "said" && identityTrait(text)) problems.push("identity")
  if (!meRoot(p.me) || (p.me.includes(":") && meRoot(p.me) !== "social")) problems.push("bad-me")
  if (
    (p.sources ?? []).some((s) => !(CLAIM_SOURCE_LIST as readonly string[]).includes(s)) ||
    !(CLAIM_KINDS as readonly string[]).includes(p.kind) ||
    !(CLAIM_ORDERS as readonly string[]).includes(p.order) ||
    !(CLAIM_BY as readonly string[]).includes(p.by)
  )
    problems.push("bad-field")
  if (!p.supportedBy.some((s) => s.trim())) problems.push("no-evidence")
  if ([...p.supportedBy, ...(p.refutedBy ?? [])].some(isMachineAddress)) problems.push("cites-machine")
  if (p.order === "inferred" && !(p.standsOn ?? []).length) problems.push("inferred-needs-claims")
  if (p.order === "counted" && !/\d/.test(text)) problems.push("counted-needs-count")
  if (isCharged({ sources: proposalSources(p) }) && p.order !== "counted") problems.push("charged-needs-count")
  for (const d of [p.seenFirst, p.seenLast]) if (d && !DAY.test(d)) problems.push("bad-date")
  if (ctx.modas) {
    if (p.modaId && !ctx.modas.some((m) => m.id === p.modaId)) problems.push("no-moda")
    // A moda a model wrote is never evidence (law 11).
    const machine = new Set(ctx.modas.filter((m) => m.machine).map((m) => m.id))
    if ([...p.supportedBy, ...(p.refutedBy ?? [])].some((s) => machine.has(s.trim()))) problems.push("cites-machine")
  }
  return [...new Set(problems)]
}

/**
 * The same claim, said twice: same moda, Me, kind, context, and sentence (case, spaces, and punctuation aside).
 * A `self` claim (no `modaId`) keeps the key it had before modas, so old rows still match.
 */
export function claimKey(c: Pick<SelfClaim, "me" | "kind" | "index" | "text"> & { modaId?: string }): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
  const key = [norm(c.me), c.kind, norm(c.index || "always"), norm(c.text)].join("|")
  return c.modaId ? `${c.modaId}|${key}` : key
}

/** Claims on one moda; `key` is a moda id or `self` (see `claimModaKey`). Non-claims pass through unread. */
export function claimsOfModa<T extends ClaimItemLike>(items: readonly T[], key: string, modas: readonly Moda[]): T[] {
  return items.filter((item) => {
    const claim = readClaim(item)
    return !!claim && claimModaKey(claim.modaId, modas) === key
  })
}

/** The sources a proposal will be stored with: its addresses, `by`, and any extra a reader named (M1b). */
export function proposalSources(p: Pick<ClaimProposal, "supportedBy" | "refutedBy" | "by" | "sources">): ClaimSource[] {
  return deriveSources({ addresses: [...p.supportedBy, ...(p.refutedBy ?? [])], by: p.by, extra: p.sources })
}

/** Attributes and links for a checked proposal. The caller writes them through the item door. No `face` (M1b). */
export function claimFields(p: ClaimProposal, status: ClaimStatus = p.by === "derived" ? "proposed" : "held") {
  const attributes: Record<string, AttributeValue> = {
    [CLAIM_ATTR.text]: p.text.trim(),
    [CLAIM_ATTR.me]: p.me.trim(),
    [CLAIM_ATTR.sources]: proposalSources(p),
    [CLAIM_ATTR.kind]: p.kind,
    [CLAIM_ATTR.order]: p.order,
    [CLAIM_ATTR.index]: (p.index ?? "").trim() || "always",
    [CLAIM_ATTR.by]: p.by,
    [CLAIM_ATTR.status]: status,
  }
  if (p.seenFirst) attributes[CLAIM_ATTR.seenFirst] = p.seenFirst
  if (p.seenLast) attributes[CLAIM_ATTR.seenLast] = p.seenLast
  if (p.etc) attributes[CLAIM_ATTR.etc] = p.etc
  if (p.standsOn?.length) attributes[CLAIM_ATTR.standsOn] = [...p.standsOn]
  if (p.modaId?.trim()) attributes[CLAIM_ATTR.modaId] = p.modaId.trim()
  if (p.viaSensors?.length) attributes[CLAIM_ATTR.viaSensors] = mergeViaSensors(undefined, p.viaSensors)
  return { attributes, links: evidenceLinks(p.supportedBy, p.refutedBy ?? []) }
}

export function evidenceLinks(supportedBy: readonly string[], refutedBy: readonly string[] = []): ItemLink[] {
  const seen = new Set<string>()
  const out: ItemLink[] = []
  const add = (relation: "supported-by" | "refuted-by", targetId: string) => {
    const key = `${relation}|${targetId}`
    if (!targetId.trim() || seen.has(key)) return
    seen.add(key)
    out.push({ id: `ev-${relation === "supported-by" ? "s" : "r"}-${targetId}`, relation, targetId })
  }
  for (const t of supportedBy) add("supported-by", t)
  for (const t of refutedBy) add("refuted-by", t)
  return out
}

// ── Strength and fade (law 4; §5 `seen`) ─────────────────────────────────────

/** Days for a claim's pull to halve with no new evidence. States fade in a day, dispositions slowest. */
export const FADE_HALF_LIFE_DAYS: Record<ClaimKind, number> = {
  state: 1,
  plan: 14,
  intends: 30,
  "project-status": 30,
  wants: 60,
  pattern: 90,
  likes: 180,
  dislikes: 180,
  relation: 180,
  values: 365,
  disposition: 730,
  question: 60,
  expects: 30,
}

/** Per-person math settings (M0). Every field shifts a number; none blocks. Empty means the defaults. */
export interface ClaimMathSettings {
  /** Half-life overrides by kind, in days. A kind left out uses `FADE_HALF_LIFE_DAYS`. */
  halfLives?: Partial<Record<ClaimKind, number>>
  /** `K` in `confidence = mass / (mass + K)`. Default 1. */
  evidenceHalfMass?: number
  /** Trust of a Stream row as evidence. Default `OBSERVATION_TRUST` (1). */
  observationTrust?: number
}

/** The half-life a kind fades by: the override when it is a positive number, else the default. */
export function halfLifeFor(kind: ClaimKind, halfLives?: Partial<Record<ClaimKind, number>>): number {
  const o = halfLives?.[kind]
  return typeof o === "number" && Number.isFinite(o) && o > 0 ? o : FADE_HALF_LIFE_DAYS[kind]
}

function daysBetween(fromDay: string, to: Date): number {
  const [y, m, d] = fromDay.split("-").map(Number)
  const from = new Date(y!, m! - 1, d!)
  return Math.max(0, (to.getTime() - from.getTime()) / 86_400_000)
}

/** 1 when just seen, halving each half-life. A claim with no `seenLast` does not fade. */
export function claimFreshness(claim: Pick<SelfClaim, "kind" | "seenLast">, now: Date, halfLives?: Partial<Record<ClaimKind, number>>): number {
  if (!claim.seenLast || !DAY.test(claim.seenLast)) return 1
  return Math.pow(0.5, daysBetween(claim.seenLast, now) / halfLifeFor(claim.kind, halfLives))
}

/** Evidence strength from `belief-strength.ts`, pulled back toward 0.5 as the claim goes unfed. */
export function claimStrength(
  claim: Pick<SelfClaim, "kind" | "seenLast" | "evidence">,
  now: Date,
  sources: SourceLike[] = [],
  settings: ClaimMathSettings = {},
): number {
  return explainClaimStrength(claim, now, sources, settings).finalStrength
}

export interface ClaimStrengthExplained {
  /** The evidence math: every link, its trust, its signed share, K, net, mass, direction, confidence. */
  evidence: BeliefStrengthExplained
  /** Strength before fade (`evidence.strength`). */
  rawStrength: number
  /** Days since `seenLast`, or `null` when the claim has none (it does not fade). */
  daysSinceSeen: number | null
  halfLifeDays: number
  /** `override` when a person set this kind's half-life. */
  halfLifeFrom: "default" | "override"
  freshness: number
  finalStrength: number
  formula: string
}

/**
 * Every number behind a claim's strength (M0, the math sheet): the evidence terms, then the fade.
 * `finalStrength = 0.5 + (rawStrength - 0.5) x 0.5^(daysSinceSeen / halfLifeDays)`. `claimStrength` returns its
 * `finalStrength`, so the sheet and the board read the same code.
 */
export function explainClaimStrength(
  claim: Pick<SelfClaim, "kind" | "seenLast" | "evidence">,
  now: Date,
  sources: SourceLike[] = [],
  settings: ClaimMathSettings & { trustOverrides?: Readonly<Record<string, number>> } = {},
): ClaimStrengthExplained {
  const evidence = explainBeliefStrength({ links: claim.evidence }, sources, claim.evidence, {
    evidenceHalfMass: settings.evidenceHalfMass,
    observationTrust: settings.observationTrust,
    trustOverrides: settings.trustOverrides,
  })
  const rawStrength = evidence.strength
  const halfLifeDays = halfLifeFor(claim.kind, settings.halfLives)
  const o = settings.halfLives?.[claim.kind]
  const halfLifeFrom = typeof o === "number" && Number.isFinite(o) && o > 0 ? "override" : "default"
  const daysSinceSeen = claim.seenLast && DAY.test(claim.seenLast) ? daysBetween(claim.seenLast, now) : null
  const freshness = claimFreshness(claim, now, settings.halfLives)
  const finalStrength = 0.5 + (rawStrength - 0.5) * freshness
  return {
    evidence,
    rawStrength,
    daysSinceSeen,
    halfLifeDays,
    halfLifeFrom,
    freshness,
    finalStrength,
    formula: "finalStrength = 0.5 + (rawStrength - 0.5) x 0.5^(daysSinceSeen / halfLifeDays)",
  }
}

/** Core (§5): strong, leaned on, and long seen. Core claims change only by a revision card. */
export function isCoreClaim(claim: Pick<SelfClaim, "seenFirst" | "seenLast">, strength: number, dependents: number): boolean {
  if (strength < 0.8 || dependents < 3 || !claim.seenFirst || !claim.seenLast) return false
  const [y, m, d] = claim.seenLast.split("-").map(Number)
  return daysBetween(claim.seenFirst, new Date(y!, m! - 1, d!)) >= 90
}

// ── The board: by Me, filtered by face (§4, §6, M1b) ──────────────────────────

export interface BoardClaim extends SelfClaim {
  strength: number
  /** Every face filter the claim passes (`facesOf`). Unsaid is among them only for a strong lived claim. */
  faces: Face[]
}

export interface BoardRow {
  /** `material`, `spiritual`, or `social:<who>`. */
  me: string
  /** Every claim in the row, strongest first. */
  all: BoardClaim[]
  /** The same claims through each face filter. A claim can sit under several faces. */
  faces: Record<Face, BoardClaim[]>
}

const ME_ORDER: Record<MeRoot, number> = { material: 0, social: 1, spiritual: 2 }

/**
 * Claims that hold today by Me, strongest first, and through each face filter. Proposed claims show; they are
 * marked by status. Closed claims (`until`) and the corrections you said are left off; the view lists them apart.
 */
export function selfImageBoard(items: readonly ClaimItemLike[], now: Date, sources: SourceLike[] = [], settings: ClaimMathSettings = {}): BoardRow[] {
  const rows = new Map<string, BoardRow>()
  const today = dayOf(now)
  for (const item of items) {
    const claim = readClaim(item)
    if (!claim || !claimHolds(claim, today) || claim.correction) continue
    const key = meRoot(claim.me) === "social" ? claim.me : (meRoot(claim.me) ?? "spiritual")
    let row = rows.get(key)
    if (!row) {
      row = { me: key, all: [], faces: Object.fromEntries(FACES.map((f) => [f, [] as BoardClaim[]])) as Record<Face, BoardClaim[]> }
      rows.set(key, row)
    }
    const strength = claimStrength(claim, now, sources, settings)
    const board: BoardClaim = { ...claim, strength, faces: FACES.filter((f) => passesFace(claim, f, strength)) }
    row.all.push(board)
    for (const f of board.faces) row.faces[f].push(board)
  }
  const byStrength = (a: BoardClaim, b: BoardClaim) => b.strength - a.strength || a.title.localeCompare(b.title)
  for (const row of rows.values()) {
    row.all.sort(byStrength)
    for (const face of FACES) row.faces[face].sort(byStrength)
  }
  return [...rows.values()].sort((a, b) => ME_ORDER[meRoot(a.me) ?? "spiritual"] - ME_ORDER[meRoot(b.me) ?? "spiritual"] || a.me.localeCompare(b.me))
}
