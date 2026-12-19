/**
 * lib/lists-helper/guard.ts — What a BIMBY write may never do (pure)
 *
 * A bulk change from a BIMBY is checked three times: before the write (is this plan one of the shapes the tool is
 * allowed to make), after the write (did exactly that happen, and is every item still there), and by a journal
 * kept across the write (if the window dies mid-way, the old values are on hand to put back). Only a merge may
 * remove items, and only a few. Anything else that removes, blanks, or retargets an item is refused, however the
 * request was worded. Plan: `components/Lab/ListsHelper/README.md`.
 */

import { AFFIRMATION_STAT_IDS } from "@/lib/affirmation-type"
import type { Task } from "@/lib/types"
import { SETUP_LIST_KEYS } from "./list-setup"
import type { Plan, ToolName } from "./types"

/** The only item fields each tool may write. A patch with any other key is refused. */
export const WRITABLE: Record<ToolName, readonly string[]> = {
  "find-items": [],
  "find-duplicates": [],
  "lookup-id": [],
  "merge-items": [],
  "exclusive-type": ["type", "lists", "listMembershipExclusions"],
  "copy-attributes": ["itemAttributeDefinitions"],
  "retype-items": ["type", "attributes"],
  "add-items": [],
  "paste-items": ["tags"],
  "collect-items": ["lists", "listMembershipExclusions"],
  "shopping-list": ["lists", "listMembershipExclusions"],
  "merge-lists": ["lists", "listMembershipExclusions", "type"],
  "view-feature": [],
  "list-setup": ["attributes"],
  "add-books": ["tags", "noteLog", "attributes", "lists"],
  "which-of": [],
  "list-link": ["lists", "listMembershipExclusions"],
  "lasts": [],
  "log-event": ["attributes", "attributeLog"],
  "doc-update": ["title", "description", "tags", "noteLog", "attributes"],
}

export const LIMITS = {
  /** Items one plan may edit. Past this the person is told to narrow it (by list or by type). */
  edits: 5000,
  creates: 500,
  /** Items one merge may fold away. */
  discards: 25,
  /** Lists one merge may fold away. */
  lists: 10,
} as const

/** Why this plan must not be written, or null. */
export function refusal(plan: Plan): string | null {
  const allowed = new Set(WRITABLE[plan.tool])
  if (plan.changes.length > LIMITS.edits) return `That would edit ${plan.changes.length} items at once. I stop at ${LIMITS.edits}. Narrow it to one list or one type and ask again.`
  if ((plan.creates?.length ?? 0) > LIMITS.creates) return `That would add ${plan.creates!.length} items at once. I stop at ${LIMITS.creates}.`
  if ((plan.merge?.discardedIds.length ?? 0) > LIMITS.discards) return `That merge would remove ${plan.merge!.discardedIds.length} items. I stop at ${LIMITS.discards}.`
  if (plan.merge && plan.tool !== "merge-items") return "Only a merge may remove items."
  if (plan.merges?.length && plan.tool !== "doc-update") return "Only a merge may remove items."
  const docDiscards = (plan.merges ?? []).reduce((n, m) => n + m.discardedIds.length, 0)
  if (docDiscards > LIMITS.discards) return `Those merges would remove ${docDiscards} items. I stop at ${LIMITS.discards}.`
  if (plan.dropLists?.length && plan.tool !== "merge-lists") return "Only merging lists may take a list away."
  if (plan.dropLists && plan.dropLists.length > LIMITS.lists) return `That merge would remove ${plan.dropLists.length} lists. I stop at ${LIMITS.lists}.`
  if (plan.setup && plan.tool === "shopping-list" && (plan.setup.folder || plan.setup.type)) return "A shopping list may make its list, never a folder or an item type."
  if (plan.setup && plan.tool === "list-setup" && (plan.setup.folder || plan.setup.type || plan.setup.repin || !plan.setup.list)) return "Setting up a list may make only the list it fills, never a folder or an item type."
  if (plan.setup && plan.tool !== "collect-items" && plan.tool !== "shopping-list" && plan.tool !== "list-setup" && !((plan.tool === "retype-items" || plan.tool === "merge-lists") && !plan.setup.list && !plan.setup.folder)) return "Only collecting items may make a list or folder, and only collecting or changing a type may make an item type."
  if (plan.setup?.repin && plan.tool !== "retype-items") return "Only changing a type may move a list's pinned type."
  if (plan.listView && plan.tool !== "view-feature") return "Only adding or removing a view feature may change a list's Default view."
  if (plan.listView) {
    const { before, after } = plan.listView
    const rest = (l: typeof before) => JSON.stringify({ ...l, defaultView: undefined })
    if (before.id !== after.id || rest(before) !== rest(after)) return "This plan would change more of the list than its Default view. I wrote nothing."
  }
  if (plan.listEdit && plan.tool !== "list-setup") return "Only setting up a list may change its own settings."
  if (plan.listEdit) {
    const { before, after } = plan.listEdit
    const rest = (l: typeof before) => JSON.stringify(Object.fromEntries(Object.entries(l).filter(([k]) => !(SETUP_LIST_KEYS as readonly string[]).includes(k))))
    if (before.id !== after.id || rest(before) !== rest(after)) return "This plan would change more of the list than its setup settings. I wrote nothing."
    if (!String(after.name ?? "").trim()) return "This plan would blank the name of the list. I wrote nothing."
    const next = new Map((after.itemAttributes ?? []).map((d) => [d.id, d]))
    for (const d of before.itemAttributes ?? []) {
      const n = next.get(d.id)
      if (!n || n.name !== d.name || n.type !== d.type || !(d.options ?? []).every((o) => (n.options ?? []).includes(o))) return `This plan would change or remove the list attribute "${d.name}". I wrote nothing.`
    }
    const rules = new Set((after.rules ?? []).map((r) => r.id))
    const lost = (before.rules ?? []).find((r) => !rules.has(r.id))
    if (lost) return `This plan would remove the list rule "${lost.name}". I wrote nothing.`
  }
  if (plan.otherListEdit && plan.tool !== "list-setup") return "Only setting up a list may give another list an auto-add rule."
  if (plan.otherListEdit) {
    const { before, after, keys } = plan.otherListEdit
    if (keys.some((k) => k !== "membershipRules" && k !== "itemAttributes")) return "This plan would change more of the other list than its rules and columns. I wrote nothing."
    const rest = (l: typeof before) => JSON.stringify({ ...l, membershipRules: undefined, itemAttributes: undefined })
    if (before.id !== after.id || rest(before) !== rest(after)) return "This plan would change more of the other list than its rules and columns. I wrote nothing."
    const rules = new Set((after.membershipRules ?? []).map((r) => r.id))
    if ((before.membershipRules ?? []).some((r) => !rules.has(r.id))) return "This plan would remove an auto-add rule from the other list. I wrote nothing."
    const attrs = new Set((after.itemAttributes ?? []).map((d) => d.id))
    if ((before.itemAttributes ?? []).some((d) => !attrs.has(d.id))) return "This plan would remove a column from the other list. I wrote nothing."
  }
  if (plan.links?.length && plan.tool !== "list-link") return "Only connecting lists may make a list link."
  if (plan.tool === "list-link") {
    for (const c of plan.changes) {
      const was = (c.before.lists as string[] | undefined) ?? []
      const now = (c.patch.lists as string[] | undefined) ?? was
      if (!was.every((id) => now.includes(id))) return `This plan would take "${c.title}" off a list. I wrote nothing.`
    }
  }
  if (plan.listAttrs && plan.tool !== "doc-update") return "Only updating from a doc may add a list attribute."
  if (plan.listAttrs) {
    const { before, after } = plan.listAttrs
    const rest = (l: typeof before) => JSON.stringify({ ...l, itemAttributes: undefined })
    if (before.id !== after.id || rest(before) !== rest(after)) return "This plan would change more of the list than its attributes. I wrote nothing."
    const next = new Map((after.itemAttributes ?? []).map((d) => [d.id, d]))
    for (const d of before.itemAttributes ?? []) {
      const n = next.get(d.id)
      if (!n || n.name !== d.name || n.type !== d.type || !(d.options ?? []).every((o) => (n.options ?? []).includes(o))) return `This plan would change or remove the list attribute "${d.name}". I wrote nothing.`
    }
  }
  if (plan.setup?.repin && !(plan.setup.repin.itemTypeIds ?? []).length) return "This plan would leave a list with no pinned type. I wrote nothing."
  for (const c of plan.changes) {
    // A type change may fill only the built-in counts it owns (the Affirmation type), never a value someone typed.
    if ("attributes" in c.patch) {
      const keys = Object.keys((c.patch.attributes ?? {}) as Record<string, unknown>)
      const odd = plan.tool === "doc-update" ? keys.find((k) => k !== plan.docStatusId) : plan.tool === "list-setup" || plan.tool === "add-books" || plan.tool === "log-event" ? keys.find((k) => !(plan.setupAttrIds ?? []).includes(k)) : keys.find((k) => !AFFIRMATION_STAT_IDS.includes(k))
      if (odd) return `This plan tried to change the value "${odd}" on "${c.title}", which is not a built-in count. I wrote nothing.`
    }
    if (plan.tool === "collect-items" || plan.tool === "shopping-list" || plan.tool === "add-books") {
      const was = (c.before.lists as string[] | undefined) ?? []
      const now = (c.patch.lists as string[] | undefined) ?? []
      if ("lists" in c.patch && !was.every((id) => now.includes(id))) return `This plan would take "${c.title}" off a list. I wrote nothing.`
    }
    const bad = Object.keys(c.patch).find((k) => !allowed.has(k))
    if (bad) return `This plan tried to change "${bad}", which "${plan.tool}" is not allowed to touch. I wrote nothing.`
    if ("lists" in c.patch && Array.isArray(c.patch.lists) && c.patch.lists.length === 0) return `This plan would take "${c.title}" off every list. I wrote nothing.`
    if ("title" in c.patch && !String(c.patch.title ?? "").trim()) return `This plan would blank the name of "${c.title}". I wrote nothing.`
    if ((plan.tool === "doc-update" || plan.tool === "add-books") && "noteLog" in c.patch) {
      const was = (c.before.noteLog as { id: string }[] | undefined) ?? []
      const now = (c.patch.noteLog as { id: string }[] | undefined) ?? []
      if (!was.every((e) => now.some((x) => x.id === e.id))) return `This plan would drop a note from "${c.title}". I wrote nothing.`
    }
    if ("type" in c.patch && !c.patch.type) return `This plan would blank the type of "${c.title}". I wrote nothing.`
  }
  return null
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** After the write: what is wrong with the store, or null. `countBefore` is the item count before the write. */
export function verification(plan: Plan, tasks: Task[], countBefore: number): string | null {
  const expected = countBefore + (plan.creates?.length ?? 0) - (plan.merge?.discardedIds.length ?? 0) - (plan.merges ?? []).reduce((n, m) => n + m.discardedIds.length, 0)
  if (tasks.length !== expected) return `The item count is ${tasks.length}, not ${expected}.`
  if (!plan.changes.length) return null
  const byId = new Map(tasks.map((t) => [t.id, t as unknown as Record<string, unknown>]))
  for (const c of plan.changes) {
    const row = byId.get(c.id)
    if (!row) return `"${c.title}" is gone.`
    for (const [k, v] of Object.entries(c.patch)) {
      // Attributes merge key by key, so only the keys patched are checked.
      if (k === "attributes") {
        const bag = (row.attributes ?? {}) as Record<string, unknown>
        const miss = Object.entries(v as Record<string, unknown>).find(([ak, av]) => !same(bag[ak] ?? null, av ?? null))
        if (miss) return `"${c.title}" did not take the change to ${miss[0]}.`
        continue
      }
      if (!same(row[k], v)) return `"${c.title}" did not take the change to ${k}.`
    }
  }
  return null
}

export const JOURNAL_KEY = "listshelper-journal"

export interface Journal {
  label: string
  at: string
  patches: { id: string; before: Record<string, unknown> }[]
  created: string[]
}

/** Written before a bulk write, cleared after it is verified. One left behind means the write was cut short. */
export function writeJournal(j: Journal | null, storage: Pick<Storage, "setItem" | "removeItem"> | undefined = safe()): void {
  try {
    if (!storage) return
    if (j) storage.setItem(JOURNAL_KEY, JSON.stringify(j))
    else storage.removeItem(JOURNAL_KEY)
  } catch {
    // Quota: the write still runs; it is verified and rolled back in memory.
  }
}

export function readJournal(storage: Pick<Storage, "getItem"> | undefined = safe()): Journal | null {
  try {
    const raw = storage?.getItem(JOURNAL_KEY)
    return raw ? (JSON.parse(raw) as Journal) : null
  } catch {
    return null
  }
}

function safe(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage
  } catch {
    return undefined
  }
}
