/**
 * lib/modas/claim-type.ts — The `claim` item type, a child of `belief` (pure)
 *
 * A self-claim is a Belief about you (`docs/BRAIN_MODEL_PLAN.md` §4–§5, slice S2). It inherits the Belief's
 * statement, strength, certainty, and `supported-by` / `refuted-by` links, and adds the fields that sort it:
 * which Me, what kind, what order of abstraction, in what context, who made it, when it was seen, and the sources it
 * stands on. Faces are filters over `sources` (`lib/modas/sources.ts`, M1b); the old `face` field stays readable.
 * The sentence lives in the Belief `statement`. Strength stays derived (`lib/belief-strength.ts`).
 */
import type { AttributeDefinition, ItemTypeDefinition } from "@/lib/types"
import { BELIEF_ATTR, BELIEF_TYPE_ID, withSecondBrainTypes } from "@/lib/second-brain-types"
import { withModaTypes } from "@/lib/modas/moda-type"

export const CLAIM_TYPE_ID = "claim"

export const CLAIM_ATTR = {
  /** Belief statement: one sentence, no "is" of identity. */
  text: BELIEF_ATTR.statement,
  strength: BELIEF_ATTR.strength,
  me: "me",
  /** Old rows only (before M1b). No reader writes it; faces are filters over `sources`. */
  face: "face",
  kind: "claimKind",
  order: "claimOrder",
  index: "index",
  by: "by",
  status: "claimStatus",
  seenFirst: "seenFirst",
  seenLast: "seenLast",
  etc: "etc",
  /** Ids of the claims an `inferred` claim stands on. */
  standsOn: "standsOn",
  /** `YYYY-MM-DD` the claim stopped holding, set by a **changed** correction (§11). It stays in history. */
  until: "until",
  /** `private`, `circle`, or `shareable` (§5). Unset reads as the default for its kind. */
  tier: "tier",
  /** Why a claim went back to `proposed`: something it stands on was corrected. Cleared when it is re-derived. */
  recheck: "recheck",
  /** On a correction you said: `wrong`, `changed`, `scoped`, or `off-limits` (`lib/correct/`). */
  correction: "correction",
  /** On an off-limits correction: the topic readers stop reading. */
  offTopic: "offTopic",
  /** On a correction you said: the ids of the claims it changed. */
  corrects: "corrects",
  /** The moda the claim belongs to (M2). Unset reads as the person's `self` moda. */
  modaId: "modaId",
  /** The evidence families the claim stands on (M1b, `lib/modas/sources.ts`). Faces are filters over these. */
  sources: "sources",
  /**
   * Sensors that were needed to place the claim, `sensorId|version` (M6). The trace is the live blame;
   * this is what remains after the trace is compacted. A sensor is never evidence.
   */
  viaSensors: "viaSensors",
} as const

export const ME_ROOTS = ["material", "social", "spiritual"] as const
/** Faces are filters over `sources` (M1b). `whole` is dropped: the top of a moda is its highest-order claims. */
export const FACES = ["told", "shown", "lived", "unsaid", "charged"] as const
/** Values old rows may hold in the `face` field. Kept so they still read and display. */
export const OLD_FACES = [...FACES, "whole"] as const
export const CLAIM_KINDS = [
  "likes",
  "dislikes",
  "wants",
  "values",
  "intends",
  "pattern",
  "relation",
  "plan",
  "state",
  "project-status",
  "disposition",
  /** A wonder you keep: "I wonder why Sundays feel heavy" (open loops, `lib/open-loops/`). */
  "question",
  /** A forecast of yours, scored right or wrong when it comes due (open loops). */
  "expects",
] as const
export const CLAIM_ORDERS = ["said", "counted", "inferred"] as const
export const CLAIM_BY = ["told", "derived", "corrected"] as const
/** `proposed` shows with its evidence but feeds no answer yet (§7, Bohm). `rejected` is a tombstone. */
export const CLAIM_STATUSES = ["proposed", "held", "rejected"] as const
export const CLAIM_TIERS = ["private", "circle", "shareable"] as const
export const CORRECTION_KINDS = ["wrong", "changed", "scoped", "off-limits"] as const

export type MeRoot = (typeof ME_ROOTS)[number]
export type Face = (typeof FACES)[number]
export type ClaimKind = (typeof CLAIM_KINDS)[number]
export type ClaimOrder = (typeof CLAIM_ORDERS)[number]
export type ClaimBy = (typeof CLAIM_BY)[number]
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]
export type ClaimTier = (typeof CLAIM_TIERS)[number]
export type CorrectionKind = (typeof CORRECTION_KINDS)[number]

const select = (id: string, name: string, options: readonly string[]): AttributeDefinition => ({
  id,
  name,
  type: "selection",
  optionSource: "manual",
  options: [...options],
})

const CLAIM_ATTRIBUTES: AttributeDefinition[] = [
  // `me` is free text: `material`, `spiritual`, or `social:<circle or person>`.
  { id: CLAIM_ATTR.me, name: "Me", type: "string" },
  select(CLAIM_ATTR.face, "Face (old)", OLD_FACES),
  select(CLAIM_ATTR.kind, "Kind", CLAIM_KINDS),
  select(CLAIM_ATTR.order, "Order", CLAIM_ORDERS),
  { id: CLAIM_ATTR.index, name: "Holds in", type: "string" },
  select(CLAIM_ATTR.by, "By", CLAIM_BY),
  select(CLAIM_ATTR.status, "Status", CLAIM_STATUSES),
  { id: CLAIM_ATTR.seenFirst, name: "First seen", type: "string" },
  { id: CLAIM_ATTR.seenLast, name: "Last seen", type: "string" },
  { id: CLAIM_ATTR.etc, name: "Leaves out", type: "string" },
  { id: CLAIM_ATTR.standsOn, name: "Stands on", type: "multistring" },
  { id: CLAIM_ATTR.until, name: "Held until", type: "string" },
  select(CLAIM_ATTR.tier, "Tier", CLAIM_TIERS),
  { id: CLAIM_ATTR.recheck, name: "Recheck", type: "string" },
  select(CLAIM_ATTR.correction, "Correction", CORRECTION_KINDS),
  { id: CLAIM_ATTR.offTopic, name: "Off-limits topic", type: "string" },
  { id: CLAIM_ATTR.corrects, name: "Corrects", type: "multistring" },
  { id: CLAIM_ATTR.modaId, name: "About", type: "string" },
  { id: CLAIM_ATTR.sources, name: "Sources", type: "multistring" },
  { id: CLAIM_ATTR.viaSensors, name: "Via sensors", type: "multistring" },
]

export function getClaimTypeDefinition(): ItemTypeDefinition {
  return {
    id: CLAIM_TYPE_ID,
    name: "Self-claim",
    pluralName: "Self-claims",
    itemLabel: "self-claim",
    description:
      "Something seen about you: which Me it belongs to, where it came from, how often, from when to when, and the rows it stands on. Strength comes from the evidence.",
    builtin: false,
    parentTypeId: BELIEF_TYPE_ID,
    color: "#7c6fb0",
    attributes: CLAIM_ATTRIBUTES,
    defaultAttributeValues: {
      [CLAIM_ATTR.index]: "always",
      [CLAIM_ATTR.status]: "proposed",
    },
    displayedAttributes: [
      CLAIM_ATTR.text,
      CLAIM_ATTR.me,
      CLAIM_ATTR.sources,
      CLAIM_ATTR.kind,
      CLAIM_ATTR.order,
      CLAIM_ATTR.index,
      CLAIM_ATTR.strength,
      CLAIM_ATTR.seenFirst,
      CLAIM_ATTR.seenLast,
      CLAIM_ATTR.status,
    ],
    detailPanels: ["details", "dependencies"],
    capabilities: { completable: false },
  }
}

/**
 * Source, Belief, Self-claim, then Moda, each added only when missing. A Self-claim type saved before a field was added
 * gets the missing fields appended; nothing it has is changed. Idempotent; user types are kept.
 */
export function withSelfImageTypes(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  const base = withSecondBrainTypes(existing)
  const at = base.findIndex((t) => t.id === CLAIM_TYPE_ID)
  if (at < 0) return withModaTypes([...base, getClaimTypeDefinition()])
  const have = new Set((base[at]!.attributes ?? []).map((a) => a.id))
  const missing = CLAIM_ATTRIBUTES.filter((a) => !have.has(a.id))
  if (!missing.length) return withModaTypes(base)
  const next = [...base]
  next[at] = { ...base[at]!, attributes: [...(base[at]!.attributes ?? []), ...missing] }
  return withModaTypes(next)
}
