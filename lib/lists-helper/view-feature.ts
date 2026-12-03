/**
 * lib/lists-helper/view-feature.ts — `view-feature`: hook a prebuilt feature onto a list's Default view (pure)
 *
 * The features are built in `lib/list-view-features/`; this tool only fills a kind's slots for one list and plans the
 * new `List.defaultView`. No item is touched. Add replaces a feature of the same label; remove takes one away.
 * `apply.ts` writes `Plan.listView.after` through `Port.updateList`; undo puts the old Default view back.
 */

import { sanitizeListDefaultView } from "@/lib/default-view-prefs"
import { composeListAttributes } from "@/lib/item-types"
import { VIEW_FEATURES, viewFeatureId, viewFeaturesOf, withViewFeature, withoutViewFeature } from "@/lib/list-view-features/catalog"
import { distinctTerms, termsOf } from "@/lib/list-view-features/semantic-search"
import type { AttributeDefinition, List, ListViewFeature, Task } from "@/lib/types"
import { titleOf } from "./resolve"
import { membersOf, onTest } from "./membership"
import type { Plan, ToolCall, ToolResult, World } from "./types"

/** Attribute types whose values split into terms a search can read. */
const SEARCHABLE = new Set(["string", "multistring", "selection", "link", "list"])

/** Every attribute the list's items can hold: the list and its types, then definitions kept on its items. */
export function listAttributeDefs(w: World, list: List): AttributeDefinition[] {
  const byId = new Map<string, AttributeDefinition>()
  for (const d of composeListAttributes(list, w.types)) byId.set(d.id, d)
  const on = onTest(w, list.id)
  for (const t of w.tasks) {
    if (!on(t)) continue
    for (const d of t.itemAttributeDefinitions ?? []) if (d?.id && !byId.has(d.id)) byId.set(d.id, d)
  }
  return [...byId.values()]
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
const singular = (s: string) => s.replace(/(?:es|s)$/, "")

/**
 * The attribute named by these words: exact name or id, then singular / plural, then the one name that holds every
 * word. Several or none: the closest names, to offer as keys.
 */
export function resolveAttribute(defs: readonly AttributeDefinition[], words: string): { ok: true; def: AttributeDefinition } | { ok: false; options: string[] } {
  const q = norm(words)
  const exact = defs.filter((d) => norm(d.name ?? "") === q || d.id === words.trim() || norm(d.id) === q)
  if (exact.length === 1) return { ok: true, def: exact[0]! }
  const sq = q.split(" ").map(singular).join(" ")
  const sing = defs.filter((d) => norm(d.name ?? "").split(" ").map(singular).join(" ") === sq)
  if (sing.length === 1) return { ok: true, def: sing[0]! }
  const qw = sq.split(" ").filter(Boolean)
  const every = defs.filter((d) => {
    const nw = norm(d.name ?? "").split(" ").map(singular)
    return qw.every((x) => nw.some((y) => y === x || (x.length >= 3 && y.startsWith(x))))
  })
  if (every.length === 1) return { ok: true, def: every[0]! }
  const pool = every.length ? every : defs.filter((d) => qw.some((x) => norm(d.name ?? "").includes(x)))
  return { ok: false, options: [...new Set(pool.map((d) => d.name).filter(Boolean))].slice(0, 6) }
}

function itemsOn(w: World, listId: string): Task[] {
  return membersOf(w, listId).filter((t) => !t.stepOf)
}

export function viewFeature(w: World, c: Extract<ToolCall, { tool: "view-feature" }>): ToolResult {
  const list = w.lists.find((l) => l.id === c.listId)
  if (!list) return { kind: "error", text: "That list is gone." }
  const prefs = sanitizeListDefaultView(list.defaultView)
  const had = viewFeaturesOf(prefs)
  const items = itemsOn(w, list.id)

  if (c.op === "remove") {
    const gone = had.find((f) => f.id === c.featureId)
    if (!gone) return { kind: "error", text: `"${list.name}" has no feature like that. It has ${had.length ? had.map((f) => `"${f.label}"`).join(", ") : "none"}.` }
    const after: List = { ...list, defaultView: sanitizeListDefaultView({ ...prefs, features: withoutViewFeature(had, gone.id) }) }
    return { kind: "plan", plan: base(list, after, {
      title: `Remove "${gone.label}" from "${list.name}"`,
      summary: [`The "${gone.label}" bar leaves the top of Default view. Items and their values stay as they are.`],
      impacts: [{ count: 1, label: "search bar taken off Default view" }],
      samples: [],
      warnings: [],
      trace: [`"${list.name}" has ${had.length} view feature(s); removing "${gone.label}".`],
    }) }
  }

  const spec = VIEW_FEATURES[c.kind]
  const defs = listAttributeDefs(w, list)
  const def = defs.find((d) => d.id === c.attributeId)
  if (!def) return { kind: "error", text: `"${list.name}" has no attribute with id ${c.attributeId}.` }
  if (def.type && !SEARCHABLE.has(String(def.type))) return { kind: "error", text: `"${def.name}" holds ${def.type} values, which have no words to search by meaning. Pick a text attribute.` }
  const feature: ListViewFeature = { id: viewFeatureId(c.label), kind: c.kind, label: c.label.trim(), attributeId: def.id }
  const replaced = had.find((f) => f.label.toLowerCase() === feature.label.toLowerCase() || f.id === feature.id)
  if (replaced && replaced.attributeId === feature.attributeId && replaced.kind === feature.kind) {
    return { kind: "answer", text: `"${list.name}" already has "${replaced.label}" over ${def.name}. Nothing to change.` }
  }
  const nextFeatures = withViewFeature(had, feature)
  if (nextFeatures.length > 8) return { kind: "error", text: `"${list.name}" already has 8 view features. Remove one first.` }
  const after: List = { ...list, defaultView: sanitizeListDefaultView({ ...prefs, features: nextFeatures }) }
  const holding = items.filter((t) => termsOf(t.attributes?.[def.id]).length > 0)
  const terms = distinctTerms(items, def.id)
  const warnings: string[] = []
  if (!holding.length) warnings.push(`No item on "${list.name}" holds ${def.name} yet, so the bar will rank nothing until some do.`)
  else if (holding.length < items.length) warnings.push(`${items.length - holding.length} of ${items.length} items have no ${def.name}; they stay below the ranked ones.`)
  if (replaced) warnings.push(`Replaces the "${replaced.label}" bar that searched ${defs.find((d) => d.id === replaced.attributeId)?.name ?? replaced.attributeId}.`)
  warnings.push("Ranks by meaning when the local embedding model (nomic-embed-text) answers, and by words when it does not.")
  return { kind: "plan", plan: base(list, after, {
    title: `Add "${feature.label}" to "${list.name}"`,
    summary: [
      `A search bar labelled "${feature.label}" at the top of "${list.name}" in Default view.`,
      `Typing ranks the items by how closely their ${def.name} mean the words. While it is on, ${def.name} sits right after the name and each term shows how hard it was hit; more hits rank higher.`,
      `${spec.title} is prebuilt; this only fills its slots: label "${feature.label}", attribute ${def.name}.`,
    ],
    impacts: [
      { count: 1, label: "search bar on Default view" },
      { count: holding.length, label: `items with ${def.name} to rank` },
      { count: terms.length, label: `distinct ${def.name} terms` },
    ],
    samples: holding.slice(0, 8).map((t) => `${titleOf(t)} · ${termsOf(t.attributes?.[def.id]).slice(0, 3).join(" · ")}`),
    warnings,
    trace: [
      `Feature kind ${c.kind}; slots label "${feature.label}", attribute "${def.name}" (${def.id}, ${def.type ?? "text"}).`,
      `"${list.name}": ${items.length} items, ${holding.length} hold ${def.name}, ${terms.length} distinct terms.`,
      `Default view has ${had.length} feature(s) now; ${replaced ? "this replaces one" : "this adds one"}.`,
    ],
  }) }
}

function base(before: List, after: List, p: Pick<Plan, "title" | "summary" | "impacts" | "samples" | "warnings" | "trace">): Plan {
  return {
    tool: "view-feature",
    ...p,
    oneTime: false,
    changes: [],
    listView: { before, after },
    total: 1,
    signature: JSON.stringify({ list: before.id, was: before.defaultView?.features ?? null, now: after.defaultView?.features ?? null }),
  }
}

/** The feature on this list whose label best fits the words, for "remove the X search". */
export function findViewFeature(list: List, words: string): ListViewFeature | undefined {
  const had = viewFeaturesOf(sanitizeListDefaultView(list.defaultView))
  const q = norm(words).replace(/\b(?:search|bar|the)\b/g, " ").replace(/\s+/g, " ").trim()
  if (!q) return had.length === 1 ? had[0] : undefined
  return (
    had.find((f) => norm(f.label) === norm(words)) ??
    had.find((f) => norm(f.label).replace(/\bsearch\b/g, "").trim() === q) ??
    had.find((f) => q.split(" ").every((x) => norm(f.label).includes(x)))
  )
}
