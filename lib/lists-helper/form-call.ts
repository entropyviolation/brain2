/**
 * lib/lists-helper/form-call.ts — A filled tool form (words) → a checked tool call (pure, code only)
 *
 * The second half of the soft parse (`soft-parse.ts`). A model fills a tool's form (`tool-forms.ts`) with words;
 * this file decides what they may do. Law 3 of `docs/BIMBY_SOFT_PARSE_PLAN.md`: every value comes from the line or
 * the vault. A value whose words are not in the line is refused. A list, type, folder or attribute must resolve to
 * a real one. What fails becomes a question, never a guess. The answer is the parser's own `Intent`.
 */

import { hideLegends } from "@/lib/list-view-features/hide-toggle"
import { parseSpan, type DueFilter } from "./dates"
import { failed, parseAttributePairs, shoppingName, type Context, type Intent } from "./parse"
import { TYPE_WORD } from "./parse-setup"
import { itemIdsIn, resolveFolder, resolveList, resolveType, titleOf, type Resolved } from "./resolve"
import { toolForm, type FormField } from "./tool-forms"
import type { CollectDest, CollectFilter, ListSetupOp, ToolName, World } from "./types"
import { findViewFeature, listAttributeDefs, resolveAttribute } from "./view-feature"

/** A form as filled: field name → words. Straight from a model or the taught list, so nothing in it is trusted. */
export type FilledForm = Record<string, string | string[] | boolean>

const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((x) => x && !/^(the|a|an|my|our)$/.test(x))
    .map((x) => (x.length > 3 && x.endsWith("s") && !x.endsWith("ss") ? x.slice(0, -1) : x))

/** True when the value's words stand in the line, in order and together (case, articles and a plural s aside). */
export function inLine(value: string, line: string): boolean {
  const v = tokens(value)
  return v.length > 0 && ` ${tokens(line).join(" ")} `.includes(` ${v.join(" ")} `)
}

/** What a small model writes in a field it has nothing for, or for the list already open. */
const EMPTY = /^(?:none|null|n\/?a|unknown|empty|unspecified|any|all|undefined|-|(?:the\s+|this\s+)?(?:current\s+|open\s+|working\s+)?(?:list|one)|this|here)?$/i

const err = (text: string): Intent => ({ kind: "error", text })
const isFail = (x: unknown): x is Intent => !!x && typeof x === "object" && "kind" in x

/** Keep the fields the tool has, trimmed, empty ones dropped. A shape the form does not allow is dropped too. */
export function cleanForm(tool: ToolName, raw: unknown): FilledForm {
  const out: FilledForm = {}
  if (!raw || typeof raw !== "object") return out
  for (const f of toolForm(tool).fields) {
    const v = (raw as Record<string, unknown>)[f.name]
    if (f.kind === "flag") {
      if (v === true) out[f.name] = true
    } else if (Array.isArray(v)) {
      const rows = [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter((x) => !EMPTY.test(x)))]
      if (rows.length) out[f.name] = rows.slice(0, 50)
    } else if (f.kind === "choice") {
      if (typeof v === "string" && f.choices?.includes(v)) out[f.name] = v
    } else if (typeof v === "string" && !EMPTY.test(v.trim())) out[f.name] = v.trim()
  }
  return out
}

/** The one real list the line names after a word like "to" or "on". Undefined when none, or more than one. */
function placeNamed(w: World, line: string): string | undefined {
  const said = ` ${tokens(line).join(" ")} `
  const hits = w.lists.filter((l) => !/^__/.test(l.id) && tokens(l.name).length > 0 && ["to", "on", "onto", "in", "into", "from", "of"].some((p) => [" ", " list ", " item in ", " item on "].some((gap) => said.includes(` ${p}${gap}${tokens(l.name).join(" ")} `))))
  // "Books" inside "Books I own" is the longer name.
  const longest = hits.filter((l) => !hits.some((o) => o !== l && tokens(o.name).length > tokens(l.name).length && ` ${tokens(o.name).join(" ")} `.includes(` ${tokens(l.name).join(" ")} `)))
  return longest.length === 1 ? longest[0]!.id : undefined
}

/** Fields whose words are not in the line. A `choice` is one of ours, so it is checked by the tool's own rule. */
function madeUp(fields: FormField[], form: FilledForm, line: string): { field: string; value: string }[] {
  return fields.flatMap((f) => {
    const v = form[f.name]
    if (v === undefined || typeof v === "boolean" || f.kind === "choice") return []
    const values = f.kind === "pairs" ? Object.values(parseAttributePairs(String(v))) : Array.isArray(v) ? v : [v]
    return values.filter((x) => !inLine(x, line)).map((value) => ({ field: f.name, value }))
  })
}

/**
 * Keep the pairs whose name the line says. "Walden by Henry David Thoreau" names no attribute, so the pair is left
 * out and its words are returned, to be said back on the card. Mutates `form`.
 */
function dropUnnamedPairs(fields: FormField[], form: FilledForm, line: string): string[] {
  return fields.flatMap((f) => {
    if (f.kind !== "pairs" || typeof form[f.name] !== "string") return []
    const said = form[f.name] as string
    const pairs = Object.entries(parseAttributePairs(said))
    const kept = pairs.filter(([name]) => inLine(name, line))
    if (kept.length) form[f.name] = kept.map(([k, v]) => `${k}: ${v}`).join("; ")
    else delete form[f.name]
    return pairs.length ? pairs.filter((x) => !kept.includes(x)).map(([k, v]) => `${k}: ${v}`) : [`${f.name}: ${said}`]
  })
}

/** Tools a small model reaches for too easily: the line must hold one of these words, or the tool is not offered. */
const NEEDS_WORD: Partial<Record<ToolName, RegExp>> = {
  "lookup-id": /\bids?\b/i,
  "view-feature": /\b(?:button|toggle|bar|key|feature|semantic|by meaning)\b/i,
  "list-link": /\b(?:items?|all|every|everything|things|stuff|copy|copies|link|sync|both)\b/i,
  "exclusive-type": /\b(?:types?|not|n['’]t|stop|only|remove|primary)\b|n['’]t\b/i,
}

/** Whether the line has any word this tool needs. */
export const lineFits = (tool: ToolName, line: string): boolean => NEEDS_WORD[tool]?.test(line) ?? true

/** One filled form → the call it means, or the question it leaves. `line` is what the person typed. */
export function formToIntent(w: World, tool: ToolName, raw: unknown, line: string, ctx: Context = {}): Intent {
  if (!lineFits(tool, line)) return { kind: "none" }
  const form = cleanForm(tool, raw)
  const left = dropUnnamedPairs(toolForm(tool).fields, form, line)
  const intent = checkedCall(w, tool, form, line, ctx)
  return intent.kind === "tool" && left.length ? { ...intent, notes: [...(intent.notes ?? []), ...left] } : intent
}

function checkedCall(w: World, tool: ToolName, form: FilledForm, line: string, ctx: Context): Intent {
  // The model may name the open list, which the line need not say.
  const open = ctx.listId ? w.lists.find((l) => l.id === ctx.listId)?.name.toLowerCase() : undefined
  for (const f of toolForm(tool).fields) if (f.kind === "list" && open && String(form[f.name] ?? "").toLowerCase() === open && !inLine(open, line)) delete form[f.name]

  const invented = madeUp(toolForm(tool).fields, form, line)[0]
  if (invented) return err(`I couldn't find "${invented.value}" in your words, so I won't use it as the ${invented.field}. Say the ${invented.field} in your line.`)

  const text = (name: string): string | undefined => (typeof form[name] === "string" ? (form[name] as string) : undefined)
  const many = (name: string): string[] => (Array.isArray(form[name]) ? (form[name] as string[]) : text(name) ? [text(name)!] : [])
  const resolved = (words: string | undefined, by: (w: World, x: string) => Resolved): string | undefined | Intent => {
    if (!words) return undefined
    const bare = by === resolveList ? words.replace(/^(?:the\s+)?list\s+/i, "").replace(/\s+list$/i, "") : by === resolveType ? words.replace(/\s+(?:item\s*)?(?:type|items?)$/i, "") : words
    const r = by(w, bare)
    if (r.ok) return r.id
    // The whole words first failed bare; a list really called "Reading list" is tried as written.
    const whole = bare === words ? r : by(w, words)
    return whole.ok ? whole.id : failed(line, words, r)
  }
  const list = (name = "list") => {
    const id = resolved(text(name), resolveList)
    if (name !== "list" || typeof id === "string") return id
    // The model left the list out, or put other words there: a list the line names wins over the open one, so
    // "add Emma to Books" never lands on the list that happens to be open.
    const said = placeNamed(w, line)
    if (said) return said
    return isFail(id) && ctx.listId && /\b(?:this|the open|the current)\s+list\b|\bhere\b/i.test(line) ? undefined : id
  }
  const type = (name = "type") => resolved(text(name), resolveType)
  const missing = (what: string) => err(`I read that as a job for ${tool.replace(/-/g, " ")}, but not ${what}. Say it again with that in it.`)
  const whichList = err("Which list? Name it, or pick it under WORKING IN first.")

  switch (tool) {
    case "find-items": {
      const [t, named] = [type(), list()]
      // "every" or "find" copied into the words field would match no name at all.
      const words = tokens(text("text") ?? "").every((x) => /^(?:every|all|any|each|find|show|list|see|what|which|how|many|item|thing|everything)$/.test(x)) ? undefined : text("text")
      if (isFail(named)) return named
      // Nothing is written here, so an unknown type on a known list is left out and said back.
      if (isFail(t) && !named) return t
      const typeId = isFail(t) ? undefined : t
      const listId = named ?? (typeId ? undefined : ctx.listId)
      if (!typeId && !listId && !words && !text("lacks")) return missing("which items")
      return { kind: "tool", call: { tool, typeId, listId, text: words, lacksAttribute: text("lacks") }, ...(isFail(t) ? { notes: [`only ${text("type")}`] } : {}) }
    }
    case "find-duplicates": {
      const [typeId, named] = [type(), list()]
      if (isFail(typeId)) return typeId
      if (isFail(named)) return named
      return { kind: "tool", call: { tool, typeId, listId: named ?? (typeId ? undefined : ctx.listId) } }
    }
    case "exclusive-type": {
      const [keep, drop] = [type("keep"), type("drop")]
      if (isFail(keep)) return keep
      if (isFail(drop)) return drop
      if (!keep || !drop || keep === drop) return missing("which type stays and which goes")
      return { kind: "tool", call: { tool, keep, drop } }
    }
    case "copy-attributes": {
      const from = text("from")
      if (!from) return missing("the item to copy from")
      const id = itemIdsIn(w, from).known[0]
      const named = id ? [] : w.tasks.filter((t) => titleOf(t).toLowerCase() === from.toLowerCase())
      if (!id && named.length !== 1) return err(named.length ? `${named.length} items are called "${from}". Say the item's id.` : `I can't find an item called "${from}".`)
      const [typeId, listId] = [type(), list()]
      if (isFail(typeId)) return typeId
      if (isFail(listId)) return listId
      if (!typeId && !listId && !ctx.listId) return missing("which items get them")
      return { kind: "tool", call: { tool, fromItemId: id ?? named[0]!.id, ...(typeId ? { typeId } : {}), ...(listId || !typeId ? { listId: listId ?? ctx.listId } : {}) } }
    }
    case "retype-items": {
      const [f, l] = [type("from"), list()]
      // "retype the Film Night items": a list's name in the type field is the list.
      const asList = isFail(f) ? w.lists.filter((x) => x.name.toLowerCase() === text("from")!.toLowerCase()) : []
      const from = asList.length === 1 ? undefined : f
      const named = asList.length === 1 ? asList[0]!.id : l
      if (isFail(from)) return from
      if (isFail(named)) return named
      const listId = named ?? (from ? undefined : ctx.listId)
      if (!from && !listId) return whichList
      const scope = { ...(from ? { from } : {}), ...(listId ? { listId } : {}) }
      // A new type only when the person said "new type"; otherwise an unknown one is asked about.
      const fresh = text("new type") ?? text("to")
      if (fresh && /\bnew\s+(?:item\s+)?type\b/i.test(line)) return { kind: "tool", call: { tool, to: "", newTypeName: fresh, ...scope } }
      const words = text("to") ?? fresh
      if (!words) return missing("the type they become")
      const to = resolved(words, resolveType)
      if (!isFail(to)) return { kind: "tool", call: { tool, to: to!, ...scope } }
      if (to.kind !== "error" || !listId || from) return to
      const make = { label: `Make a new type "${words}"`, text: `apply new item type "${words}" to all items in list "${listId}"` }
      return { ...to, suggest: [...(to.suggest ?? []), make] }
    }
    case "add-items": {
      const named = list()
      if (isFail(named)) return named
      const listId = named ?? ctx.listId
      if (!listId) return whichList
      const titles = many("titles")
      if (!titles.length) return missing("what to add")
      return { kind: "tool", call: { tool, listId, titles, attributes: parseAttributePairs(text("attributes") ?? "") } }
    }
    case "merge-lists": {
      const ids: string[] = []
      // Which list stays is the person's to say; unsaid, the tool keeps the fuller one.
      const [keepId, typeId] = [/\binto\b|\bkeep\b/i.test(line) ? list("keep") : undefined, type()]
      for (const words of many("lists")) {
        const id = resolved(words, resolveList)
        if (isFail(id)) return id
        if (id) ids.push(id)
      }
      if (isFail(keepId)) return keepId
      if (isFail(typeId)) return typeId
      const listIds = [...new Set([...ids, ...(keepId ? [keepId] : [])])]
      if (listIds.length < 2) return missing("two or more lists")
      return { kind: "tool", call: { tool, listIds, ...(keepId ? { keepId } : {}), ...(typeId ? { typeId } : {}) } }
    }
    case "lookup-id": {
      const what = text("kind")
      const words = text("name")
      if (!what || !words) return missing("whose id you want")
      const folderId = what === "list" ? resolved(text("folder"), resolveFolder) : undefined
      if (isFail(folderId)) return folderId
      return { kind: "tool", call: { tool, what: what === "item type" ? "type" : (what as "list" | "item" | "folder"), words, ...(folderId ? { folderId } : {}) } }
    }
    case "shopping-list": {
      const skip: string[] = []
      for (const words of many("skip")) {
        const id = resolved(words, resolveList)
        if (isFail(id)) return id
        if (id) skip.push(id)
      }
      // The name is what follows "called", or a new dated one: "turn Groceries into a shopping list" names no new list.
      return { kind: "tool", call: { tool, name: shoppingName(line, ctx.now ?? new Date()), mustHave: many("must have"), ...(skip.length ? { skipListIds: skip } : {}) } }
    }
    case "view-feature": {
      const named = list()
      if (isFail(named)) return named
      const on = w.lists.find((l) => l.id === (named ?? ctx.listId))
      if (!on) return whichList
      const defs = listAttributeDefs(w, on)
      const attribute = (words: string): string | Intent => {
        const r = resolveAttribute(defs, words)
        return r.ok ? r.def.id : err(`"${on.name}" has no attribute called "${words}".${r.options.length ? ` Did you mean ${r.options.join(", ")}?` : ` Its attributes: ${defs.slice(0, 12).map((d) => d.name).join(", ") || "none"}.`}`)
      }
      const label = text("label")
      if (text("kind") === "remove") {
        const f = label ? findViewFeature(on, label) : undefined
        return f ? { kind: "tool", call: { tool, op: "remove", listId: on.id, featureId: f.id } } : missing("which button or bar to take off")
      }
      if (text("kind") === "semantic search") {
        if (!text("attribute")) return missing("the attribute to search")
        const id = attribute(text("attribute")!)
        if (typeof id !== "string") return id
        return { kind: "tool", call: { tool, op: "add", listId: on.id, kind: "semantic-search", label: label ?? `Search ${text("attribute")}`, attributeId: id } }
      }
      const matches: { attributeId: string; value: string }[] = []
      for (const [name, value] of Object.entries(parseAttributePairs(text("matches") ?? ""))) {
        const id = attribute(name)
        if (typeof id !== "string") return id
        matches.push({ attributeId: id, value })
      }
      if (!matches.length) return missing("which items the button hides")
      return { kind: "tool", call: { tool, op: "add", listId: on.id, kind: "hide-toggle", ...hideLegends({ hideLabel: label }, matches), matches } }
    }
    case "list-setup": {
      const named = list()
      if (isFail(named)) return named
      const listId = named ?? ctx.listId
      if (!listId) return whichList
      const ops: ListSetupOp[] = []
      if (text("description")) ops.push({ op: "describe", text: text("description")! })
      const name = text("attribute")
      if (name) {
        // The kind is read from the person's own type word, never from the model's pick alone.
        const said = Object.keys(TYPE_WORD).filter((k) => new RegExp(`\\b${k.replace("/", "\\/")}\\b`, "i").test(line)).sort((a, b) => b.length - a.length)[0]
        if (!said || tokens(name).includes(said)) return err(`What kind of attribute is "${name}": checkbox, toggle, selection, text, number or date? Say it like: add a text attribute called "${name}".`)
        const kind = TYPE_WORD[said]!
        const value = text("default")
        ops.push({ op: "attribute", name: name[0]!.toUpperCase() + name.slice(1), type: kind.type, ...(kind.type === "selection" ? { options: [] } : {}), ...(kind.display ? { display: kind.display } : {}), ...(value ? { defaultValue: value, backfill: true } : {}) })
      }
      for (const [attribute, value] of Object.entries(parseAttributePairs(text("check sets") ?? ""))) ops.push({ op: "check-sets", attribute, value })
      return ops.length ? { kind: "tool", call: { tool, listId, ops } } : missing("what to set up")
    }
    case "list-link": {
      const [from, named] = [list("from"), list()]
      if (isFail(from)) return from
      if (isFail(named)) return named
      const to = named ?? ctx.listId
      if (!from) return missing("the list to copy from")
      // One list copied onto itself is a misread ("pop soap on Groceries"), not a question worth asking.
      if (from === to) return { kind: "none" }
      if (!to) return whichList
      const said = /\bboth\b/i.test(line) ? "both" : /\b(?:future|from now on|going forward|later|new ones)\b/i.test(line) ? "future" : /\b(?:now|today|current|existing|once)\b/i.test(line) ? "now" : undefined
      if (said) return { kind: "tool", call: { tool, sourceListId: from, targetListId: to, when: said } }
      const base = `All items added to "${from}" should be added to list "${to}" as well.`
      return {
        kind: "error",
        text: "Just the items there now, or also every item added later?",
        suggest: [
          { label: "Now and future", text: `${base} Both now and future.` },
          { label: "Only future ones", text: `${base} Only future items.` },
          { label: "Just the ones now", text: `${base} Just the items there now.` },
        ],
      }
    }
    case "lasts":
      return text("thing") ? { kind: "tool", call: { tool, words: text("thing")! } } : missing("which thing")
    case "collect-items": {
      const [typeId, inId, notIn] = [type(), list("in"), list("not in")]
      if (isFail(typeId)) return typeId
      if (isFail(inId)) return inId
      if (isFail(notIn)) return notIn
      const now = ctx.now ?? new Date()
      const [a, b] = [text("due from"), text("due until")]
      const [from, until] = [a ? parseSpan(a, now) : null, b ? parseSpan(b, now) : null]
      if ((a && !from) || (b && !until)) return err(`I couldn't read "${a && !from ? a : b}" as a date. Try "due this week" or "due by Friday".`)
      const due: DueFilter | undefined = from || until ? { ...(from ? { from: from.from } : {}), ...(until ? { to: until.to } : {}), label: [a, b].filter(Boolean).join(" to ") } : undefined
      const filter: CollectFilter = { ...(typeId ? { typeId } : {}), ...(inId ? { inListIds: [inId] } : {}), ...(notIn ? { notInListIds: [notIn] } : {}), ...(due ? { due } : {}) }
      if (!Object.keys(filter).length) return missing("which items")
      const to = text("to")
      if (!to) return missing("the list they go on")
      let dest: CollectDest
      if (/\bnew\s+list\b/i.test(line)) {
        const folderId = resolved(text("folder"), resolveFolder)
        if (isFail(folderId)) return folderId
        dest = { newList: { name: to, ...(folderId ? { folderId } : {}) } }
      } else {
        const id = resolved(to, resolveList)
        if (isFail(id)) return id
        dest = { listId: id! }
      }
      return { kind: "tool", call: { tool, filter, dest } }
    }
    // A card, a paste or a list set up for it comes first (`needs`), so words alone never reach these.
    case "merge-items":
    case "paste-items":
    case "add-books":
    case "which-of":
    case "log-event":
    case "doc-update":
      return { kind: "none" }
  }
}
