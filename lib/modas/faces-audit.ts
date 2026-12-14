/**
 * lib/modas/faces-audit.ts — How the six stored faces hold up against the evidence (M1, pure)
 *
 * `docs/MODELS_AND_SENSORS_PLAN.md` M1. Faces (told, shown, lived, unsaid, charged, whole) are stored on each claim
 * today. M1b will store `sources` (the evidence families a claim stands on) and compute faces as filters. This
 * counts what that change would do, on any vault, without a model and without content: claims per face, kind and
 * `by`; claims whose evidence spans more than one family; claims whose stored face is not among the faces their
 * evidence would give; and the `whole` claims (kind, order, by; their text only when asked).
 *
 * Families from evidence addresses (`lib/stream/stream.ts`, `lib/graph/vault-graph.ts`):
 * `message:bim:` told (a line you said) · other `message:` text (hub ingest) · `block:ps-messages-` and
 * `block:ps-calls-` text · other `block:`, `habit:`, `activity:`, `item:`, `day:`…`year:` counted ·
 * `statement:` spend · `place:` place · `calendar:` calendar · anything else (an item id) item.
 * Lived families: counted, text, spend, place, calendar. No outward source exists yet, so nothing computes shown.
 */
import { claimStrength, readClaim, type ClaimItemLike, type SelfClaim } from "@/lib/modas/claim"
import { FACES, type Face } from "@/lib/modas/claim-type"
import type { SourceLike } from "@/lib/belief-strength"

export const EVIDENCE_FAMILIES = ["told", "text", "counted", "spend", "place", "calendar", "outward", "item"] as const
export type EvidenceFamily = (typeof EVIDENCE_FAMILIES)[number]

/** Families that make a claim lived: rows the Stream counts. */
export const LIVED_FAMILIES: ReadonlySet<EvidenceFamily> = new Set(["counted", "text", "spend", "place", "calendar"])

/** Strength at or above which a lived claim with no told evidence reads unsaid. The M1b setting's default. */
export const UNSAID_MIN = 0.7

export function evidenceFamily(address: string): EvidenceFamily {
  if (address.startsWith("message:bim:")) return "told"
  if (address.startsWith("message:")) return "text"
  if (address.startsWith("block:ps-messages-") || address.startsWith("block:ps-calls-")) return "text"
  if (/^(block|habit|activity|item|day|week|month|season|year):/.test(address)) return "counted"
  if (address.startsWith("statement:")) return "spend"
  if (address.startsWith("place:")) return "place"
  if (address.startsWith("calendar:")) return "calendar"
  return "item"
}

/** The families a claim's supporting and refuting evidence stands on. */
export function claimFamilies(claim: Pick<SelfClaim, "evidence">): Set<EvidenceFamily> {
  return new Set(claim.evidence.map((l) => evidenceFamily(l.targetId)))
}

/**
 * The faces the evidence alone would give, as filters (a claim may pass several). `charged` comes from
 * `lib/charge/`, not evidence, so a stored charged claim keeps it. `whole` is never computed: M1b drops it.
 */
export function computedFaces(claim: Pick<SelfClaim, "evidence" | "face">, strength: number): Set<Face> {
  const fam = claimFamilies(claim)
  const out = new Set<Face>()
  const told = fam.has("told")
  const lived = [...fam].some((f) => LIVED_FAMILIES.has(f))
  if (told) out.add("told")
  if (lived) out.add("lived")
  if (fam.has("outward")) out.add("shown")
  if (lived && !told && strength >= UNSAID_MIN) out.add("unsaid")
  if (claim.face === "charged") out.add("charged")
  return out
}

export interface FacesAudit {
  claims: number
  byFace: Record<Face, number>
  byKind: Record<string, number>
  byBy: Record<string, number>
  /** Claims citing each family (a claim counts once per family). */
  byFamily: Record<EvidenceFamily, number>
  /** Claims whose evidence spans two or more families. */
  multiFamily: number
  /** Claims with no evidence links at all. */
  noEvidence: number
  /** Stored face not among the computed faces. */
  wouldMove: number
  /** `stored → computed set` and how many. */
  moves: Record<string, number>
  /** Stored face → how many claims the computed filter for that face also passes. */
  agree: Record<Face, number>
  whole: { kind: string; order: string; by: string; evidence: number; families: EvidenceFamily[]; text?: string }[]
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>
const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1)

export function auditFaces(items: readonly ClaimItemLike[], now: Date, options: { sources?: SourceLike[]; withText?: boolean } = {}): FacesAudit {
  const a: FacesAudit = {
    claims: 0,
    byFace: zero(FACES),
    byKind: {},
    byBy: {},
    byFamily: zero(EVIDENCE_FAMILIES),
    multiFamily: 0,
    noEvidence: 0,
    wouldMove: 0,
    moves: {},
    agree: zero(FACES),
    whole: [],
  }
  for (const item of items) {
    const claim = readClaim(item)
    if (!claim) continue
    a.claims += 1
    a.byFace[claim.face] += 1
    bump(a.byKind, claim.kind)
    bump(a.byBy, claim.by)
    const fam = claimFamilies(claim)
    for (const f of fam) a.byFamily[f] += 1
    if (fam.size > 1) a.multiFamily += 1
    if (!claim.evidence.length) a.noEvidence += 1
    const computed = computedFaces(claim, claimStrength(claim, now, options.sources ?? []))
    if (computed.has(claim.face)) a.agree[claim.face] += 1
    else {
      a.wouldMove += 1
      bump(a.moves, `${claim.face} → ${computed.size ? [...computed].sort().join("+") : "none"}`)
    }
    if (claim.face === "whole")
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
