/**
 * lib/inbox-bimby/command.ts — "Everyone on Heroes is a Person, clarify them" (pure)
 *
 * The Inbox Helper's typed command. One shape, read exactly:
 *   the items on list L → become item type T (optional) → leave the Inbox (optional).
 *
 * READ  `readInboxCommand` pulls the list and the type out of the line by code. Quoted names win;
 *       "list of X", "X list", "on X" name the list; "are/be/as/into X items", "type X" name the type.
 *       A type matches its name, its plural ("People") or its item label ("person").
 *       A name that fits more than one thing, or nothing, is never guessed: the reply offers keys.
 *       `commandFromModel` takes a model's slots for lines the code could not read; they go through
 *       the same resolvers, so a model can never name a list or a type that does not exist.
 * PLAN  `planInboxCommand` lists every item it will touch and how. Nothing is written.
 * APPLY `applyInboxCommand` sets the type and clarifies through `clarifyInboxItems`, the same door
 *       as the Inbox's own Mark clarified. The caller re-plans first and refuses a changed signature.
 */

import { clarifyInboxItems } from "@/lib/inbox-batch"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { listAllowedTypeIds } from "@/lib/list-item-types"
import { onTest } from "@/lib/lists-helper/membership"
import { resolveList, resolveType, type Resolved } from "@/lib/lists-helper/resolve"
import type { World } from "@/lib/lists-helper/types"
import type { ItemTypeDefinition, Task } from "@/lib/types"

export interface InboxCommand {
  listId: string
  listName: string
  /** The item type every item on the list becomes. Omitted: types stay. */
  typeId?: string
  typeName?: string
  /** Take the list's Inbox items out of the Inbox. */
  clarify: boolean
  /** Touch only items still in the Inbox. Default: every item on the list gets the type. */
  inboxOnly: boolean
}

export interface CommandChoice {
  label: string
  /** The whole line with the unclear words swapped for one exact name. Sending it reads again. */
  text: string
}

export type CommandRead =
  | { ok: true; command: InboxCommand; by: "rules" | "model" }
  | { ok: false; text: string; choices?: CommandChoice[]; /** True when the line had no list or type the code could find, so a model may try. */ unread?: boolean }

export interface CommandRow {
  id: string
  title: string
  inInbox: boolean
  /** The type it has now ("item" when none). */
  fromType: string
  retype: boolean
  clarify: boolean
}

export interface CommandPlan {
  command: InboxCommand
  title: string
  summary: string[]
  /** Every item that changes, Inbox first. */
  rows: CommandRow[]
  retypeCount: number
  clarifyCount: number
  /** Items on the list left alone, and why, one line each. */
  unchanged: string[]
  warnings: string[]
  /** Stable text for the exact effect. Apply re-plans and refuses if this differs. */
  signature: string
}

const QUOTES = /["“”«»]/g
const Q = `["“”'‘’«»]`

const tidy = (s: string) =>
  s
    .trim()
    .replace(/^["“”'‘’«»]+|["“”'‘’«».,!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()

/** Words that end an unquoted name: "on Heroes are People" stops "Heroes" at "are". */
const STOP = String.raw`(?=\s+(?:are|is|be|become|becomes|to|as|into|and|then|so|should|need|needs|must|get|gets|all|items?|type|in\s+the\s+inbox|from)\b|\s*[,.;:!?]|\s*$)`

/** Item types by every name a person might use: the name, the plural, the item label. */
export function resolveTypeLoose(world: World, words: string): Resolved {
  const q = tidy(words).toLowerCase()
  if (!q) return { ok: false, error: "Which item type?", noun: "item type" }
  const keys = (t: ItemTypeDefinition) =>
    [t.name, t.pluralName, t.itemLabel, String(t.id)].filter((s): s is string => !!s).map((s) => s.toLowerCase().trim())
  const one = (s: string) => (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") ? s.slice(0, -1) : s)
  const exact = world.types.filter((t) => keys(t).some((k) => k === q || one(k) === one(q)))
  if (exact.length === 1) return { ok: true, id: String(exact[0]!.id), name: exact[0]!.name }
  if (exact.length > 1) {
    return {
      ok: false,
      error: `"${tidy(words)}" fits more than one item type: ${exact.map((t) => `"${t.name}"`).join(", ")}. Say which.`,
      noun: "item type",
      options: exact.map((t) => t.name),
      choices: exact.map((t) => ({ id: String(t.id), name: t.name })),
    }
  }
  return resolveType(world, tidy(words))
}

/** The line with `words` (and the quotes around them) replaced by `"name"`. */
function swap(text: string, words: string, name: string): string {
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1
  if (at < 0) return text
  const q = /["“”'‘’«»]/
  const from = q.test(text[at - 1] ?? "") ? at - 1 : at
  const to = at + words.length + (q.test(text[at + words.length] ?? "") ? 1 : 0)
  return `${text.slice(0, from)}"${name}"${text.slice(to)}`
}

function failed(text: string, words: string, r: Extract<Resolved, { ok: false }>): CommandRead {
  const names = r.choices?.length ? r.choices.map((c) => ({ label: c.detail ? `${c.name} · ${c.detail}` : c.name, name: c.name })) : (r.options ?? []).map((n) => ({ label: n, name: n }))
  const choices = names.map((c) => ({ label: c.label, text: swap(text, words, c.name) })).filter((c) => c.text !== text)
  return { ok: false, text: r.error, ...(choices.length ? { choices } : {}) }
}

const CLARIFY =
  /\bclarif(?:y|ies|ied|ying)\b|\bmark(?:ed)?\s+(?:them\s+|it\s+|those\s+|all\s+)*(?:as\s+)?(?:clarified|done|filed)\b|\bout\s+of\s+(?:the\s+|my\s+)?inbox\b|\b(?:remove|take|clear|move|get|pull)\b[^.;]*?\b(?:from|out\s+of|off)\s+(?:the\s+|my\s+)?inbox\b|\bleave\s+(?:the\s+|my\s+)?inbox\b|\bfile\s+(?:them|it|those|these|all)\b/i
const INBOX_ONLY =
  /\b(?:only|just)\b[^.;]*\binbox\b|\binbox\s+(?:items|ideas|ones|captures)\b|\b(?:that\s+are|which\s+are|still)\s+in\s+(?:the\s+|my\s+)?inbox\b|\bin\s+(?:the\s+|my\s+)?inbox\s+(?:that|which|who)\b/i

/** Where the list is named: [the words, how sure the shape is]. Quoted shapes first. */
function listWords(text: string): string | null {
  const shapes = [
    new RegExp(String.raw`\blists?\s+(?:of|called|named|titled|for)?\s*${Q}([^"“”«»]+?)${Q}`, "i"),
    new RegExp(String.raw`${Q}([^"“”«»]+?)${Q}\s+lists?\b`, "i"),
    new RegExp(String.raw`\b(?:on|in|from|of)\s+(?:the\s+|my\s+)?${Q}([^"“”«»]+?)${Q}`, "i"),
    new RegExp(String.raw`\blists?\s+(?:of|called|named|titled|for)\s+(?:the\s+|my\s+)?([\w'&][\w'& -]*?)${STOP}`, "i"),
    new RegExp(String.raw`\b(?:on|in|from)\s+(?:the\s+|my\s+)?([\w'&][\w'& -]*?)\s+lists?\b`, "i"),
    new RegExp(String.raw`\blist\s+([\w'&][\w'& -]*?)${STOP}`, "i"),
    new RegExp(String.raw`\b(?:on|from)\s+(?:the\s+|my\s+)?([\w'&][\w'& -]*?)${STOP}`, "i"),
  ]
  for (const re of shapes) {
    const m = re.exec(text)
    const w = m?.[1] && tidy(m[1])
    if (w && !/^(?:the|my|list|inbox|it|them|this|that)$/i.test(w)) return w
  }
  return null
}

/** Where the type is named. */
function typeWords(text: string): string | null {
  const verbs = String.raw`(?:are|is|be|become|becomes|as|into|to|make\s+(?:them|those|these|it|all(?:\s+of\s+them)?)|set\s+(?:them|those|these|it)\s+(?:to|as))`
  const shapes = [
    new RegExp(String.raw`\b(?:item\s+)?type\s*(?:of|to|=|:|as)?\s*${Q}([^"“”«»]+?)${Q}`, "i"),
    new RegExp(String.raw`${Q}([^"“”«»]+?)${Q}\s+(?:item\s+)?(?:items?|type|things?|entries|records)\b`, "i"),
    new RegExp(String.raw`\b${verbs}\s+(?:all\s+)?(?:an?\s+)?${Q}([^"“”«»]+?)${Q}`, "i"),
    new RegExp(String.raw`\b(?:item\s+)?type\s*(?:of|to|=|:|as)?\s+([\w'&][\w'& -]*?)${STOP}`, "i"),
    new RegExp(String.raw`\b${verbs}\s+(?:all\s+)?(?:an?\s+)?([\w'&][\w'& -]*?)\s+(?:item\s+)?(?:items?|type|things?|entries|records)\b`, "i"),
    new RegExp(String.raw`\b${verbs}\s+(?:all\s+)?(?:an?\s+)?([\w'&][\w'& -]*?)${STOP}`, "i"),
  ]
  for (const re of shapes) {
    const m = re.exec(text)
    const w = m?.[1] && tidy(m[1])
    if (w && !/^(?:the|my|list|inbox|it|them|clarified|done|filed|out|removed)$/i.test(w)) return w
  }
  return null
}

/** A real list or type name found word for word in the line. */
interface Mention {
  kind: "list" | "type"
  id: string
  name: string
  start: number
  end: number
  quoted: boolean
  score: number
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** Type words too common to name a type unless quoted or cued ("the items on…", "tasks"). */
const GENERIC = new Set(["item", "items", "task", "tasks", "note", "notes", "log", "logs", "action", "actions", "thing", "things"])

const LIST_BEFORE = /\b(?:on|in|from|of|list|lists|called|named|titled)\s+(?:the\s+|my\s+|list\s+|of\s+)*["“'‘«]?$/i
const LIST_AFTER = /^["”'’»]?\s+lists?\b/i
const TYPE_BEFORE =
  /(?:\b(?:are|is|be|become|becomes|as|into|to|type|types)\s+(?:all\s+)?(?:an?\s+)?|\bmake\s+(?:them|those|these|it|everyone|everybody|everything|all(?:\s+of\s+them)?)\s+(?:all\s+)?(?:an?\s+)?|\bmake\s+(?:an?\s+)?)["“'‘«]?$/i
const TYPE_AFTER = /^["”'’»]?\s+(?:item\s+)?(?:items?|type|things?|entries|records)\b/i
/** "all the people on …": the word names the items being picked, not what they become. */
const REFERENCE = /\b(?:all|the|every|those|these|any)\s+["“'‘«]?$/i
const REFERENCE_AFTER = /^["”'’»]?\s+(?:on|in|from|who|that)\b/i

function mentions(text: string, world: World): Mention[] {
  const found: Mention[] = []
  const scan = (kind: Mention["kind"], id: string, name: string, key: string) => {
    if (key.length < 2) return
    const re = new RegExp(`(?<![\\w])${esc(key)}(?![\\w])`, "gi")
    for (const m of text.matchAll(re)) {
      const start = m.index!
      const end = start + m[0].length
      const before = text.slice(Math.max(0, start - 40), start)
      const after = text.slice(end, end + 30)
      const quoted = /["“'‘«]$/.test(before) && /^["”'’»]/.test(after)
      let score = quoted ? 1 : 0
      if (kind === "list") {
        if (LIST_BEFORE.test(before)) score += 2
        if (LIST_AFTER.test(after)) score += 2
        if (TYPE_AFTER.test(after) && !LIST_AFTER.test(after)) score -= 1
        // "to do" and "To do" can both be lists: the exact spelling breaks a tie, so a key that sends it reads back.
        if (m[0] === key) score += 0.5
      } else {
        if (TYPE_BEFORE.test(before)) score += 2
        if (TYPE_AFTER.test(after)) score += 2
        // "on the Heroes list People": that "list" closes the list's name, it does not open this one.
        const closesList = /\blists?\s+["“'‘«]?$/i.test(before) && listEnds.some((e) => /^\s+lists?\s+["“'‘«]?$/i.test(text.slice(e, start)))
        if ((LIST_BEFORE.test(before) && !closesList) || LIST_AFTER.test(after)) score -= 2
        if (REFERENCE.test(before) && REFERENCE_AFTER.test(after)) score -= 3
      }
      found.push({ kind, id, name, start, end, quoted, score })
    }
  }
  for (const l of world.lists) {
    if (l.id.startsWith("__")) continue
    scan("list", l.id, l.name, l.name.trim())
  }
  const listEnds = found.map((m) => m.end)
  for (const t of world.types) {
    const keys = new Set([t.name, t.pluralName, t.itemLabel].filter((k): k is string => !!k).map((k) => k.trim().toLowerCase()))
    for (const k of keys) scan("type", String(t.id), t.name, k)
  }
  // Longest name wins a span: "Book club" over "Book".
  return found.filter((m) => !found.some((o) => o !== m && o.kind === m.kind && o.start <= m.start && o.end >= m.end && o.end - o.start > m.end - m.start))
}

const overlaps = (a: Mention, b: Mention) => a.start < b.end && b.start < a.end

/** The best mention of a kind, or a tie of different things (never guessed). */
function best(ms: Mention[]): { one?: Mention; tie?: Mention[] } {
  if (!ms.length) return {}
  const top = Math.max(...ms.map((m) => m.score))
  const atTop = ms.filter((m) => m.score === top)
  const ids = [...new Set(atTop.map((m) => m.id))]
  if (ids.length === 1) return { one: atTop[0] }
  return { tie: ids.map((id) => atTop.find((m) => m.id === id)!) }
}

/** The one plain line every command can be said as. Keys send it, so a pick always reads back exactly. */
export function canonical(listName: string, typeName: string | undefined, clarify: boolean, inboxOnly: boolean): string {
  const who = inboxOnly ? `the Inbox items on the list "${listName}"` : `everything on the list "${listName}"`
  const parts = [typeName ? `${who} is "${typeName}" items` : `${who}`, clarify ? (typeName ? "and clarify them" : "clarify them") : ""]
  return typeName ? parts.filter(Boolean).join(", ") : `clarify ${who}`
}

/** The last words of a loose span, for an error that names what was typed and not the whole clause. */
const tail = (s: string, n = 2) => s.split(/\s+/).slice(-n).join(" ")

/**
 * Read one typed line. Code only. A miss returns what was unclear and keys for each fit;
 * `unread` marks a line with no list in it at all, where a model may help.
 */
export function readInboxCommand(raw: string, world: World): CommandRead {
  const text = raw.replace(/\s+/g, " ").trim()
  if (!text) return { ok: false, text: "Say which list, and what its items should become." }
  const clarify = CLARIFY.test(text)
  const inboxOnly = INBOX_ONLY.test(text)
  const ms = mentions(text, world)
  /** The type a list-tie key should keep: the best cued type, if any. */
  const guessType = () => best(ms.filter((m) => m.kind === "type" && m.score > 0)).one?.name

  // The list: a name found word for word, picked by the words around it.
  let list: Resolved | null = null
  let listSpan: Mention | undefined
  const lists = best(ms.filter((m) => m.kind === "list"))
  if (lists.tie) {
    return {
      ok: false,
      text: `That names more than one list: ${lists.tie.map((m) => `"${m.name}"`).join(", ")}. Which one?`,
      choices: lists.tie.map((m) => ({ label: m.name, text: canonical(m.name, guessType(), clarify, inboxOnly) })),
    }
  }
  if (lists.one) {
    listSpan = lists.one
    list = { ok: true, id: lists.one.id, name: lists.one.name }
  } else {
    const lw = listWords(text)
    if (!lw) return { ok: false, unread: true, text: `I could not find a list in that. Try: everything on the list "Heroes" is "People" items, and clarify them.` }
    list = resolveList(world, lw)
    if (!list.ok) return failed(text, lw, list)
  }

  // The type: a cued mention, or the one plain mention that is not a common word.
  const typeMs = ms.filter((m) => m.kind === "type" && !(listSpan && overlaps(m, listSpan)))
  let type: Resolved | null = null
  const cued = best(typeMs.filter((m) => m.score > 0))
  if (cued.tie) {
    return {
      ok: false,
      text: `That names more than one item type: ${cued.tie.map((m) => `"${m.name}"`).join(", ")}. Which one?`,
      choices: cued.tie.map((m) => ({ label: m.name, text: canonical(list!.ok ? list!.name : "", m.name, clarify, inboxOnly) })),
    }
  }
  if (cued.one) type = { ok: true, id: cued.one.id, name: cued.one.name }
  else {
    const plain = typeMs.filter((m) => m.score === 0 && !GENERIC.has(text.slice(m.start, m.end).toLowerCase()))
    const ids = [...new Set(plain.map((m) => m.id))]
    if (ids.length === 1) type = { ok: true, id: plain[0]!.id, name: plain[0]!.name }
  }
  if (!type) {
    // A type said in a type shape but not a real name: say so, with the closest names.
    const tw = typeWords(text)
    const listWordsLower = listSpan ? text.slice(listSpan.start, listSpan.end).toLowerCase() : ""
    if (tw && tw.toLowerCase() !== listWordsLower && !GENERIC.has(tw.toLowerCase())) {
      const words = tw.split(/\s+/).length > 2 ? tail(tw) : tw
      const r = resolveTypeLoose(world, words)
      if (r.ok) type = r
      else if (!clarify || /["“'‘«]/.test(text)) return failed(text, words, r)
    }
  }
  if (!type && !clarify) {
    return { ok: false, unread: true, text: `I found the list "${list.name}", but not what to do with it. Name an item type ("are People items"), or say "clarify them", or both.` }
  }
  return {
    ok: true,
    by: "rules",
    command: {
      listId: list.id,
      listName: list.name,
      ...(type?.ok ? { typeId: type.id, typeName: type.name } : {}),
      clarify,
      inboxOnly,
    },
  }
}

// ------------------------------------------------------------------ model slots

export const COMMAND_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    list: { type: "string" },
    type: { type: "string" },
    clarify: { type: "boolean" },
    inboxOnly: { type: "boolean" },
  },
  required: ["list", "type", "clarify", "inboxOnly"],
}

export const COMMAND_SYSTEM = `You read one instruction for the Inbox of a personal planner, Brain2, and fill four slots. You never act.
- "list": the exact name of the list whose items the instruction is about, copied from the list names given. Empty if none is named.
- "type": the exact name of the item type those items should become, copied from the type names given. Empty if no type is named.
- "clarify": true when the person wants the items taken out of the Inbox (clarify, file, remove from inbox, mark done).
- "inboxOnly": true only when the person limits it to items still in the Inbox.
Copy names exactly. Never invent a name. Leave a slot empty rather than guess.`

export function commandPrompt(text: string, world: World): string {
  const lists = world.lists.filter((l) => !l.id.startsWith("__")).slice(0, 400).map((l) => l.name)
  const types = world.types.map((t) => (t.pluralName && t.pluralName !== t.name ? `${t.name} (${t.pluralName})` : t.name))
  return `Instruction: ${text}\n\nList names:\n${lists.join("\n")}\n\nItem type names:\n${types.join("\n")}`
}

/** A model's slots, resolved through the same doors as the code. */
export function commandFromModel(out: unknown, text: string, world: World): CommandRead {
  const o = (out && typeof out === "object" ? out : {}) as Record<string, unknown>
  const lw = typeof o.list === "string" ? tidy(o.list) : ""
  const tw = typeof o.type === "string" ? tidy(o.type.replace(/\s*\([^)]*\)\s*$/, "")) : ""
  if (!lw) return { ok: false, text: "I could not find a list in that. Name it in quotes: the list \"Heroes\"." }
  const list = resolveList(world, lw)
  if (!list.ok) return failed(text, lw, list)
  const type = tw ? resolveTypeLoose(world, tw) : null
  if (type && !type.ok) return failed(text, tw, type)
  const clarify = o.clarify === true || CLARIFY.test(text)
  if (!type && !clarify) return { ok: false, text: `I found the list "${list.name}", but not what to do with it.` }
  return {
    ok: true,
    by: "model",
    command: { listId: list.id, listName: list.name, ...(type?.ok ? { typeId: type.id, typeName: type.name } : {}), clarify, inboxOnly: o.inboxOnly === true },
  }
}

// ------------------------------------------------------------------ plan and apply

const typeLabel = (world: World, id: string | undefined) => {
  if (!id) return "Item"
  return world.types.find((t) => String(t.id) === id)?.name ?? id
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function planInboxCommand(cmd: InboxCommand, world: World): CommandPlan {
  const on = onTest(world, cmd.listId)
  const members = world.tasks.filter(on)
  const inInbox = (t: Task) => t.stage === "inbox" && !t.completed
  const rows: CommandRow[] = []
  const unchanged: string[] = []
  let filedLeft = 0
  for (const t of members) {
    const inbox = inInbox(t)
    if (cmd.inboxOnly && !inbox) {
      filedLeft++
      continue
    }
    const retype = !!cmd.typeId && String(t.type ?? "") !== cmd.typeId
    const clarify = cmd.clarify && inbox
    if (!retype && !clarify) {
      unchanged.push(`${itemTitleOrUntitled(t)}: already ${cmd.typeName ?? "set"}${cmd.clarify && !inbox ? ", not in the Inbox" : ""}`)
      continue
    }
    rows.push({ id: t.id, title: itemTitleOrUntitled(t), inInbox: inbox, fromType: typeLabel(world, t.type ? String(t.type) : undefined), retype, clarify })
  }
  rows.sort((a, b) => Number(b.inInbox) - Number(a.inInbox) || a.title.localeCompare(b.title))
  const retypeCount = rows.filter((r) => r.retype).length
  const clarifyCount = rows.filter((r) => r.clarify).length
  const inboxRows = members.filter(inInbox).length

  const doing = [cmd.typeName && `become ${cmd.typeName}`, cmd.clarify && "leave the Inbox"].filter(Boolean).join(" and ")
  const title = `Items on "${cmd.listName}"${cmd.inboxOnly ? " still in the Inbox" : ""} ${doing}`
  const summary: string[] = []
  summary.push(`"${cmd.listName}" holds ${plural(members.length, "item")}; ${inboxRows} ${inboxRows === 1 ? "is" : "are"} in the Inbox.`)
  if (cmd.typeName) summary.push(`${plural(retypeCount, "item")} ${retypeCount === 1 ? "becomes" : "become"} item type ${cmd.typeName}. Their details, lists and notes stay.`)
  if (cmd.clarify) summary.push(`${plural(clarifyCount, "Inbox item")} ${clarifyCount === 1 ? "is" : "are"} clarified: out of the Inbox, still on "${cmd.listName}" and every other list they have.`)
  if (cmd.inboxOnly && filedLeft) summary.push(`${plural(filedLeft, "filed item")} on the list ${filedLeft === 1 ? "is" : "are"} left alone, as asked.`)

  const warnings: string[] = []
  if (!members.length) warnings.push(`"${cmd.listName}" has no items.`)
  if (cmd.typeId) {
    const pinnedElsewhere = new Map<string, number>()
    for (const r of rows.filter((x) => x.retype)) {
      const t = world.tasks.find((x) => x.id === r.id)!
      for (const id of t.lists ?? []) {
        const l = world.lists.find((x) => x.id === id)
        const pins = l ? listAllowedTypeIds(l).map(String) : []
        if (l && pins.length && !pins.includes(cmd.typeId)) pinnedElsewhere.set(l.name, (pinnedElsewhere.get(l.name) ?? 0) + 1)
      }
    }
    for (const [name, n] of pinnedElsewhere) {
      warnings.push(`The list "${name}" pins another item type, so ${n} of these items still ${n === 1 ? "reads" : "read"} as that type there.`)
    }
  }
  const signature = JSON.stringify([cmd.listId, cmd.typeId ?? "", cmd.clarify, cmd.inboxOnly, rows.map((r) => [r.id, r.retype, r.clarify])])
  return { command: cmd, title, summary, rows, retypeCount, clarifyCount, unchanged, warnings, signature }
}

/** Write the plan: the type first, then the Inbox items leave through the Inbox's own clarify. */
export function applyInboxCommand(tasks: Task[], plan: CommandPlan): Task[] {
  const typeId = plan.command.typeId
  const retype = new Set(plan.rows.filter((r) => r.retype).map((r) => r.id))
  const typed = typeId && retype.size ? tasks.map((t) => (retype.has(t.id) ? { ...t, type: typeId } : t)) : tasks
  return clarifyInboxItems(
    typed,
    plan.rows.filter((r) => r.clarify).map((r) => r.id),
  )
}

/** Strip the quotes a person typed, for echoing their words back. */
export const plainWords = (s: string) => s.replace(QUOTES, "").trim()
