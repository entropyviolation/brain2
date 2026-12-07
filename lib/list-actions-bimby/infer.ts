/**
 * lib/list-actions-bimby/infer.ts — What a button should do, from the words for it (pure)
 *
 * "mark as done", "add to christmas list", "move to books i own", "tag gift", "set status to read", "push to tomorrow", and a state word
 * ("mark as owned", "read", "watched"). A state word is read against the person's own data, in this order:
 * 1. A list that holds that state for the same things ("owned" on "books i want to own" → **Books I Own**). From a
 *    wish list ("want", "to read", "reading") the button moves the item there; otherwise it adds it.
 * 2. A field that holds it: a yes/no field named for it, or a choice with that option (Book Status → "read"). From
 *    a wish list it also marks the item done.
 * 3. Otherwise the button marks the item done, and the reply says so.
 * A target list that does not exist ("add to stocking stuffers") is named for `mint`, which makes it.
 */

import { findList } from "@/lib/list-show-bimby/find"
import { NA_SMART_DAILY, NA_SMART_MONTHLY, NA_SMART_WEEKLY } from "@/lib/na-smart-ids"
import type { AttributeDefinition, AttributeValue, List, SelectionEffect } from "@/lib/types"

export interface InferCtx {
  /** The list the button goes on. */
  home: Pick<List, "id" | "name">
  lists: readonly Pick<List, "id" | "name">[]
  /** Lists BIM never files to. */
  skip?: Set<string>
  /** Every field the home list's items can hold. */
  defs: readonly AttributeDefinition[]
  /** Make a list by this name (when the button is saved) and return its id. */
  mint: (name: string) => string
}

export type Inferred = { ok: true; effects: SelectionEffect[]; label: string; notes: string[] } | { ok: false; why: string }

/** A list of things wanted, not had: what a state word moves an item off of. */
export const WISH = /\b(?:want|wants|wanted|wish|wishlist|wishing|to (?:read|buy|watch|own|try|get|cook|see|visit|play|do|listen)|reading|watching|queue|ideas?|need|needs|iso|someday|maybe|todo|to do)\b/i

/** Irregular state words and the words a list or option for them uses. */
const STATES: Record<string, string[]> = {
  owned: ["own", "owned"],
  own: ["own", "owned"],
  got: ["own", "owned", "got"],
  have: ["own", "owned", "have"],
  bought: ["bought", "own", "owned", "buy"],
  purchased: ["purchased", "bought", "own", "owned"],
  read: ["read"],
  finished: ["finished", "read", "done"],
  watched: ["watched", "seen", "watch"],
  seen: ["seen", "watched"],
  tried: ["tried"],
  visited: ["visited", "been"],
  played: ["played"],
  cooked: ["cooked", "made"],
  made: ["made", "cooked"],
  listened: ["listened", "heard"],
  gifted: ["gifted", "given"],
  given: ["given", "gifted"],
  worn: ["worn"],
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const sing = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
const norm = (s: string) => words(s).join(" ")
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const LITTLE = new Set("i im my the a an of to and for list lists things stuff that id like want wants wanted wish need am are is be".split(" "))

function stemsOf(state: string): string[] {
  const s = state.toLowerCase()
  if (STATES[s]) return STATES[s]!
  const out = [s]
  if (s.endsWith("ed")) out.push(s.slice(0, -2), s.slice(0, -1))
  return [...new Set(out)]
}

/** A list by the words said ("christmas list", "my books i own"). Never a home list's twin. */
function listBy(said: string, ctx: InferCtx): Pick<List, "id" | "name"> | null {
  const text = said.replace(/^(?:my|the|our)\s+/i, "")
  const hit = findList(`${text} list`, ctx.lists as { id: string; name: string }[], ctx.skip)
  if (!hit) return null
  return ctx.lists.find((l) => l.id === hit.ids[0]) ?? null
}

/** The list that holds this state for the home list's things: "owned" + "books i want to own" → Books I Own. */
function stateList(state: string, ctx: InferCtx): Pick<List, "id" | "name"> | null {
  const stems = stemsOf(state)
  const homeNouns = words(ctx.home.name).map(sing).filter((w) => !LITTLE.has(w) && !stems.includes(w) && !WISH.test(w))
  if (!homeNouns.length) return null
  const fits = ctx.lists
    .filter((l) => l.id !== ctx.home.id && !ctx.skip?.has(l.id) && norm(l.name) !== norm(ctx.home.name))
    .filter((l) => !WISH.test(l.name))
    .map((l) => ({ l, w: words(l.name).map(sing) }))
    .filter(({ w }) => w.some((x) => stems.includes(x)) && homeNouns.some((n) => w.includes(n)))
    .sort((a, b) => a.w.length - b.w.length)
  return fits[0]?.l ?? null
}

/** A field that holds this state: a yes/no field named for it, or a choice with it as an option. */
function stateField(state: string, defs: readonly AttributeDefinition[]): { def: AttributeDefinition; value: AttributeValue } | null {
  const stems = stemsOf(state)
  const flag = defs.find((d) => d.type === "boolean" && stems.includes(norm(d.name ?? "")))
  if (flag) return { def: flag, value: true }
  for (const d of defs) {
    if (d.type !== "selection") continue
    const opt = (d.options ?? []).find((o) => stems.includes(norm(o)) || norm(o) === state)
    if (opt) return { def: d, value: opt }
  }
  return null
}

/** The field named by these words ("status", "where to buy"). */
function fieldBy(name: string, defs: readonly AttributeDefinition[]): AttributeDefinition | null {
  const q = norm(name)
  return defs.find((d) => norm(d.name ?? "") === q || d.id === name) ?? defs.find((d) => norm(d.name ?? "").split(" ").map(sing).join(" ") === q.split(" ").map(sing).join(" ")) ?? null
}

function valueFor(def: AttributeDefinition, raw: string): AttributeValue | null {
  const v = raw.trim()
  if (def.type === "boolean") return /^(?:yes|true|on|checked|y)$/i.test(v) ? true : /^(?:no|false|off|unchecked|n)$/i.test(v) ? false : null
  if (def.type === "number") return Number.isFinite(Number(v)) ? Number(v) : null
  if (def.type === "selection") return (def.options ?? []).find((o) => norm(o) === norm(v)) ?? null
  return v
}

/** One effect phrase ("add to christmas list") to effects. Null when the words are not one. */
function one(phrase: string, ctx: InferCtx): { effects: SelectionEffect[]; label: string; notes: string[] } | null {
  const p = phrase
    .toLowerCase()
    .replace(/\s*[.!?].*$/, "")
    .replace(/\s+(?:this|the|that) button should\b.*$/i, "")
    .replace(/[.!?]+$/, "")
    .replace(/\b(?:it|them|these|those|the items?|that to[\s-]?do item|the to[\s-]?do item|selected(?: items?)?|the selection|the selected(?: ones)?)\b\s*/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!p) return null
  const homeName = ctx.home.name.trim()
  const onTodo = ctx.home.id === NA_SMART_DAILY || ctx.home.id === NA_SMART_WEEKLY || ctx.home.id === NA_SMART_MONTHLY
  const pushed = /^(?:push(?:es|ed|ing)?|defer(?:s|red)?|snooze[sd]?|postpone[sd]?)(?:\s+(?:to|until|till|into))?\s*(tomorrow|the next day|next day|next week|the next week|next month|the next month)?$/.exec(p)
  if (pushed) {
    const where = (pushed[1] ?? "").toLowerCase()
    const period: "day" | "week" | "month" = /\bweek\b/.test(where) ? "week" : /\bmonth\b/.test(where) ? "month" : "day"
    if (!pushed[1] && !onTodo) return null
    return {
      effects: [{ kind: "push-period", period }],
      label: "Push",
      notes: onTodo && period === "day" ? ["It stays on every day's To Do."] : [],
    }
  }

  if (/^(?:mark(?:s|ed)? |set |make |flag |check |tick |cross )?(?:as )?(?:done|complete|completed|finished|checked(?: off)?|off)$|^(?:check|tick|cross) off$|^(?:complete|finish|done)$/.test(p)) {
    return { effects: [{ kind: "complete" }], label: "Done", notes: [] }
  }
  if (/^(?:mark(?:s)? )?(?:as )?(?:not done|undone|incomplete|unfinished|open)$|^(?:reopen|uncheck|untick|undo done)$/.test(p)) {
    return { effects: [{ kind: "reopen" }], label: "Reopen", notes: [] }
  }
  if (/^(?:remove|take|drop|pull|clear|delete)s? (?:from|off(?: of)?) (?:this|the|my) list$|^(?:take off|remove from|off) (?:this )?list$/.test(p)) {
    return { effects: [{ kind: "leave-list" }], label: "Take off list", notes: [] }
  }
  const move = /^(?:move|moves|moving|shift|transfer)s? (?:to|into|onto|over to) (.+)$/.exec(p)
  if (move) {
    const t = target(move[1]!, ctx)
    return t ? { effects: [{ kind: "add-to-list", listId: t.id }, { kind: "leave-list" }], label: `Move to ${t.name}`, notes: t.notes } : null
  }
  const add = /^(?:add|put|send|copy|save|file|throw|stick)s? (?:on|to|onto|in|into)(?: the| my)? (.+)$/.exec(p)
  if (add) {
    const t = target(add[1]!, ctx)
    return t ? { effects: [{ kind: "add-to-list", listId: t.id }], label: `Add to ${t.name}`, notes: t.notes } : null
  }
  const off = /^(?:remove|take|drop|pull)s? (?:from|off(?: of)?) (.+)$/.exec(p)
  if (off) {
    const l = listBy(off[1]!, ctx)
    if (!l) return null
    if (l.id === ctx.home.id) return { effects: [{ kind: "leave-list" }], label: "Take off list", notes: [] }
    return { effects: [{ kind: "remove-from-list", listId: l.id }], label: `Off ${l.name.trim()}`, notes: [] }
  }
  const tag = /^(?:tag|tags|label)s? (?:as |with )?#?([\p{L}\p{N} _-]+)$/u.exec(p)
  if (tag) return { effects: [{ kind: "add-tag", tag: tag[1]!.trim() }], label: `Tag ${tag[1]!.trim()}`, notes: [] }
  const set = /^(?:set|sets|change|changes) (.+ to .+)$/.exec(p)
  if (set) {
    // A field name may hold "to" ("Where to buy"): try each split, shortest field first.
    const parts = set[1]!.split(" to ")
    for (let i = 1; i < parts.length; i++) {
      const def = fieldBy(parts.slice(0, i).join(" to "), ctx.defs)
      const value = def ? valueFor(def, parts.slice(i).join(" to ")) : null
      if (def && value !== null) return { effects: [{ kind: "set-attribute", attributeId: def.id, value, name: def.name }], label: `${cap(def.name ?? def.id)}: ${String(value)}`, notes: [] }
    }
    return null
  }
  // A bare word is a state only when it reads as one ("owned", "read", "seen"); after "mark" or "as" any word is.
  const state = /^((?:mark|marks|marked|make|makes|flag|flags|set|sets|call)\s+)?(as\s+)?([a-z]+)$/.exec(p)
  if (state && (state[1] || state[2] || STATES[state[3]!] || /(?:ed|en|wn)$/.test(state[3]!))) return byState(state[3]!, ctx, homeName)
  return null
}

function target(said: string, ctx: InferCtx): { id: string; name: string; notes: string[] } | null {
  const clean = said.replace(/\s+list$/i, " list").trim()
  if (!clean || /^(?:this|that|the) list$|^this$/.test(clean)) return null
  const hit = listBy(clean, ctx)
  if (hit) return { id: hit.id, name: hit.name.trim(), notes: [] }
  // Never mint a name that is really more than one thing ("christmas list, mark owned").
  if (/[,;+&]|\b(?:and|then|also|mark|move|tag|set|add|remove|button)\b/i.test(clean) || clean.split(/\s+/).length > 5) return null
  const name = cap(clean.replace(/^(?:my|the|our)\s+/i, ""))
  return { id: ctx.mint(name), name, notes: [`There was no list called "${name}", so I made it.`] }
}

function byState(state: string, ctx: InferCtx, homeName: string): { effects: SelectionEffect[]; label: string; notes: string[] } {
  const label = `Mark ${state}`
  const wish = WISH.test(homeName)
  const list = stateList(state, ctx)
  if (list && wish) return { effects: [{ kind: "add-to-list", listId: list.id }, { kind: "leave-list" }], label, notes: [] }
  const field = stateField(state, ctx.defs)
  if (field) {
    const set: SelectionEffect = { kind: "set-attribute", attributeId: field.def.id, value: field.value, name: field.def.name }
    return { effects: wish ? [set, { kind: "complete" }] : [set], label, notes: [] }
  }
  if (list) return { effects: [{ kind: "add-to-list", listId: list.id }], label, notes: [] }
  return { effects: [{ kind: "complete" }], label, notes: [`No list or field holds "${state}" for ${homeName}, so it marks them done.`] }
}

const JOIN = /\s*(?:,\s*(?:and\s+)?(?:then\s+)?|\s+and then\s+|\s+then\s+|\s+and also\s+|\s+and\s+|\s+also\s+|\s*\+\s*|\s+&\s+)\s*/i

/** Every way to cut a phrase at its joins, whole first: "add to grocery and cooking list" stays whole when it is a list. */
export function splitEffects(phrase: string): string[] {
  return phrase.split(JOIN).map((s) => s.trim()).filter(Boolean)
}

/** The words for one button to its effects and a name. A quoted name wins over the one made here. */
export function inferButton(phrase: string, ctx: InferCtx, label?: string): Inferred {
  // Trial runs must not make lists: only the reading that is kept mints.
  const minted: string[] = []
  const dry: InferCtx = { ...ctx, mint: (name) => (minted.push(name), `__mint__${minted.length - 1}`) }
  const whole = one(phrase, dry)
  let picked: { effects: SelectionEffect[]; label: string; notes: string[] } | null = whole
  if (!picked) {
    const parts = splitEffects(phrase).map((p) => one(p, dry))
    if (parts.length > 1 && parts.every(Boolean)) {
      const ok = parts as { effects: SelectionEffect[]; label: string; notes: string[] }[]
      picked = { effects: ok.flatMap((x) => x.effects), label: ok[0]!.label, notes: ok.flatMap((x) => x.notes) }
    }
  }
  if (!picked) return { ok: false, why: `I could not tell what "${phrase}" should do.` }
  const ids = new Map<string, string>()
  const real = (id: string) => {
    const m = /^__mint__(\d+)$/.exec(id)
    if (!m) return id
    if (!ids.has(id)) ids.set(id, ctx.mint(minted[Number(m[1])]!))
    return ids.get(id)!
  }
  const effects = picked.effects.map((e) => (e.kind === "add-to-list" || e.kind === "remove-from-list" ? { ...e, listId: real(e.listId) } : e))
  const name = (label ?? picked.label).trim().slice(0, 40)
  return { ok: true, effects, label: cap(name), notes: picked.notes }
}
