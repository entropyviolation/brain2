/**
 * lib/list-view-features/catalog.ts — Prebuilt features a list's Default display can wear (pure)
 *
 * A feature is built once, in code, and hooked onto a list by filling a few slots. The Lists BIMBY only picks a kind
 * and fills its slots (a label, an attribute, or the values a hide button matches); everything a feature does lives
 * here and in its engine file. Stored on `List.defaultView.features`. Plan: `lib/list-view-features/README.md`.
 */

import {
  LIST_VIEW_FEATURE_KINDS,
  type ListDefaultView,
  type ListViewFeature,
  type ListViewFeatureKind,
  type ListViewFeatureMatch,
} from "@/lib/types"

export interface ViewFeatureSpec {
  kind: ListViewFeatureKind
  /** Name in the BIMBY's help and plans. */
  title: string
  /** One sentence: what it does on the list. */
  does: string
  /** Slot names a request fills. */
  slots: readonly string[]
  /** Label used when the request names none. */
  defaultLabel: (attributeName: string) => string
}

export const VIEW_FEATURES: Record<ListViewFeatureKind, ViewFeatureSpec> = {
  "semantic-search": {
    kind: "semantic-search",
    title: "Semantic search",
    does: "A labelled search bar at the top of Default view. Typing ranks the rows by how closely the terms of one attribute mean the words typed; the attribute moves next to the name and each term shows how hard it was hit.",
    slots: ["label", "attribute"],
    defaultLabel: (name) => `Semantic ${name} Search`,
  },
  "hide-toggle": {
    kind: "hide-toggle",
    title: "Hide toggle",
    does: "A button at the top of Default view. Pressed, it hides rows whose attributes equal the values you named (every value must hold) and its legend swaps. Pressed again, the rows come back.",
    slots: ["label", "showLabel", "matches"],
    defaultLabel: (name) => `Hide ${name}`,
  },
}

export function isViewFeatureKind(value: unknown): value is ListViewFeatureKind {
  return typeof value === "string" && (LIST_VIEW_FEATURE_KINDS as readonly string[]).includes(value)
}

function cleanMatch(raw: unknown): ListViewFeatureMatch | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const attributeId = typeof r.attributeId === "string" ? r.attributeId.trim() : ""
  const value = typeof r.value === "string" ? r.value.trim().slice(0, 120) : ""
  if (!attributeId || !value) return null
  return { attributeId, value }
}

/** Keep only well-formed features, one per id, at most 8. Undefined when none are left. */
export function sanitizeViewFeatures(value: unknown): ListViewFeature[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: ListViewFeature[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue
    const r = raw as Record<string, unknown>
    const id = typeof r.id === "string" ? r.id.trim() : ""
    const label = typeof r.label === "string" ? r.label.trim().slice(0, 80) : ""
    if (!id || !label || seen.has(id) || !isViewFeatureKind(r.kind)) continue
    if (r.kind === "hide-toggle") {
      const matches = (Array.isArray(r.matches) ? r.matches : []).map(cleanMatch).filter((m): m is ListViewFeatureMatch => !!m)
      const unique = matches.filter((m, i) => matches.findIndex((x) => x.attributeId === m.attributeId && x.value.toLowerCase() === m.value.toLowerCase()) === i)
      if (!unique.length) continue
      const showLabel = typeof r.showLabel === "string" ? r.showLabel.trim().slice(0, 80) : ""
      seen.add(id)
      out.push({ id, kind: "hide-toggle", label, attributeId: unique[0]!.attributeId, matches: unique, ...(showLabel ? { showLabel } : {}) })
    } else {
      const attributeId = typeof r.attributeId === "string" ? r.attributeId.trim() : ""
      if (!attributeId) continue
      seen.add(id)
      out.push({ id, kind: r.kind, label, attributeId })
    }
    if (out.length >= 8) break
  }
  return out.length ? out : undefined
}

export function viewFeaturesOf(prefs: ListDefaultView | undefined): ListViewFeature[] {
  return sanitizeViewFeatures(prefs?.features) ?? []
}

/** A stable id from the label: "Semantic Subject Search" → "semantic-subject-search". */
export function viewFeatureId(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "feature"
}

/** The features with this one put in. One of the same label (case aside) is replaced in place. */
export function withViewFeature(features: readonly ListViewFeature[], feature: ListViewFeature): ListViewFeature[] {
  const at = features.findIndex((f) => f.label.toLowerCase() === feature.label.toLowerCase() || f.id === feature.id)
  if (at < 0) return [...features, feature]
  return features.map((f, i) => (i === at ? feature : f))
}

export function withoutViewFeature(features: readonly ListViewFeature[], id: string): ListViewFeature[] {
  return features.filter((f) => f.id !== id)
}
