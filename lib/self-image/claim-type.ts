/**
 * lib/self-image/claim-type.ts — The `claim` item type, a child of `belief` (pure)
 *
 * A self-claim is a Belief about you (`docs/BRAIN_MODEL_PLAN.md` §4–§5, slice S2). It inherits the Belief's
 * statement, strength, certainty, and `supported-by` / `refuted-by` links, and adds the fields that sort it:
 * which Me, which face, what kind, what order of abstraction, in what context, who made it, when it was seen.
 * The sentence lives in the Belief `statement`. Strength stays derived (`lib/belief-strength.ts`).
 */
import type { AttributeDefinition, ItemTypeDefinition } from "@/lib/types"
import { BELIEF_ATTR, BELIEF_TYPE_ID, withSecondBrainTypes } from "@/lib/second-brain-types"

export const CLAIM_TYPE_ID = "claim"

export const CLAIM_ATTR = {
  /** Belief statement: one sentence, no "is" of identity. */
  text: BELIEF_ATTR.statement,
  strength: BELIEF_ATTR.strength,
  me: "me",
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
} as const

export const ME_ROOTS = ["material", "social", "spiritual"] as const
export const FACES = ["told", "shown", "lived", "unsaid", "charged", "whole"] as const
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
] as const
export const CLAIM_ORDERS = ["said", "counted", "inferred"] as const
export const CLAIM_BY = ["told", "derived", "corrected"] as const
/** `proposed` shows with its evidence but feeds no answer yet (§7, Bohm). `rejected` is a tombstone. */
export const CLAIM_STATUSES = ["proposed", "held", "rejected"] as const

export type MeRoot = (typeof ME_ROOTS)[number]
export type Face = (typeof FACES)[number]
export type ClaimKind = (typeof CLAIM_KINDS)[number]
export type ClaimOrder = (typeof CLAIM_ORDERS)[number]
export type ClaimBy = (typeof CLAIM_BY)[number]
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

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
  select(CLAIM_ATTR.face, "Face", FACES),
  select(CLAIM_ATTR.kind, "Kind", CLAIM_KINDS),
  select(CLAIM_ATTR.order, "Order", CLAIM_ORDERS),
  { id: CLAIM_ATTR.index, name: "Holds in", type: "string" },
  select(CLAIM_ATTR.by, "By", CLAIM_BY),
  select(CLAIM_ATTR.status, "Status", CLAIM_STATUSES),
  { id: CLAIM_ATTR.seenFirst, name: "First seen", type: "string" },
  { id: CLAIM_ATTR.seenLast, name: "Last seen", type: "string" },
  { id: CLAIM_ATTR.etc, name: "Leaves out", type: "string" },
  { id: CLAIM_ATTR.standsOn, name: "Stands on", type: "multistring" },
]

export function getClaimTypeDefinition(): ItemTypeDefinition {
  return {
    id: CLAIM_TYPE_ID,
    name: "Self-claim",
    pluralName: "Self-claims",
    itemLabel: "self-claim",
    description:
      "Something seen about you: which Me and face it belongs to, how often, from when to when, and the rows it stands on. Strength comes from the evidence.",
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
      CLAIM_ATTR.face,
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

/** Source, Belief, then Self-claim, each added only when missing. Idempotent; user types are kept. */
export function withSelfImageTypes(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  const base = withSecondBrainTypes(existing)
  if (base.some((t) => t.id === CLAIM_TYPE_ID)) return base
  return [...base, getClaimTypeDefinition()]
}
