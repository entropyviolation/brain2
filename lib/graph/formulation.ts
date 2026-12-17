/**
 * lib/graph/formulation.ts — The formulation (GS-5)
 *
 * One noun the rest of the evidence graph points at: a dated sentence, an
 * author (you, or a named BIMBY), and a role of inference or belief. Strength
 * is computed (`lib/belief-strength.ts`). It is not a trust score and not a
 * number a model invents.
 *
 * An edge is addressed `link:<ItemLink.id>` (KG-D7). A file resource uses the
 * same prefix with an id that starts `link_`; that is a file, not an edge.
 *
 * Ending sets `until` and keeps the sentence and its dates. Merging is a
 * `same-as` you accept elsewhere: evidence links move onto the survivor, and
 * the retired wording stays.
 */
import type { AttributeDefinition, AttributeValue, ItemLink, ItemTypeDefinition, LinkStance } from "@/lib/types"
import { hasLink, makeLink, setLinkStance } from "@/lib/links"

export const FORMULATION_TYPE_ID = "formulation"

export const FORMULATION_ROLES = ["belief", "inference"] as const
export type FormulationRole = (typeof FORMULATION_ROLES)[number]

export const FORMULATION_ATTR = {
  statement: "statement",
  role: "formulationRole",
  /** Empty means you. A BIMBY writes its name. */
  author: "author",
  /** Local `YYYY-MM-DD` the sentence was stated. */
  stated: "stated",
  /** Local `YYYY-MM-DD` the sentence stopped holding. The item stays. */
  until: "until",
  /** Sleep, recall, and reviewers may cite a pinned sentence. They may not reword it. */
  pinned: "pinned",
  /** Display cache of the computed strength. The sheet is the source of truth. */
  strength: "strength",
} as const

const EVIDENCE = new Set(["supported-by", "refuted-by", "supports", "refutes"])

/**
 * `link:<id>` is one edge. `link:link_…` is a file resource, not an edge. An id with a colon is a
 * key, not an edge (the Gardener's `link:<source>:<relation>:<target>`, a Hunch's pair).
 */
const EDGE_ADDRESS = /^link:(?!link_)([^:\s]+)$/

export function edgeAddress(linkId: string): string {
  return `link:${linkId}`
}

export function parseEdgeAddress(address: string): string | null {
  const match = EDGE_ADDRESS.exec(address.trim())
  return match?.[1] || null
}

export function isEdgeAddress(address: string): boolean {
  return parseEdgeAddress(address) !== null
}

export function findEdge(
  items: readonly { id: string; links?: readonly ItemLink[] }[],
  address: string,
): { itemId: string; link: ItemLink } | null {
  const id = parseEdgeAddress(address)
  if (!id) return null
  for (const item of items) {
    const link = item.links?.find((row) => row.id === id)
    if (link) return { itemId: item.id, link }
  }
  return null
}

/** An edge still holds when it has no end date, or the end date is after `today`. */
export function linkHolds(link: Pick<ItemLink, "until">, today: string): boolean {
  return !link.until || link.until > today
}

function str(value: AttributeValue | undefined): string {
  return typeof value === "string" ? value.trim() : ""
}

export interface FormulationItem {
  id: string
  type?: string
  title?: string
  attributes?: Record<string, AttributeValue>
  links?: ItemLink[]
}

export interface Formulation {
  id: string
  title: string
  statement: string
  role: FormulationRole
  author: string
  stated: string
  until: string
  pinned: boolean
}

export function isFormulation(item: Pick<FormulationItem, "type">): boolean {
  return item.type === FORMULATION_TYPE_ID
}

export function readFormulation(item: FormulationItem): Formulation | null {
  if (!isFormulation(item)) return null
  const attrs = item.attributes ?? {}
  const role = str(attrs[FORMULATION_ATTR.role])
  return {
    id: item.id,
    title: item.title?.trim() || str(attrs[FORMULATION_ATTR.statement]) || item.id,
    statement: str(attrs[FORMULATION_ATTR.statement]) || item.title?.trim() || "",
    role: role === "inference" ? "inference" : "belief",
    author: str(attrs[FORMULATION_ATTR.author]),
    stated: str(attrs[FORMULATION_ATTR.stated]),
    until: str(attrs[FORMULATION_ATTR.until]),
    pinned: attrs[FORMULATION_ATTR.pinned] === true,
  }
}

/** A sentence still answers when it has no end date, or the end date is after `today`. */
export function sentenceHolds(item: Pick<FormulationItem, "attributes">, today: string): boolean {
  const until = str(item.attributes?.[FORMULATION_ATTR.until])
  return !until || until > today
}

/**
 * Close a sentence on `date`. The statement, the stated date, and the evidence
 * links stay. Once closed, it stops counting as evidence for anything that cites
 * it (`lib/belief-strength.ts`), and drops out of the unsupported-belief lists
 * (`graph-quality.ts`, `pattern-questions.ts`). Self-claims use `claimHolds`.
 */
export function endSentence<T extends FormulationItem>(item: T, date: string): T {
  return {
    ...item,
    attributes: { ...item.attributes, [FORMULATION_ATTR.until]: date },
  }
}

export interface FormulationMerge {
  survivor: FormulationItem
  retired: FormulationItem
}

/**
 * Two formulations that are the same claim. Evidence links move onto the
 * survivor. The retired wording stays, with `until` set when it had none.
 * The survivor gains `same-as` the retired item. Nothing is deleted.
 */
export function mergeFormulations(survivor: FormulationItem, retired: FormulationItem, today: string): FormulationMerge | { error: string } {
  if (survivor.id === retired.id) return { error: "A formulation cannot merge with itself." }
  const have = survivor.links ?? []
  const copied: ItemLink[] = []
  for (const link of retired.links ?? []) {
    if (!EVIDENCE.has(link.relation)) continue
    if (hasLink(have, link.relation, link.targetId) || copied.some((row) => row.relation === link.relation && row.targetId === link.targetId)) continue
    const next = makeLink(link.relation, link.targetId)
    copied.push(link.stance ? setLinkStance(next, link.stance as LinkStance) : next)
  }
  const same = hasLink(have, "same-as", retired.id) ? [] : [makeLink("same-as", retired.id)]
  const until = str(retired.attributes?.[FORMULATION_ATTR.until]) || today
  return {
    survivor: { ...survivor, links: [...have, ...copied, ...same] },
    retired: endSentence(retired, until),
  }
}

/** Types that hold one dated sentence: a formulation, a belief, a self-claim. All end with `until`. */
const SENTENCE_TYPE_IDS = new Set([FORMULATION_TYPE_ID, "belief", "claim"])

export function isSentenceItem(item: Pick<FormulationItem, "type"> | null | undefined): boolean {
  return !!item?.type && SENTENCE_TYPE_IDS.has(item.type)
}

/**
 * The merge a new `same-as` link carries, from any door (Graph Inbox, an item's
 * Links tab, the Gardener). Null when the link is not `same-as`, either side is
 * not a sentence, or both are the same item: then it is a plain link.
 */
export function sameAsMerge(source: FormulationItem, relation: string, target: FormulationItem | null | undefined, today: string): FormulationMerge | null {
  if (relation !== "same-as" || !target || !isSentenceItem(source) || !isSentenceItem(target)) return null
  const merged = mergeFormulations(source, target, today)
  return "error" in merged ? null : merged
}

const select = (id: string, name: string, options: readonly string[]): AttributeDefinition => ({
  id,
  name,
  type: "selection",
  optionSource: "manual",
  options: [...options],
})

const FORMULATION_ATTRIBUTES: AttributeDefinition[] = [
  { id: FORMULATION_ATTR.statement, name: "Statement", type: "string" },
  select(FORMULATION_ATTR.role, "Role", FORMULATION_ROLES),
  { id: FORMULATION_ATTR.author, name: "Author", type: "string" },
  { id: FORMULATION_ATTR.stated, name: "Stated", type: "string" },
  { id: FORMULATION_ATTR.until, name: "Ended", type: "string" },
  { id: FORMULATION_ATTR.pinned, name: "Pinned", type: "boolean", booleanDisplay: "switch" },
  { id: FORMULATION_ATTR.strength, name: "Strength", type: "number", allowFloat: true },
]

export function getFormulationTypeDefinition(): ItemTypeDefinition {
  return {
    id: FORMULATION_TYPE_ID,
    name: "Formulation",
    pluralName: "Formulations",
    itemLabel: "formulation",
    description:
      "A dated sentence. You or a named BIMBY wrote it, as a belief or an inference. Its strength is computed from the evidence links. Ending it keeps the sentence and the dates.",
    builtin: false,
    color: "#3d6b8a",
    attributes: FORMULATION_ATTRIBUTES,
    defaultAttributeValues: {
      [FORMULATION_ATTR.role]: "belief",
      [FORMULATION_ATTR.pinned]: false,
    },
    displayedAttributes: [
      FORMULATION_ATTR.statement,
      FORMULATION_ATTR.role,
      FORMULATION_ATTR.author,
      FORMULATION_ATTR.stated,
      FORMULATION_ATTR.until,
      FORMULATION_ATTR.pinned,
    ],
    detailPanels: ["details", "dependencies"],
    capabilities: { completable: false },
    rules: [
      {
        id: "formulation-require-statement",
        name: "Formulation statement is required",
        trigger: "validate",
        action: {
          kind: "require",
          field: FORMULATION_ATTR.statement,
          message: "A formulation needs a statement.",
        },
      },
    ],
  }
}

/** Append the Formulation type when it is missing. Existing types stay as they are. */
export function withFormulationType(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  if (existing.some((type) => type.id === FORMULATION_TYPE_ID)) return existing
  return [...existing, getFormulationTypeDefinition()]
}
