/**
 * lib/operation-setup/pack.ts — Pick one pack, or ask when two fit
 *
 * Closed list only (`PACK_IDS`). A line that fits none is Blank. Two signals
 * become one question with a tap key per pack. No pack name is invented.
 */

import { PACK_LABEL, type PackId, type SetupChoice } from "./types"

const SIGNALS: Record<Exclude<PackId, "blank">, RegExp> = {
  gift: /\b(?:gifts?|presents?)\b/i,
  bureaucracy: /\b(?:clinic|dentist|paperwork|visa|braces|insurance|consult)\b/i,
  release: /\b(?:album|songs?|demos?|tracks?|\bep\b|releases?)\b/i,
  software: /\b(?:repo|github|software|beta|redesign|coding|codebase)\b/i,
  trip: /\b(?:trips?|flights?|hotels?|itinerary|packing)\b/i,
  merch: /\b(?:merch|hoodies?|skus?|totes?|bandanas?)\b/i,
  paid: /\b(?:invoices?|billable|paid\s+job|deliverables?)\b/i,
  rooms: /\b(?:\brooms?\b|closet)\b/i,
}

export type PackPick =
  | { kind: "pack"; pack: PackId }
  | { kind: "ask"; packs: PackId[]; ask: string; choices: SetupChoice[] }

/** Packs the dump fits, in list order. Blank is never a competitor. */
export function packsThatFit(text: string): PackId[] {
  return (Object.keys(SIGNALS) as Exclude<PackId, "blank">[]).filter((id) => SIGNALS[id].test(text))
}

export function pickPack(text: string): PackPick {
  const packs = packsThatFit(text)
  if (packs.length === 0) return { kind: "pack", pack: "blank" }
  if (packs.length === 1) return { kind: "pack", pack: packs[0]! }
  const choices = packs.map((id) => ({ label: PACK_LABEL[id], text: id }))
  const names = packs.map((id) => PACK_LABEL[id])
  const ask = `This could be ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}. Which pack?`
  return { kind: "ask", packs, ask, choices }
}
