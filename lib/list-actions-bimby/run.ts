/**
 * lib/list-actions-bimby/run.ts — The List Actions BIMBY: make, rename, time and remove a list's buttons from BIM chat
 *
 * Lane `list-actions`. Code only, works with LLM off. Only a line that says "button" comes here (`read.ts`). The
 * list is the one named, or the one BIM just showed ("this list"). "That to do list" is the standing daily To Do
 * (`na-smart-daily`), so a Push button is there every day. The buttons are kept on `List.selectionActions` and the
 * reply shows that list's card again, so the new button is there to press.
 */

import { findList } from "@/lib/list-show-bimby/find"
import { todoCardShow, visibleTasks, type ListShow } from "@/lib/list-show-bimby/run"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { smartListIdForPeriod } from "@/lib/na-smart-ids"
import { composeListAttributes } from "@/lib/item-types"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { AttributeDefinition, ItemTypeDefinition, List, ListSelectionAction, Task } from "@/lib/types"
import { describeAction, isExpired, shortDay } from "./actions"
import { inferButton, splitEffects } from "./infer"
import { readButtons, readTodoGrain, type UntilAsk } from "./read"
import { HOLIDAY, seasonalDefault } from "./until"

export interface ButtonDeps {
  lists: () => List[]
  tasks: () => readonly Task[]
  types: () => ItemTypeDefinition[]
  addList: (list: List) => void
  updateList: (list: List) => void
  newId: () => string
}

const storeDeps: ButtonDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => visibleTasks(),
  types: () => useItemTypeStore.getState().types,
  addList: (list) => useTaskStore.getState().addList(list),
  updateList: (list) => useTaskStore.getState().updateList(list),
  newId: () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
}

export type ButtonsReply = { text: string; route: string; show?: ListShow; choices?: { label: string; text: string }[] }

const ROUTE = "LIST · buttons · code"
const q = (s: string) => `“${s}”`

/** A list's name as said back. */
const nameOf = (l: Pick<List, "name">) => l.name.trim()

/** The standing To Do a period card or "that to do list" means. */
function todoHome(grain: "day" | "week" | "month", lists: List[]): { home: List; ids: string[]; grain: "day" | "week" | "month" } | null {
  const id = smartListIdForPeriod(grain)
  const home = lists.find((l) => l.id === id)
  return home ? { home, ids: [home.id], grain } : null
}

/** The list (and its same-named twins) words name, or the list BIM just showed. */
function homeFor(words: string | null, recent: ListShow | null, lists: List[]): { home: List; ids: string[]; grain?: "day" | "week" | "month" } | null {
  if (words !== null) {
    const grain = readTodoGrain(words)
    if (grain) return todoHome(grain, lists)
  } else if (recent?.period) {
    return todoHome(recent.period.kind, lists)
  }
  if (words === null) {
    const id = recent?.listIds?.[0]
    const home = id ? lists.find((l) => l.id === id) : undefined
    return home ? { home, ids: recent!.listIds!.filter((x) => lists.some((l) => l.id === x)) } : null
  }
  const hit = findList(`${words.replace(/\s+list$/i, "")} list`, lists, skipListIdsFor(lists))
  const home = hit ? lists.find((l) => l.id === hit.ids[0]) : undefined
  return home ? { home, ids: hit!.ids } : null
}

function cardOf(at: { home: List; ids: string[]; grain?: "day" | "week" | "month" }, recent: ListShow | null, now: Date): ListShow {
  const grain = at.grain ?? (recent?.period && at.ids[0] === smartListIdForPeriod(recent.period.kind) ? recent.period.kind : undefined)
  if (!grain) return { title: nameOf(at.home), listIds: at.ids }
  if (recent?.period?.kind === grain) return { title: recent.title, period: recent.period }
  return todoCardShow(grain, now, recent?.period?.kind === grain ? recent.period.label : undefined)
}

/** Every field the list's items can hold: the list and its types, each item's type, and fields kept on items. */
function fieldsOf(home: List, ids: string[], tasks: readonly Task[], types: ItemTypeDefinition[]): AttributeDefinition[] {
  const byId = new Map<string, AttributeDefinition>()
  for (const d of composeListAttributes(home, types)) byId.set(d.id, d)
  const on = tasks.filter((t) => (t.lists ?? []).some((l) => ids.includes(l)))
  const typeIds = new Set(on.map((t) => t.type).filter(Boolean))
  for (const ty of types) if (typeIds.has(ty.id)) for (const d of ty.attributes ?? []) if (!byId.has(d.id)) byId.set(d.id, d)
  for (const t of on) for (const d of t.itemAttributeDefinitions ?? []) if (d?.id && !byId.has(d.id)) byId.set(d.id, d)
  return [...byId.values()]
}

const saidName = (at: { home: List; grain?: "day" | "week" | "month" }) =>
  at.grain === "day" ? "every day's To Do" : at.grain === "week" ? "this week's To Do" : at.grain === "month" ? "this month's To Do" : nameOf(at.home)

function untilFor(ask: UntilAsk | undefined, about: string, now: Date): { until?: string; auto?: boolean } {
  if (ask && "day" in ask) return { until: ask.day }
  if (ask && "seasonal" in ask) return { until: seasonalDefault(about, now) }
  if (ask && "permanent" in ask) return {}
  // A Christmas button made in the fall goes away after Christmas on its own.
  if (HOLIDAY.test(about) && now.getMonth() >= 9) return { until: seasonalDefault(about, now), auto: true }
  return {}
}

const sayUntil = (a: Pick<ListSelectionAction, "until">) => (a.until ? ` through ${shortDay(a.until)}` : "")

/** Buttons whose label or deed holds every word said ("christmas" finds "Add to Christmas list"). */
function matchButtons(which: string, rows: { list: List; a: ListSelectionAction }[], lists: List[]): { list: List; a: ListSelectionAction }[] {
  const said = which
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !["the", "a", "an", "button", "buttons", "one", "list", "to", "as", "mark"].includes(w))
  if (!said.length) return []
  const exact = rows.filter(({ a }) => a.label.toLowerCase() === which.toLowerCase())
  if (exact.length) return exact
  return rows.filter(({ list, a }) => {
    const hay = `${a.label} ${describeAction(a, lists, nameOf(list))}`.toLowerCase().replace(/['’]/g, "")
    return said.every((w) => hay.includes(w))
  })
}

/** The lane body. Null leaves the line for the next lane. */
export function tryListButtons(text: string, now: Date, recent: ListShow | null, deps: ButtonDeps = storeDeps): ButtonsReply | null {
  const ask = readButtons(text, now)
  if (!ask) return null
  const lists = deps.lists()
  const where = (words: string | null) => homeFor(words, recent, lists)
  // "Button" alone is not about a list ("need a new button for my coat"). A line that names no list, says no "list",
  // and resolves nothing goes on to the next lane.
  const saysList = /\blists?\b/i.test(text)
  const notFound = (words: string | null): ButtonsReply => ({
    text:
      words === null
        ? recent?.period
          ? `I could not find the ${recent.period.kind === "week" ? "weekly" : recent.period.kind === "month" ? "monthly" : "daily"} To Do.`
          : recent && !recent.listIds?.length
            ? `Buttons live on one list, and ${recent.title} is not one. Say which list: “add a done button to books i own”.`
            : "Which list? Say it with the list: “add a mark owned button to books i want to own”, or show a list first and say “this list”."
        : readTodoGrain(words)
          ? `I could not find the ${readTodoGrain(words) === "week" ? "weekly" : readTodoGrain(words) === "month" ? "monthly" : "daily"} To Do.`
          : `I could not find a list called ${q(words)}.`,
    route: ROUTE,
  })

  if (ask.op === "show") {
    const at = where(ask.list)
    if (!at) return saysList || (ask.list === null && recent) ? notFound(ask.list) : null
    const all = at.home.selectionActions ?? []
    if (!all.length) {
      return {
        text: `${saidName(at)} has no buttons of its own yet; Done is always there. Say “add a mark owned button to this list” or “add an add to Christmas list button until Christmas”.`,
        route: ROUTE,
        show: cardOf(at, recent, now),
      }
    }
    const rows = all.map((a) => `· ${a.label}: ${describeAction(a, lists, nameOf(at.home))}${isExpired(a, now) ? ` (ended ${shortDay(a.until!)}, hidden)` : sayUntil(a)}`)
    return { text: `${saidName(at)} has ${all.length} button${all.length === 1 ? "" : "s"}, besides Done:\n${rows.join("\n")}`, route: ROUTE, show: cardOf(at, recent, now) }
  }

  if (ask.op === "remove" || ask.op === "rename" || ask.op === "until") {
    const at = ask.list !== null || recent?.listIds?.length || recent?.period ? where(ask.list) : null
    if (ask.list !== null && !at) return saysList ? notFound(ask.list) : null
    const scope = at ? [at.home] : lists.filter((l) => l.selectionActions?.length)
    const rows = scope.flatMap((list) => (list.selectionActions ?? []).map((a) => ({ list, a })))
    if (!rows.length && !at && !saysList) return null
    if (!rows.length) return { text: `${at ? saidName(at) : "No list"} has no buttons to change.`, route: ROUTE, ...(at ? { show: cardOf(at, recent, now) } : {}) }

    let hits: { list: List; a: ListSelectionAction }[]
    if (ask.op === "remove" && ask.all) hits = rows
    else if (ask.op === "remove" && ask.expired) hits = rows.filter(({ a }) => isExpired(a, now))
    else if (!ask.which) hits = at ? rows.filter(({ a }) => a.createdAt === [...rows].sort((x, y) => y.a.createdAt.localeCompare(x.a.createdAt))[0]!.a.createdAt) : []
    else hits = matchButtons(ask.which, rows, lists)

    if (!hits.length && !at && !saysList) return null
    if (!hits.length) {
      const had = rows.map(({ list, a }) => `${a.label}${at ? "" : ` (${nameOf(list)})`}`).join(", ")
      const none = ask.op === "remove" && ask.expired ? "No button has ended yet." : `No button matches ${q(ask.which || "that")}.`
      return { text: `${none} ${at ? nameOf(at.home) : "Your lists"} ha${at ? "s" : "ve"}: ${had}.`, route: ROUTE, ...(at ? { show: cardOf(at, recent, now) } : {}) }
    }
    const lists2 = new Set(hits.map((h) => h.list.id))
    if (hits.length > 1 && !(ask.op === "remove" && (ask.all || ask.expired))) {
      return {
        text: `More than one button fits ${q(ask.which)}. Which one?`,
        route: ROUTE,
        choices: hits.slice(0, 6).map(({ list, a }) => ({
          label: lists2.size > 1 ? `${a.label} · ${nameOf(list)}` : a.label,
          text:
            ask.op === "remove"
              ? `remove the "${a.label}" button from ${nameOf(list)}`
              : ask.op === "rename"
                ? `rename the "${a.label}" button on ${nameOf(list)} to "${ask.to}"`
                : `keep the "${a.label}" button on ${nameOf(list)} ${"permanent" in ask.until ? "permanent" : `until ${shortDay("day" in ask.until ? ask.until.day : seasonalDefault(a.label, now))}`}`,
        })),
      }
    }

    const touched = new Map<string, List>()
    for (const { list, a } of hits) {
      const cur = touched.get(list.id) ?? list
      let next: ListSelectionAction[]
      if (ask.op === "remove") next = (cur.selectionActions ?? []).filter((x) => x.id !== a.id)
      else if (ask.op === "rename") next = (cur.selectionActions ?? []).map((x) => (x.id === a.id ? { ...x, label: ask.to.slice(0, 40) } : x))
      else {
        const u = untilFor(ask.until, `${a.label} ${describeAction(a, lists)}`, now)
        next = (cur.selectionActions ?? []).map((x) => {
          if (x.id !== a.id) return x
          const { until: _old, ...rest } = x
          return u.until ? { ...rest, until: u.until } : rest
        })
      }
      touched.set(list.id, { ...cur, selectionActions: next })
    }
    for (const l of touched.values()) deps.updateList(l)
    const home = touched.values().next().value as List
    const ids = at && at.home.id === home.id ? at.ids : [home.id]
    const names = hits.map(({ a }) => q(a.label)).join(", ")
    const said =
      ask.op === "remove"
        ? `Removed ${names} from ${[...touched.values()].map(nameOf).join(", ")}.`
        : ask.op === "rename"
          ? `Renamed ${names} to ${q(ask.to)}.`
          : "permanent" in ask.until
            ? `${names} stays for good now.`
            : `${names} now shows${sayUntil(home.selectionActions!.find((x) => x.id === hits[0]!.a.id)!)}.`
    return { text: said, route: ROUTE, show: cardOf(at && at.home.id === home.id ? at : { home, ids }, recent, now) }
  }

  // Add: the first reading whose list and action both resolve.
  const made: List[] = []
  const mint = (name: string) => {
    const had = made.find((l) => l.name.toLowerCase() === name.toLowerCase())
    if (had) return had.id
    const list: List = { id: deps.newId(), name, color: "#3B82F6", createdAt: now, scheduleable: false }
    made.push(list)
    return list.id
  }
  let listMissing: string | null = null
  let actionFailed: { home: List; why: string } | null = null
  for (const r of ask.readings) {
    const at = where(r.list)
    if (!at) {
      if (r.list !== null && listMissing === null) listMissing = r.list
      continue
    }
    const ctx = { home: at.home, lists: [...lists, ...made], skip: skipListIdsFor(lists), defs: fieldsOf(at.home, at.ids, deps.tasks(), deps.types()), mint }
    const phrases = ask.plural && !ask.label ? splitEffects(r.action) : [r.action]
    const got = phrases.map((p) => inferButton(p, ctx, phrases.length === 1 ? ask.label : undefined))
    // A plural line whose parts are not each a button may still be one button doing several things.
    const results = got.every((g) => g.ok) ? got : phrases.length > 1 ? [inferButton(r.action, ctx, ask.label)] : got
    if (!results.every((g) => g.ok)) {
      made.length = 0
      // Only a line that named the list, or says "list", is surely a button ask that went wrong.
      if (r.list !== null || saysList) actionFailed ??= { home: at.home, why: (results.find((g) => !g.ok) as { why: string }).why }
      continue
    }
    const ok = results as Extract<(typeof results)[number], { ok: true }>[]
    const allLists = [...lists, ...made]
    for (const l of made) deps.addList(l)
    let actions = [...(at.home.selectionActions ?? [])]
    const lines: string[] = []
    const notes: string[] = []
    for (const b of ok) {
      const about = `${b.label} ${describeAction(b, allLists)}`
      const u = untilFor(ask.until, about, now)
      const prev = actions.find((x) => x.label.toLowerCase() === b.label.toLowerCase())
      const act: ListSelectionAction = {
        id: prev?.id ?? `act-${deps.newId()}`,
        label: b.label,
        effects: b.effects,
        createdAt: now.toISOString(),
        said: ask.said,
        ...(u.until ? { until: u.until } : {}),
      }
      actions = prev ? actions.map((x) => (x.id === prev.id ? act : x)) : [...actions, act]
      lines.push(`${q(act.label)}: ${describeAction(act, allLists, nameOf(at.home))}${sayUntil(act)}${prev ? " (replaced the one by that name)" : ""}`)
      if (u.auto) notes.push(`${q(act.label)} goes away after ${shortDay(u.until!)}; say “make the ${act.label.toLowerCase()} button permanent” to keep it.`)
      notes.push(...b.notes)
    }
    deps.updateList({ ...at.home, selectionActions: actions })
    const head = ok.length === 1 ? `Added a button to ${saidName(at)}. ${lines[0]}.` : `Added ${ok.length} buttons to ${saidName(at)}:\n${lines.map((l) => `· ${l}`).join("\n")}`
    return { text: [head, ...notes].join("\n"), route: ROUTE, show: cardOf(at, recent, now) }
  }
  if (actionFailed) {
    return {
      text: `${actionFailed.why} A button can mark done, add to a list, move to a list, take off this list, tag, set a field, push to tomorrow, or mark a state like owned or read: “add a mark owned button to ${nameOf(actionFailed.home)}”.`,
      route: ROUTE,
      show: { title: nameOf(actionFailed.home), listIds: [actionFailed.home.id] },
    }
  }
  return saysList || listMissing !== null ? notFound(listMissing) : null
}
