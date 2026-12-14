/**
 * lib/lists-helper/doc-update.ts — `doc-update`: a pasted document updates the items of one list (pure, code only)
 *
 * "use the following information to update this list: …". The doc is read into rows (`doc-read.ts`): a title, a
 * status, notes, a section. Each row is matched to an item on the list by the words they share, rare words
 * weighing more (an idf over the list and the doc together). Then one plan, nothing written until approved:
 * - a matched item takes the row's status in a Status attribute (a column added to the list when it has none), a
 *   dated entry in its Notes log with every cell the row had, and the section as a tag;
 * - a long captured title (over 70 characters) takes the row's short title, the old one kept in that note entry;
 *   "rename all" renames every matched item the same way;
 * - two items that both fit one row closely, and fit each other, are merged (the Lists merge keeps every value),
 *   as are items the duplicate finder groups by name;
 * - a later row that fits an item already claimed (a scorecard line) adds its words to that item's note;
 * - a row that fits no item becomes a new item with the same status, note and tag;
 * - a sentence outside the tables that holds every word of an item's name is added to that item's note.
 * Never removes a value: a status that changes is said in the note ("was Planned"), a note entry is added beside
 * the old ones, and the same doc applied twice adds nothing. Plan: `components/Lab/ListsHelper/README.md`.
 */

import { applyItemMerge, defaultItemMergePlan, isHeldValue, type ItemMergePlan } from "@/lib/item-merge"
import { isFolderAllItemsCategoryId } from "@/lib/folder-all-items"
import { createListItem, itemTitle, withListMembership } from "@/lib/item-utils"
import { isNaSmartCategoryId } from "@/lib/scheduled-lists-sync"
import type { AttributeDefinition, ItemNoteEntry, Task } from "@/lib/types"
import { dayKey } from "./dates"
import { readDoc, sectionName, type DocRow } from "./doc-read"
import { findDuplicateGroups } from "./duplicates"
import { LIMITS } from "./guard"
import { joinIds, listLabel, membersOf } from "./membership"
import { tagOf } from "./paste"
import { composeListAttributes } from "@/lib/item-types"
import { titleOf } from "./resolve"
import type { ItemChange, Plan, ToolCall, ToolResult, World } from "./types"
import { listAttributeDefs } from "./view-feature"

type Call = Extract<ToolCall, { tool: "doc-update" }>

/** A row and an item this close are the same thing. */
export const MATCH_AT = 0.55
/** A second item this close to a row, and to the first item, is a duplicate of it. */
const DUP_ROW_AT = 0.75
const DUP_ITEM_AT = 0.55
/** A title longer than this is a raw capture, and takes the doc's short name. */
const LONG_TITLE = 70
export const STATUS_ATTR_ID = "item-status"

// ---------------------------------------------------------------- words

const STOP = new Set(
  ("a all an and are as at be been but by can do does doing done for from get go has have i if in into is it its just like " +
    "make me more my need no not now of on or our out so some sure than that the their them then there these they this " +
    "to too up us use very want was way we were what when where which while who will with would you your yet also etc " +
    "really lot thing things work works working perfect perfectly amap lmao maybe should could still").split(" "),
)

function stem(w: string): string {
  let s = w.replace(/(.)\1{2,}/g, "$1")
  if (s.length > 4 && s.endsWith("ies")) return s.slice(0, -3) + "y"
  // "boxes" → "box", but "notes" → "note": "es" comes off only after s, x, z, ch, sh.
  if (s.length > 4 && /(?:s|x|z|ch|sh)es$/.test(s)) return s.slice(0, -2)
  for (const end of ["ing", "ed", "ly", "s"]) {
    if (s.length > end.length + 3 && s.endsWith(end)) {
      s = s.slice(0, -end.length)
      break
    }
  }
  // "cleaner" meets "cleaning"; short words ("folder", "number") keep their ending.
  if (s.length > 6 && s.endsWith("er")) s = s.slice(0, -2)
  return s
}

/** The words that carry meaning, stemmed. "auto-created" also gives "autocreat", so it meets "autocreating". */
export function wordsOf(text: string): string[] {
  const lower = text.toLowerCase().replace(/[’']/g, "")
  const out = new Set<string>()
  for (const m of lower.matchAll(/[a-z0-9]+(?:[-/][a-z0-9]+)*/g)) {
    const parts = m[0].split(/[-/]/)
    for (const p of parts) if (p.length > 1 && !STOP.has(p)) out.add(stem(p))
    if (parts.length === 2 && m[0].includes("-")) out.add(stem(parts.join("")))
  }
  return [...out]
}

interface Bag {
  words: Set<string>
  weight: number
  /** A long capture's first words, where its subject is. Words past them count half. */
  head?: Set<string>
}

/** Over this many words, a name is a ramble: what it is about is said at the start. */
const RAMBLE = 20
const HEAD = 15

function scorer(texts: string[]) {
  const df = new Map<string, number>()
  for (const t of texts) for (const w of new Set(wordsOf(t))) df.set(w, (df.get(w) ?? 0) + 1)
  const n = texts.length
  const idf = (w: string) => Math.log(1 + n / (df.get(w) ?? 1))
  const bag = (t: string): Bag => {
    const list = wordsOf(t)
    const words = new Set(list)
    const head = list.length > RAMBLE ? new Set(list.slice(0, HEAD)) : undefined
    let weight = 0
    for (const w of words) weight += idf(w)
    return { words, weight, ...(head ? { head } : {}) }
  }
  /** 0–1. Mostly how much of the smaller side the other holds; one shared word is not enough unless that is all a side has. */
  const score = (a: Bag, b: Bag): number => {
    if (!a.words.size || !b.words.size) return 0
    let shared = 0
    let count = 0
    const at = (bag: Bag, w: string) => (bag.head && !bag.head.has(w) ? 0.5 : 1)
    for (const w of a.words) {
      if (b.words.has(w)) {
        shared += idf(w) * Math.min(at(a, w), at(b, w))
        count++
      }
    }
    if (!count) return 0
    const small = Math.min(a.words.size, b.words.size)
    const large = Math.max(a.words.size, b.words.size)
    // One shared word is a match only between two short names ("A lot on iOS" and "a lot on ios lmao").
    if (count < 2 && (small > 2 || large > 3)) return 0
    const contain = shared / Math.min(a.weight, b.weight)
    const dice = (2 * shared) / (a.weight + b.weight)
    const s = 0.7 * contain + 0.3 * dice
    // Three meaning words in common is the same idea, however rambling the captured name around them.
    // Not against a long ramble that names many things: there three words in common are luck.
    return count >= 3 && count / small >= 0.5 && (large <= 30 || count >= 4) ? Math.max(s, MATCH_AT + 0.05 * (count - 3)) : s
  }
  /** How much of `inner` the longer text holds: for a sentence that names an item. */
  const within = (inner: Bag, outer: Bag): number => {
    if (inner.words.size < 3) return 0
    let shared = 0
    for (const w of inner.words) if (outer.words.has(w)) shared += idf(w)
    return shared / inner.weight
  }
  return { bag, score, within }
}

// ---------------------------------------------------------------- notes

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const statusLine = (r: DocRow) => (r.status ? `${r.status}${r.qualifier ? ` (${r.qualifier})` : ""}` : "")

/** Every cell of a row, as note lines. */
function rowLines(r: DocRow, lead: boolean): string[] {
  const head = lead ? [] : [`${r.section ? `${r.section} — ` : ""}${r.title}${r.status ? `: ${statusLine(r)}` : ""}`]
  return [...head, ...r.notes]
}

const ofStatus = (t: Task, id: string): string | undefined => {
  const v = t.attributes?.[id]
  return typeof v === "string" && v.trim() ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined
}

const mergeScore = (t: Task) => Object.values(t.attributes ?? {}).filter((v) => isHeldValue(v)).length + (t.notes ? 2 : 0) + (t.noteLog?.length ?? 0) + (t.tags?.length ?? 0)

// ---------------------------------------------------------------- the tool

interface Claim {
  row: DocRow
  rowIndex: number
  /** Later rows that fit this item too (a scorecard line), and sentences that name it. */
  extras: DocRow[]
  mentions: string[]
  /** Items folded into this one. */
  dupes: Task[]
}

export function docUpdate(w: World, c: Call, now: Date, isDismissed: (key: string) => boolean = () => false): ToolResult {
  const list = w.lists.find((l) => l.id === c.listId)
  if (!list) return { kind: "error", text: `I can't find list ${c.listId}.` }
  const label = listLabel(w, list.id)
  if (isNaSmartCategoryId(list.id)) return { kind: "error", text: `"${label}" fills itself, so I can't update it from a doc.` }

  const doc = readDoc(c.doc)
  const rows = doc.rows.filter((r) => wordsOf(r.title).length)
  if (!rows.length) {
    return {
      kind: "error",
      text: 'I read no table in that doc. I look for a header row like "Idea / Status / Notes" with one row per idea under it (each cell on its own line, or cells split by tabs or |).',
    }
  }
  const items = membersOf(w, list.id).filter((t) => !t.stepOf && !t.loggedAction)
  const { bag, score, within } = scorer([...items.map((t) => itemTitle(t) ?? ""), ...rows.map((r) => r.title)])
  const itemBags = new Map(items.map((t) => [t.id, bag(itemTitle(t) ?? "")]))
  const rowBags = rows.map((r) => bag(r.title))
  const trace: string[] = [`Read ${rows.length} rows from ${new Set(rows.map((r) => r.table)).size} tables; statuses: ${doc.statuses.join(", ") || "none named"}.`]

  // Best pairs first, one row to one item. A row with notes and a status says more than a bare scorecard line or a side table, so it claims first.
  const pairs: { r: number; t: Task; s: number; full: number }[] = []
  rows.forEach((_, r) => {
    for (const t of items) {
      const s = score(rowBags[r]!, itemBags.get(t.id)!)
            // A bare scorecard line ("Baby animal") claims an item only when it is nearly the item's whole name.
      const bare = !rows[r]!.notes.length
      if (bare && (s < 0.8 || (itemTitle(t) ?? "").length > 100)) continue
      if (s >= MATCH_AT) pairs.push({ r, t, s, full: (rows[r]!.notes.length > 0 ? 2 : 0) + (rows[r]!.status ? 1 : 0) })
    }
  })
  pairs.sort((a, b) => b.full - a.full || b.s - a.s || a.r - b.r)
  const claimOf = new Map<string, Claim>()
  const rowTo = new Map<number, string>()
  for (const p of pairs) {
    if (rowTo.has(p.r) || claimOf.has(p.t.id)) continue
    claimOf.set(p.t.id, { row: rows[p.r]!, rowIndex: p.r, extras: [], mentions: [], dupes: [] })
    rowTo.set(p.r, p.t.id)
  }
  // Duplicates: a second item close to a claimed row and to its item folds into it.
  const folded = new Set<string>()
  for (const [id, cl] of claimOf) {
    const mine = itemBags.get(id)!
    for (const t of items) {
      if (t.id === id || claimOf.has(t.id) || folded.has(t.id)) continue
      const b = itemBags.get(t.id)!
      if (score(rowBags[cl.rowIndex]!, b) >= DUP_ROW_AT && score(mine, b) >= DUP_ITEM_AT) {
        cl.dupes.push(t)
        folded.add(t.id)
      }
    }
  }
  // And the duplicate finder's own groups on this list (same name after case, punctuation, one typo).
  const loose: Task[][] = []
  for (const g of findDuplicateGroups(items, isDismissed)) {
    const group = g.ids.map((id) => items.find((t) => t.id === id)!).filter((t) => t && !folded.has(t.id))
    if (group.length < 2) continue
    const claimed = group.filter((t) => claimOf.has(t.id))
    if (claimed.length > 1) continue
    if (claimed.length === 1) {
      const cl = claimOf.get(claimed[0]!.id)!
      for (const t of group) if (t.id !== claimed[0]!.id) (cl.dupes.push(t), folded.add(t.id))
    } else {
      group.forEach((t) => folded.add(t.id))
      loose.push(group)
    }
  }

  // Rows left: they fit an item already claimed, or an earlier row, or nothing (a new item).
  const newRows: { row: DocRow; extras: DocRow[] }[] = []
  const weak: string[] = []
  rows.forEach((row, r) => {
    if (rowTo.has(r)) return
    let best: { id: string; s: number } | null = null
    for (const t of items) {
      if (folded.has(t.id)) continue
      const s = score(rowBags[r]!, itemBags.get(t.id)!)
      if (!best || s > best.s) best = { id: t.id, s }
    }
    if (best && best.s >= MATCH_AT && claimOf.has(best.id)) {
      claimOf.get(best.id)!.extras.push(row)
      return
    }
    // An earlier row that names the same thing.
    for (let e = 0; e < r; e++) {
      if (score(rowBags[e]!, rowBags[r]!) < MATCH_AT) continue
      const id = rowTo.get(e)
      if (id) {
        claimOf.get(id)!.extras.push(row)
        return
      }
      const fresh = newRows.find((n) => n.row === rows[e])
      if (fresh) {
        fresh.extras.push(row)
        return
      }
    }
    if (best && best.s >= 0.4) {
      const near = titleOf(items.find((t) => t.id === best!.id)!)
      weak.push(`"${row.title}" is near "${near.length > 80 ? near.slice(0, 80) + "…" : near}" (${best.s.toFixed(2)}), but not close enough, so it is added new.`)
    }
    newRows.push({ row, extras: [] })
  })

  // Sentences outside the tables that name an item.
  let mentioned = 0
  for (const line of doc.prose) {
    if (line.length < 30) continue
    const pb = bag(line)
    for (const [id, cl] of claimOf) {
      if (within(itemBags.get(id)!, pb) >= 0.8 || within(rowBags[cl.rowIndex]!, pb) >= 0.85) {
        cl.mentions.push(line)
        mentioned++
      }
    }
  }

  // Merges, each run on the result of the last, so every patch below is written against the merged row.
  const merges: ItemMergePlan[] = []
  const groups: Task[][] = [
    ...[...claimOf].filter(([, cl]) => cl.dupes.length).map(([id, cl]) => [items.find((t) => t.id === id)!, ...cl.dupes]),
    ...loose.map((g) => [...g].sort((a, b) => mergeScore(b) - mergeScore(a) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())),
  ]
  let tasks = w.tasks
  for (const g of groups) {
    const base = defaultItemMergePlan(g, w.lists)
    if (!base) continue
    // The Lists merge drops All Items pool ids; an item only in a folder's pool would leave the folder.
    const pools = [...new Set(g.flatMap((t) => (t.lists ?? []).filter(isFolderAllItemsCategoryId)))].filter((id) => !base.listIds.includes(id))
    const m = pools.length ? { ...base, listIds: [...base.listIds, ...pools] } : base
    merges.push(m)
    tasks = applyItemMerge(tasks, m)
  }
  const discards = merges.reduce((n, m) => n + m.discardedIds.length, 0)
  const byId = new Map(tasks.map((t) => [t.id, t]))

  // The Status attribute lives on the list, so it is a column in Spreadsheet and Details. One the list or its
  // items already have by that name is reused (and given any option the doc adds); else "Status" is made.
  const defs = listAttributeDefs(w, list)
  const known = defs.find((d) => d.name?.trim().toLowerCase() === "status")
  const statusId = known?.id ?? STATUS_ATTR_ID
  const used = [...new Set([...doc.statuses, ...rows.map((r) => r.status).filter((s): s is string => !!s)])]
  const def: AttributeDefinition = known ?? { id: STATUS_ATTR_ID, name: "Status", type: "selection", options: used }
  const warnings: string[] = []
  const own = list.itemAttributes ?? []
  const onList = own.find((d) => d.id === statusId)
  const fromType = !onList && composeListAttributes(list, w.types).some((d) => d.id === statusId)
  const withOptions = (d: AttributeDefinition): AttributeDefinition =>
    d.type === "selection" ? { ...d, options: [...new Set([...(d.options ?? []), ...used])] } : d
  let listAttrs: Plan["listAttrs"]
  if (rows.some((r) => r.status) && !fromType) {
    const next = onList ? own.map((d) => (d.id === statusId ? withOptions(d) : d)) : [...own, withOptions(def)]
    if (JSON.stringify(next) !== JSON.stringify(own)) listAttrs = { before: list, after: { ...list, itemAttributes: next } }
  }
  if (fromType && known?.type === "selection") {
    const missing = used.filter((s) => !(known.options ?? []).some((o) => o.toLowerCase() === s.toLowerCase()))
    if (missing.length) warnings.push(`The item type's Status attribute has no option for ${missing.join(", ")}; those values are written as text.`)
  }

  const day = dayKey(now)
  const entryFor = (key: string, lines: string[]): ItemNoteEntry => ({ id: `doc-${hash(key + lines.join("\n"))}`, date: day, text: lines.join("\n") })
  /** The same doc applied again adds nothing: an entry that already holds every line the doc said counts as this one. */
  const hasEntry = (t: Task, said: string[]) => (t.noteLog ?? []).some((e) => said.every((l) => e.text.includes(l)))

  const changes: ItemChange[] = []
  const samples: string[] = []
  let statusSet = 0
  let renamed = 0
  let tagged = 0
  let noted = 0
  for (const [id, cl] of claimOf) {
    const t = byId.get(id)
    if (!t) continue
    const row = cl.row
    const was = ofStatus(t, statusId)
    const title = itemTitle(t) ?? ""
    const rename = (c.renameAll || title.length > LONG_TITLE) && row.title.trim() !== title.trim()
    const said = [
      `From the doc${row.section ? ` (${row.section})` : ""}: ${row.title}${row.status ? ` — ${statusLine(row)}` : ""}`,
      ...row.notes,
      ...cl.extras.flatMap((x) => rowLines(x, false)),
      ...cl.mentions.map((m) => `Mentioned: ${m}`),
    ]
    const lines = [
      said[0]!,
      ...(row.status && was && was.toLowerCase() !== row.status.toLowerCase() ? [`Status was ${was}.`] : []),
      ...said.slice(1),
      ...(cl.dupes.length ? [`Merged with: ${cl.dupes.map((d) => `"${titleOf(d)}"`).join(", ")}.`] : []),
      ...(rename ? [`Was titled: ${title}`] : []),
    ]
    const patch: Record<string, unknown> = {}
    const before: Record<string, unknown> = {}
    const what: string[] = []
    if (row.status && was !== row.status) {
      patch.attributes = { [statusId]: row.status }
      before.attributes = { [statusId]: t.attributes?.[statusId] ?? null }
      statusSet++
      what.push(`status ${was ? `${was} → ` : ""}${row.status}`)
    }
    if (!hasEntry(t, said)) {
      patch.noteLog = [...(t.noteLog ?? []), entryFor(id, lines)]
      before.noteLog = t.noteLog ?? []
      noted++
      what.push("note added")
    }
    const tag = row.section ? tagOf(sectionName(row.section)) : undefined
    const tags = t.tags ?? []
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) {
      patch.tags = [...tags, tag]
      before.tags = tags
      tagged++
      what.push(`tag "${tag}"`)
    }
    if (rename) {
      patch.title = row.title
      patch.description = row.title
      before.title = t.title
      before.description = t.description
      renamed++
      what.push("renamed")
    }
    trace.push(`"${row.title}" → "${title.slice(0, 60)}"${cl.extras.length ? ` (+${cl.extras.length} more rows)` : ""}${cl.dupes.length ? ` (merging ${cl.dupes.length})` : ""}`)
    if (!Object.keys(patch).length) continue
    changes.push({ id, title: rename ? row.title : title, patch, before, note: what.join(", ") })
    if (samples.length < 8) samples.push(`${title.length > 50 ? title.slice(0, 50) + "…" : title} → ${row.status ?? "noted"}${rename ? ` · now "${row.title}"` : ""}`)
  }

  const creates: Task[] = newRows.map(({ row, extras }) => {
    const tag = row.section ? tagOf(sectionName(row.section)) : undefined
    const lines = [`From the doc${row.section ? ` (${row.section})` : ""}: ${row.title}${row.status ? ` — ${statusLine(row)}` : ""}`, ...row.notes, ...extras.flatMap((x) => rowLines(x, false))]
    let item = withListMembership(createListItem(row.title, joinIds(list.id)), list, w.types) as Task
    item = {
      ...item,
      createdAt: now,
      ...(tag ? { tags: [...new Set([...(item.tags ?? []), tag])] } : {}),
      ...(row.status ? { attributes: { ...(item.attributes ?? {}), [statusId]: row.status } } : {}),
      noteLog: [entryFor(row.title, lines)],
    }
    trace.push(`"${row.title}" → new item`)
    return item
  })

  const total = changes.length + creates.length + discards
  if (!total) return { kind: "answer", text: `Nothing to change: "${label}" already holds everything in that doc.`, trace }

  if (discards > LIMITS.discards) warnings.push(`That is ${discards} merges; I stop at ${LIMITS.discards} per plan. Say "find duplicates" first to merge some one group at a time.`)
  if (weak.length) warnings.push(...weak.slice(0, 6), ...(weak.length > 6 ? [`…and ${weak.length - 6} more near-misses, added new.`] : []))
  const loneProse = doc.prose.filter((p) => p.length >= 30).length - mentioned
  if (loneProse > 0) warnings.push(`${loneProse} sentences outside the tables named no item; they were read for context only.`)

  const plan: Plan = {
    tool: "doc-update",
    working: "Updating items from the doc",
    title: `Update "${label}" from the doc`,
    summary: [
      `${rows.length} rows read; ${claimOf.size} matched items on "${label}", ${creates.length} are new.`,
      ...(listAttrs && !onList ? [`"${label}" gets a "${def.name}" column (${used.join(", ")}).`] : []),
      `Each matched item gets the row's status in "${def.name}", a dated note with everything the doc says about it, and its section as a tag.`,
      ...(renamed ? [`${renamed} long titles take the doc's shorter name; the old title is kept in the note.`] : []),
      ...(merges.length ? [`${merges.length} groups of duplicates merge (${discards} items fold in); every value is kept.`] : []),
      "Nothing is deleted or overwritten: old notes stay, and a status that changes is noted.",
    ],
    impacts: [
      { count: claimOf.size, label: "matched to a row" },
      ...(statusSet ? [{ count: statusSet, label: `"${def.name}" set or changed` }] : []),
      ...(noted ? [{ count: noted, label: "dated note added" }] : []),
      ...(tagged ? [{ count: tagged, label: "section tag added" }] : []),
      ...(renamed ? [{ count: renamed, label: "renamed" }] : []),
      ...(discards ? [{ count: discards, label: "duplicates folded in" }] : []),
      ...(creates.length ? [{ count: creates.length, label: "new items" }] : []),
    ],
    samples: [...samples, ...creates.slice(0, Math.max(0, 8 - samples.length)).map((t) => `new: ${titleOf(t)}`)],
    warnings,
    trace: trace.slice(0, 160),
    oneTime: true,
    changes,
    creates,
    ...(merges.length ? { merges } : {}),
    ...(listAttrs ? { listAttrs } : {}),
    docStatusId: statusId,
    total,
    signature: JSON.stringify({ l: list.id, a: listAttrs?.after.itemAttributes, m: merges.map((m) => [m.survivorId, m.discardedIds]), c: changes.map((x) => [x.id, x.patch]), n: creates.map((t) => [titleOf(t), t.noteLog?.[0]?.text]) }),
  }
  return { kind: "plan", plan }
}
