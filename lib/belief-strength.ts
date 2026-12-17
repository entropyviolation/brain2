/**
 * lib/belief-strength.ts — Derived belief strength (Brain2 feature #10)
 *
 * Pure computation of how strongly the evidence supports a belief, on a 0-1
 * scale where 0.5 = "no net evidence / perfectly balanced". A belief links to
 * Source items through the typed `supported-by` / `refuted-by` relations; each
 * link carries a `stance` (strong-support … strong-refute) and each linked
 * source carries a `trust` attribute (0-1). Strength reflects BOTH the stance
 * and the amount of (trust-weighted) evidence.
 *
 * ── Formula ────────────────────────────────────────────────────────────────
 * For every evidence link i pointing at a known source:
 *   sign_i  = stance weight of the link in [-1, +1]
 *             (explicit stance, else the stance implied by the relation)
 *   trust_i = source trust in [0, 1] (defaults to 0.5 when unset)
 *   signed_i = sign_i * trust_i        // can be negative (refuting)
 *   mass_i   = |sign_i| * trust_i      // "weight of evidence" this link adds
 *
 * Aggregate:
 *   net  = Σ signed_i                  // net lean of the evidence
 *   mass = Σ mass_i                    // total trust-weighted evidence
 *
 * When mass == 0 (no links, all neutral, or all zero-trust) → strength = 0.5.
 * Otherwise:
 *   direction  = net / mass            // ∈ [-1, +1]: support↔refute balance
 *   confidence = mass / (mass + K)     // ∈ [0, 1): grows with evidence amount
 *   strength   = clamp01(0.5 + 0.5 * direction * confidence)
 *
 * `confidence` makes the NUMBER (and trust) of sources matter, not just their
 * balance: one weak/low-trust source nudges strength only slightly off 0.5,
 * while many strong, high-trust sources push it toward 0 or 1. `K` is the
 * evidence mass at which confidence reaches 0.5 (one fully-trusted, strong
 * source). Tunable via `options.evidenceHalfMass`; observation trust via `options.observationTrust`.
 * `explainBeliefStrength` returns every term; the math sheet (`/lab/self-image`) shows it.
 */
import type { ItemLink, AttributeValue, LinkStance } from "@/lib/types"
import { defaultStanceForRelation, isEvidenceRelation, linkStanceWeight } from "@/lib/links"
import { SOURCE_ATTR, DEFAULT_SOURCE_TRUST } from "@/lib/second-brain-types"
import { formatLocalDateKey } from "@/lib/date-utils"
import { isObservationAddress, OBSERVATION_TRUST } from "@/lib/graph/vault-graph"
import { sourceAddress } from "@/lib/graph/source-node"

/** Minimal source shape: an id and attributes carrying `trust`. */
export interface SourceLike {
  id: string
  attributes?: Record<string, AttributeValue>
}

/** Minimal belief shape: optionally carries its own evidence links. */
export interface BeliefLike {
  id?: string
  links?: ItemLink[]
}

export interface BeliefStrengthOptions {
  /** Evidence mass at which `confidence` = 0.5. Default 1 (one strong, trusted source). A person can shift it. */
  evidenceHalfMass?: number
  /** Trust of an observation address (a row on the day spine). Default `OBSERVATION_TRUST` (1). */
  observationTrust?: number
  /** What-if only (the math sheet): trust by target id, in place of the source's or the observation trust. */
  trustOverrides?: Readonly<Record<string, number>>
  /**
   * Local `YYYY-MM-DD`. An evidence link with `until` on or before this day does not count, and neither does a
   * link to a sentence whose `until` attribute is on or before it. Default: today.
   */
  asOf?: string
}

export interface BeliefStrengthResult {
  /** Final strength in [0, 1] (0.5 = no net evidence). */
  strength: number
  /** Net trust-weighted lean (Σ signed). Positive supports, negative refutes. */
  net: number
  /** Total trust-weighted evidence mass (Σ |signed|). */
  mass: number
  /** Number of evidence links that resolved to a known source. */
  contributingLinks: number
}

/** Where a link's trust came from. `what-if` is a math-sheet slider, never saved. */
export type TrustFrom = "source" | "default" | "observation" | "what-if"
export type TermSkipReason = "not-evidence" | "unknown-source" | "ended"

/** One evidence link, as the formula read it. */
export interface StrengthTerm {
  linkId: string
  targetId: string
  relation: string
  /** The stance used: the link's own, else the one its relation implies. */
  stance: LinkStance
  /** `stance` as a number in [-1, +1]. */
  sign: number
  trust: number
  trustFrom: TrustFrom | null
  signed: number
  mass: number
  skipped: boolean
  skipReason?: TermSkipReason
}

export interface BeliefStrengthExplained extends BeliefStrengthResult {
  terms: StrengthTerm[]
  K: number
  /** net / mass, or 0 with no mass. */
  direction: number
  /** mass / (mass + K), or 0 with no mass. */
  confidence: number
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

function trustOf(source: SourceLike | undefined): { trust: number; from: "source" | "default" } {
  const raw = source?.attributes?.[SOURCE_ATTR.trust]
  if (raw === undefined || raw === null || raw === "") return { trust: DEFAULT_SOURCE_TRUST, from: "default" }
  const n = typeof raw === "number" ? raw : Number(raw)
  if (Number.isNaN(n)) return { trust: DEFAULT_SOURCE_TRUST, from: "default" }
  return { trust: clamp01(n), from: "source" }
}

/** Read a source's trust attribute, clamped to [0, 1] (defaults to 0.5). */
export function getSourceTrust(source: SourceLike | undefined): number {
  return trustOf(source).trust
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/**
 * The item a link cites: its bare id, `source:<id>`, or `url:<address>` matched against a source's URL
 * (`lib/graph/source-node.ts`). All three name the same node.
 */
function resolveSource(targetId: string, byId: ReadonlyMap<string, SourceLike>, sources: readonly SourceLike[]): SourceLike | undefined {
  const direct = byId.get(targetId)
  if (direct) return direct
  if (targetId.startsWith("source:")) return byId.get(targetId.slice("source:".length))
  if (targetId.startsWith("url:")) return sources.find((s) => sourceAddress({ url: text(s.attributes?.[SOURCE_ATTR.url]) }) === targetId)
  return undefined
}

/**
 * Every term of the strength formula, one per link, with the skipped links and why. `computeBeliefStrengthDetailed`
 * and `computeBeliefStrength` call this, so the shown math and the used math cannot drift. Only evidence relations
 * (`supports`/`supported-by`/`refutes`/`refuted-by`) pointing at a known source contribute. An observation address
 * (`block:`, `habit:`, `message:`, `activity:`, `place:`, `day:`, `week:`, `month:`, `season:`, `year:`) also
 * contributes, at `observationTrust` (default `OBSERVATION_TRUST`, 1): the address is a fact on the day spine, not a
 * source's trust score. Unknown item ids and other relations are skipped. Nothing here writes a certainty column.
 */
export function explainBeliefStrength(
  belief: BeliefLike,
  linkedSources: SourceLike[],
  links: ItemLink[] = belief?.links ?? [],
  options: BeliefStrengthOptions = {},
): BeliefStrengthExplained {
  const K = options.evidenceHalfMass ?? 1
  const observationTrust = clamp01(options.observationTrust ?? OBSERVATION_TRUST)
  const byId = new Map(linkedSources.map((s) => [s.id, s]))
  const terms: StrengthTerm[] = []
  let asOf: string | undefined
  const day = () => (asOf ??= options.asOf ?? formatLocalDateKey(new Date()))

  let net = 0
  let mass = 0
  let contributingLinks = 0

  for (const link of links ?? []) {
    const stance = link.stance ?? defaultStanceForRelation(link.relation)
    const sign = linkStanceWeight(link) // ∈ [-1, +1]
    const base = { linkId: link.id, targetId: link.targetId, relation: link.relation, stance, sign }
    if (!isEvidenceRelation(link.relation)) {
      terms.push({ ...base, trust: 0, trustFrom: null, signed: 0, mass: 0, skipped: true, skipReason: "not-evidence" })
      continue
    }
    if (link.until && link.until <= day()) {
      terms.push({ ...base, trust: 0, trustFrom: null, signed: 0, mass: 0, skipped: true, skipReason: "ended" })
      continue
    }
    const observed = isObservationAddress(link.targetId)
    const source = observed ? undefined : resolveSource(link.targetId, byId, linkedSources)
    if (!observed && !source) {
      terms.push({ ...base, trust: 0, trustFrom: null, signed: 0, mass: 0, skipped: true, skipReason: "unknown-source" })
      continue
    }
    // A cited sentence that has ended (a formulation or belief with `until`) no longer holds, so it no longer counts.
    const ended = text(source?.attributes?.until)
    if (ended && ended <= day()) {
      terms.push({ ...base, trust: 0, trustFrom: null, signed: 0, mass: 0, skipped: true, skipReason: "ended" })
      continue
    }
    const override = options.trustOverrides?.[link.targetId]
    const read = observed ? { trust: observationTrust, from: "observation" as const } : trustOf(source)
    const trust = override !== undefined && Number.isFinite(override) ? clamp01(override) : read.trust
    const trustFrom: TrustFrom = override !== undefined && Number.isFinite(override) ? "what-if" : read.from
    const signed = sign * trust
    net += signed
    mass += Math.abs(signed)
    contributingLinks += 1
    terms.push({ ...base, trust, trustFrom, signed, mass: Math.abs(signed), skipped: false })
  }

  if (mass <= 0) {
    return { strength: 0.5, net, mass, contributingLinks, terms, K, direction: 0, confidence: 0 }
  }

  const direction = net / mass // ∈ [-1, +1]
  const confidence = mass / (mass + K) // ∈ [0, 1)
  const strength = clamp01(0.5 + 0.5 * direction * confidence)

  return { strength, net, mass, contributingLinks, terms, K, direction, confidence }
}

/** The strength and its sums, without the per-link terms. Same code as `explainBeliefStrength`. */
export function computeBeliefStrengthDetailed(
  belief: BeliefLike,
  linkedSources: SourceLike[],
  links: ItemLink[] = belief?.links ?? [],
  options: BeliefStrengthOptions = {},
): BeliefStrengthResult {
  const { strength, net, mass, contributingLinks } = explainBeliefStrength(belief, linkedSources, links, options)
  return { strength, net, mass, contributingLinks }
}

/**
 * Belief strength in [0, 1] derived from supporting vs refuting linked sources,
 * each weighted by stance and the source's `trust`. 0.5 means no net evidence.
 * See the module header for the full formula.
 */
export function computeBeliefStrength(
  belief: BeliefLike,
  linkedSources: SourceLike[],
  links: ItemLink[] = belief?.links ?? [],
  options: BeliefStrengthOptions = {},
): number {
  return computeBeliefStrengthDetailed(belief, linkedSources, links, options).strength
}
