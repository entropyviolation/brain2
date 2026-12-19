/**
 * lib/lists-helper/list-link.ts — `list-link`: items on one list also join another (pure)
 *
 * "All items added to Groceries should be added to this list as well." Three answers, asked when the line does
 * not say: **now** puts today's items on the list once (no lasting link); **both** makes a connected-list link
 * (`List.linkedTargetListIds`, `components/Lists/LIST_LINKS.md`), which takes today's items and every later one;
 * **future** makes the same link but first opts today's items out of it (`Task.listMembershipExclusions`), so only
 * items added from here on join. Adding an opted-out item by hand clears its opt-out, as for any manual add.
 * Items are never taken off a list. Undo removes the link and puts each item's lists back.
 */

import { isLinkableListId } from "@/lib/list-links"
import { membersOf } from "./membership"
import { titleOf } from "./resolve"
import type { ItemChange, Plan, ToolCall, ToolResult, World } from "./types"

type LinkCall = Extract<ToolCall, { tool: "list-link" }>

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function listLink(w: World, c: LinkCall): ToolResult {
  const src = w.lists.find((l) => l.id === c.sourceListId)
  const dest = w.lists.find((l) => l.id === c.targetListId)
  if (!src || !dest) return { kind: "error", text: "One of those lists is gone." }
  if (src.id === dest.id) return { kind: "error", text: "That is the same list." }
  if (c.when !== "now" && (!isLinkableListId(src.id) || !isLinkableListId(dest.id))) return { kind: "error", text: `"${src.name}" or "${dest.name}" fills itself, so it cannot be linked. Say "just the ones there now" to copy today's items once.` }
  const linked = (src.linkedTargetListIds ?? []).includes(dest.id)
  if (linked && c.when !== "now") return { kind: "answer", text: `Every item on "${src.name}" already joins "${dest.name}".` }

  const items = membersOf(w, src.id).filter((t) => !t.stepOf)
  const missing = items.filter((t) => !(t.lists ?? []).includes(dest.id))
  const changes: ItemChange[] = []
  const summary: string[] = []
  const warnings: string[] = []
  if (c.when === "now") {
    for (const t of missing) {
      const patch: Record<string, unknown> = { lists: [...(t.lists ?? []), dest.id] }
      const before: Record<string, unknown> = { lists: t.lists }
      if ((t.listMembershipExclusions ?? []).includes(dest.id)) {
        patch.listMembershipExclusions = (t.listMembershipExclusions ?? []).filter((id) => id !== dest.id)
        before.listMembershipExclusions = t.listMembershipExclusions ?? null
      }
      changes.push({ id: t.id, title: titleOf(t), patch, before, note: `joins "${dest.name}"` })
    }
    if (!changes.length) return { kind: "answer", text: `Every item on "${src.name}" is already on "${dest.name}".` }
    summary.push(`The ${plural(changes.length, "item")} on "${src.name}" today also go on "${dest.name}". Items added to "${src.name}" later do not.`)
  } else if (c.when === "future") {
    for (const t of missing) {
      if ((t.listMembershipExclusions ?? []).includes(dest.id)) continue
      changes.push({ id: t.id, title: titleOf(t), patch: { listMembershipExclusions: [...(t.listMembershipExclusions ?? []), dest.id] }, before: { listMembershipExclusions: t.listMembershipExclusions ?? null }, note: `stays off "${dest.name}"` })
    }
    summary.push(`From now on, every item added to "${src.name}" also goes on "${dest.name}".`)
    if (changes.length) summary.push(`The ${plural(changes.length, "item")} already on "${src.name}" stay off "${dest.name}". Add one by hand and it joins.`)
  } else {
    summary.push(`Every item on "${src.name}" also goes on "${dest.name}": the ${plural(missing.length, "item")} there now and every one added later.`)
  }
  if (c.when !== "now") warnings.push(`This is a connected-list link. You can see or remove it in either list's Settings → Connected lists.`)
  warnings.push(`Items stay on "${src.name}". Nothing is taken off a list.`)

  const plan: Plan = {
    tool: "list-link",
    title: c.when === "now" ? `Copy "${src.name}" onto "${dest.name}"` : `Items added to "${src.name}" also go on "${dest.name}"`,
    summary,
    impacts: [
      ...(c.when !== "now" ? [{ count: 1, label: `link "${src.name}" → "${dest.name}"` }] : []),
      ...(c.when === "now" && changes.length ? [{ count: changes.length, label: `join "${dest.name}"` }] : []),
      ...(c.when === "both" && missing.length ? [{ count: missing.length, label: `join "${dest.name}" now` }] : []),
      ...(c.when === "future" && changes.length ? [{ count: changes.length, label: `already on "${src.name}", kept off` }] : []),
    ],
    samples: (c.when === "both" ? missing.map(titleOf) : changes.map((x) => x.title)).slice(0, 8),
    warnings,
    trace: [`"${src.name}": ${items.length} items, ${missing.length} not on "${dest.name}". Answer: ${c.when}.`],
    oneTime: c.when === "now",
    changes,
    ...(c.when !== "now" ? { links: [{ sourceListId: src.id, targetListId: dest.id }] } : {}),
    total: Math.max(1, c.when === "both" ? missing.length : changes.length),
    signature: JSON.stringify({ s: src.id, d: dest.id, w: c.when, c: changes.map((x) => x.id) }),
  }
  return { kind: "plan", plan }
}
