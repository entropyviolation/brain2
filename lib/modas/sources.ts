/**
 * lib/modas/sources.ts — Where a claim came from, and faces as filters over it (M1b, pure)
 *
 * `docs/MODELS_AND_SENSORS_PLAN.md` "Faces: the change". A claim stores `sources`: the evidence families it
 * stands on. Faces are no longer stored. Each face is a filter over `sources` (and, for unsaid, strength), and a
 * claim can pass several. `whole` is not a face any more: the top of a moda is its highest-order claims.
 *
 * Sources come from the evidence addresses a claim links (`lib/stream/stream.ts`, `lib/graph/vault-graph.ts`),
 * so no reader sets them by hand:
 * `message:bim:` told (a line you said) · other `message:` text (hub ingest) · `block:ps-messages-` and
 * `block:ps-calls-` text · other `block:`, `habit:`, `activity:`, `item:`, `day:`…`year:` counted ·
 * `statement:` spend · `place:` place · `calendar:` calendar · anything else (an item id) item.
 * Two sources are not addresses. A claim you said yourself (`by` told or corrected) also stands on `told`. A
 * claim about a charged Thread names `charge` (the charge reader passes it). `outward` has no reader yet.
 *
 * Old rows: stored `sources` win. A row without them derives them from its evidence and `by`. Only when that gives
 * nothing does the old `face` guess (told → told, lived → counted, shown → outward, charged → charge). A stored
 * `charged` face always adds `charge`, since evidence cannot show it. The M1 audit found stored faces wrong for
 * every claim (text rows stored as told), so evidence comes before the old face.
 */
import type { AttributeValue, ItemLink } from "@/lib/types"
import { FACES, type ClaimBy, type Face } from "@/lib/modas/claim-type"

export const CLAIM_SOURCES = ["told", "text", "counted", "spend", "place", "calendar", "outward", "charge", "item"] as const
export type ClaimSource = (typeof CLAIM_SOURCES)[number]

/** Sources that make a claim lived: rows the Stream counts. */
export const LIVED_SOURCES: ReadonlySet<ClaimSource> = new Set(["counted", "text", "spend", "place", "calendar"])

/** Strength at or above which a lived claim with no told source reads unsaid. A setting's default. */
export const UNSAID_MIN = 0.7

/** The source family of one evidence address. */
export function sourceOfAddress(address: string): ClaimSource {
  if (address.startsWith("message:bim:")) return "told"
  if (address.startsWith("message:")) return "text"
  if (address.startsWith("block:ps-messages-") || address.startsWith("block:ps-calls-")) return "text"
  if (/^(block|habit|activity|item|day|week|month|season|year):/.test(address)) return "counted"
  if (address.startsWith("statement:")) return "spend"
  if (address.startsWith("place:")) return "place"
  if (address.startsWith("calendar:")) return "calendar"
  return "item"
}

const ORDER = new Map<string, number>(CLAIM_SOURCES.map((s, i) => [s, i]))
const isSource = (s: string): s is ClaimSource => ORDER.has(s)

/** Unique and in vocabulary order, so two reads of one claim compare equal. */
export function normalizeSources(list: Iterable<string>): ClaimSource[] {
  return [...new Set([...list].filter(isSource))].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!)
}

/**
 * The sources a claim stands on: its evidence addresses (supporting and refuting), `told` when you said it
 * yourself, and any `extra` a reader names that no address shows (`charge`, `outward`).
 */
export function deriveSources(input: { addresses: readonly string[]; by?: ClaimBy; extra?: readonly ClaimSource[] }): ClaimSource[] {
  const out: string[] = input.addresses.filter((a) => a.trim()).map(sourceOfAddress)
  if (input.by === "told" || input.by === "corrected") out.push("told")
  out.push(...(input.extra ?? []))
  return normalizeSources(out)
}

/** The old stored face, as a guess at sources. `unsaid` and `whole` say nothing about where a claim came from. */
export function sourcesOfOldFace(face: string): ClaimSource[] {
  if (face === "told") return ["told"]
  if (face === "lived") return ["counted"]
  if (face === "shown") return ["outward"]
  if (face === "charged") return ["charge"]
  return []
}

/** A claim's sources as read from an item: stored first, then evidence and `by`, then the old face. */
export function readSources(input: { stored: AttributeValue | undefined; evidence: readonly ItemLink[]; by: ClaimBy; oldFace?: string }): ClaimSource[] {
  if (Array.isArray(input.stored)) {
    const stored = normalizeSources((input.stored as unknown[]).map(String))
    if (stored.length) return stored
  }
  const derived = deriveSources({ addresses: input.evidence.map((l) => l.targetId), by: input.by })
  const old = input.oldFace ?? ""
  if (!derived.length) return sourcesOfOldFace(old)
  return old === "charged" ? normalizeSources([...derived, "charge"]) : derived
}

// ── Faces as filters ─────────────────────────────────────────────────────────

type Sourced = { sources: readonly ClaimSource[] }

export const isTold = (c: Sourced): boolean => c.sources.includes("told")
export const isLived = (c: Sourced): boolean => c.sources.some((s) => LIVED_SOURCES.has(s))
export const isShown = (c: Sourced): boolean => c.sources.includes("outward")
export const isCharged = (c: Sourced): boolean => c.sources.includes("charge")

export interface UnsaidOptions {
  /** The person's threshold; default `UNSAID_MIN`. */
  min?: number
  /** True when a told claim on the same subject and index says otherwise. The caller decides; default false. */
  conflictsWithTold?: boolean
}

/**
 * Lived, at least `min` strong, and either never told or at odds with a told claim. A source pattern only: never
 * shown uninvited (§17), never named anything but unsaid.
 */
export function isUnsaid(c: Sourced, strength: number, opts: UnsaidOptions = {}): boolean {
  return isLived(c) && strength >= (opts.min ?? UNSAID_MIN) && (!isTold(c) || !!opts.conflictsWithTold)
}

/** Does a claim pass one face's filter? Without a strength, unsaid never passes. */
export function passesFace(c: Sourced, face: Face, strength?: number, opts: UnsaidOptions = {}): boolean {
  switch (face) {
    case "told":
      return isTold(c)
    case "lived":
      return isLived(c)
    case "shown":
      return isShown(c)
    case "charged":
      return isCharged(c)
    case "unsaid":
      return strength != null && isUnsaid(c, strength, opts)
  }
}

/** Every face a claim passes, in `FACES` order. */
export function facesOf(c: Sourced, strength?: number, opts: UnsaidOptions = {}): Face[] {
  return FACES.filter((f) => passesFace(c, f, strength, opts))
}

/**
 * One face for a screen that shows a single tag (snapshots, the running-self sheet). Charged, then told, shown,
 * lived. Never unsaid: that needs strength and an invitation. A claim with no source reads lived, as before.
 */
export function faceTag(c: Sourced): Face {
  if (isCharged(c)) return "charged"
  if (isTold(c)) return "told"
  if (isShown(c)) return "shown"
  return "lived"
}
