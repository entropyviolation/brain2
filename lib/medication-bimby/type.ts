/**
 * lib/medication-bimby/type.ts — Built-in **Medication** item type
 *
 * One item per medicine or substance a person takes. Its title is the name as their own logs spell it; other
 * names they use ("addy" for a stimulant, a brand for a generic) go in `medNames`. Dose logs point at it with
 * `TimeEntry.medicationId`. Notes, told claims, review answers and other items that name it are linked
 * `mentioned-by` from it. `medLinkSeen` remembers every item ever linked, so a link the person removes is not
 * put back.
 *
 * Pure + serializable. Registered via `withMedicationType()` in `lib/item-types.ts`. No medicine is named here:
 * names come from the person's own logs and items.
 */
import type { AttributeDefinition, ItemTypeDefinition } from "@/lib/types"

export const MEDICATION_TYPE_ID = "medication"

export const MED_ATTR = {
  /** Other names the person says it by. Matched like the title. */
  names: "medNames",
  /** Free text: "10 mg", "one tablet". */
  usualDose: "medUsualDose",
  /** Item ids ever linked from this medication, so a removed link stays removed. */
  seen: "medLinkSeen",
} as const

const MED_ATTRIBUTES: AttributeDefinition[] = [
  { id: MED_ATTR.names, name: "Also called", type: "multistring" },
  { id: MED_ATTR.usualDose, name: "Usual dose", type: "string" },
  { id: MED_ATTR.seen, name: "Linked before", type: "multistring" },
]

export function getMedicationTypeDefinition(): ItemTypeDefinition {
  return {
    id: MEDICATION_TYPE_ID,
    name: "Medication",
    pluralName: "Medications",
    itemLabel: "medication",
    description: "A medicine or substance you take. Collects every dose you log, and the notes, claims and review answers that name it.",
    builtin: true,
    color: "#5f7f99",
    attributes: MED_ATTRIBUTES,
    displayedAttributes: [MED_ATTR.names, MED_ATTR.usualDose],
    detailPanels: ["details", "body", "dependencies"],
    capabilities: { completable: false },
  }
}

/** Idempotent: appends Medication when missing. */
export function withMedicationType(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  if (existing.some((t) => t.id === MEDICATION_TYPE_ID)) return existing
  return [...existing, getMedicationTypeDefinition()]
}
