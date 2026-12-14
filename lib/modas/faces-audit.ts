/**
 * lib/modas/faces-audit.ts — How old stored faces hold up against the face filters (M1, pure)
 *
 * `docs/MODELS_AND_SENSORS_PLAN.md` M1. Old rows stored a face (told, shown, lived, unsaid, charged, whole). Since M1b
 * claims store `sources` and faces are filters (`lib/modas/sources.ts`); rows written since store no face (`none`).
 * This counts how the old stored faces hold up against the filters, on any vault, without a model and without
 * content: claims per stored face, kind and `by`; claims whose evidence spans more than one family; claims whose
 * stored face is not among the faces their sources pass; and the `whole` claims (kind, order, by; text only when
 * asked).
 *
 * Families and the source rules live in `lib/modas/sources.ts`. No outward source exists yet, so nothing passes shown.
 */
import { claimStrength, readClaim, type ClaimItemLike, type SelfClaim } from "@/lib/modas/claim"
import { CLAIM_ATTR, OLD_FACES, type Face } from "@/lib/modas/claim-type"
import { CLAIM_SOURCES, facesOf, LIVED_SOURCES, sourceOfAddress, UNSAID_MIN, type ClaimSource } from "@/lib/modas/sources"
import type { SourceLike } from "@/lib/belief-strength"

/** The audit's families are the claim sources (`lib/modas/sources.ts`, M1b). Kept under these names for the script. */
export const EVIDENCE_FAMILIES = CLAIM_SOURCES
export type EvidenceFamily = ClaimSource
export const LIVED_FAMILIES = LIVED_SOURCES
export { UNSAID_MIN }
export const evidenceFamily = sourceOfAddress

/** A face an old row may have stored, or `none` for a row written after M1b. */
export type StoredFace = (typeof OLD_FACES)[number] | "none"
const STORED_FACES = [...OLD_FACES, "none"] as const

/** The face an old row stored. Rows written after M1b store none. */
export function storedFace(item: ClaimItemLike): StoredFace {
  const v = item.attributes?.[CLAIM_ATTR.face]
  return typeof v === "string" && (OLD_FACES as readonly string[]).includes(v) ? (v as StoredFace) : "none"
}

/** The families a claim's supporting and refuting evidence addresses stand on (addresses only, not `by`). */
export function claimFamilies(claim: Pick<SelfClaim, "evidence">): Set<EvidenceFamily> {
  return new Set(claim.evidence.map((l) => sourceOfAddress(l.targetId)))
}

/** The faces a claim's sources pass, as filters (a claim may pass several). Never `whole`: M1b dropped it. */
export function computedFaces(claim: Pick<SelfClaim, "sources">, strength: number): Set<Face> {
  return new Set(facesOf(claim, strength))
}

export interface FacesAudit {
  claims: number
  /** Stored (old) face per claim; `none` for rows written after M1b. */
  byFace: Record<StoredFace, number>
  byKind: Record<string, number>
  byBy: Record<string, number>
  /** Claims citing each family (a claim counts once per family). */
  byFamily: Record<EvidenceFamily, number>
  /** Claims whose evidence spans two or more families. */
  multiFamily: number
  /** Claims with no evidence links at all. */
  noEvidence: number
  /** Stored face not among the computed faces (rows with a stored face only). */
  wouldMove: number
  /** `stored → computed set` and how many. */
  moves: Record<string, number>
  /** Stored face → how many claims the computed filter for that face also passes. */
  agree: Record<StoredFace, number>
  whole: { kind: string; order: string; by: string; evidence: number; families: EvidenceFamily[]; text?: string }[]
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>
const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1)

export function auditFaces(items: readonly ClaimItemLike[], now: Date, options: { sources?: SourceLike[]; withText?: boolean } = {}): FacesAudit {
  const a: FacesAudit = {
    claims: 0,
    byFace: zero(STORED_FACES),
    byKind: {},
    byBy: {},
    byFamily: zero(EVIDENCE_FAMILIES),
    multiFamily: 0,
    noEvidence: 0,
    wouldMove: 0,
    moves: {},
    agree: zero(STORED_FACES),
    whole: [],
  }
  for (const item of items) {
    const claim = readClaim(item)
    if (!claim) continue
    a.claims += 1
    const face = storedFace(item)
    a.byFace[face] += 1
    bump(a.byKind, claim.kind)
    bump(a.byBy, claim.by)
    const fam = claimFamilies(claim)
    for (const f of fam) a.byFamily[f] += 1
    if (fam.size > 1) a.multiFamily += 1
    if (!claim.evidence.length) a.noEvidence += 1
    const computed = computedFaces(claim, claimStrength(claim, now, options.sources ?? []))
    if (face === "none") continue
    if ((computed as Set<string>).has(face)) a.agree[face] += 1
    else {
      a.wouldMove += 1
      bump(a.moves, `${face} → ${computed.size ? [...computed].sort().join("+") : "none"}`)
    }
    if (face === "whole")
      a.whole.push({ kind: claim.kind, order: claim.order, by: claim.by, evidence: claim.evidence.length, families: [...fam].sort(), ...(options.withText ? { text: claim.text } : {}) })
  }
  return a
}

/** The audit as plain lines: counts only, unless `whole` entries carry text. */
export function auditLines(a: FacesAudit): string[] {
  const row = (m: Record<string, number>) =>
    Object.entries(m)
      .filter(([, n]) => n)
      .sort((x, y) => y[1] - x[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(" · ") || "none"
  const lines = [
    `claims ${a.claims}`,
    `by face: ${row(a.byFace)}`,
    `by kind: ${row(a.byKind)}`,
    `by by: ${row(a.byBy)}`,
    `cite each family: ${row(a.byFamily)}`,
    `evidence from 2+ families: ${a.multiFamily} · no evidence: ${a.noEvidence}`,
    `stored face kept by the computed filters: ${row(a.agree)}`,
    `would move: ${a.wouldMove}${a.wouldMove ? ` (${row(a.moves)})` : ""}`,
    `whole: ${a.whole.length}`,
  ]
  for (const w of a.whole) lines.push(`  whole · ${w.kind} · ${w.order} · ${w.by} · ${w.evidence} reasons · ${w.families.join("+") || "none"}${w.text ? ` · ${w.text}` : ""}`)
  const top = Math.max(0, ...Object.values(a.byFace))
  if (a.claims && top / a.claims >= 0.8) lines.push(`one face holds ${Math.round((top / a.claims) * 100)}% of claims`)
  return lines
}
