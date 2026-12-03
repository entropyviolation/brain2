/**
 * lib/geniuses/keeper.ts — A friend card as the keeper of an operation or a project (pure)
 *
 * The bridge between the friend gallery and the geniuses. You point at something you run or are building (an Operation,
 * a project item, a list, a goal, an objective, a habit) and pick a friend card to keep it. If the card is already a
 * genius, it takes on one more keep. If not, it becomes one: named after the card, its area named after the thing.
 *
 * Two kinds of keeper, from what they keep first:
 *   project    something with a finish line (a list, a project item, a goal): it argues for the next step and the end
 *   operation  something that runs (an Operation item, a habit, an objective): it argues for rhythm, week after week
 * A keep is only a binding id (`GeniusBindings`), so nothing new is stored and the area read already counts it.
 */

import { isFolderAllItemsCategoryId } from "@/lib/folder-all-items"
import { isOperation } from "@/lib/operations"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { isSecret } from "@/lib/secrets"
import type { AreaVault } from "./read"
import { emptyBindings } from "./sanitize"
import type { Genius, GeniusBindings, GeniusOrigin } from "./types"

export const KEEP_KINDS = ["operation", "item", "list", "goal", "objective", "habit"] as const
export type KeepKind = (typeof KEEP_KINDS)[number]
export type KeepTarget = { kind: KeepKind; id: string }
export type KeepChoice = KeepTarget & { title: string }

export const KEEP_KIND_LABEL: Record<KeepKind, string> = {
  operation: "Operation",
  item: "Project",
  list: "List",
  goal: "Goal",
  objective: "Objective",
  habit: "Habit",
}

export const BINDING_FOR: Record<KeepKind, keyof GeniusBindings> = {
  operation: "rootItemIds",
  item: "rootItemIds",
  list: "listIds",
  goal: "goalIds",
  objective: "objectiveIds",
  habit: "habitIds",
}

/** What kind of keeper a first keep makes. */
export const KEEP_AS: Record<KeepKind, Extract<GeniusOrigin, "project" | "operation">> = {
  operation: "operation",
  habit: "operation",
  objective: "operation",
  item: "project",
  list: "project",
  goal: "project",
}

/** The keeper's job in one line, for its prompts. Starters and goal geniuses read as projects. */
export function keepRole(origin: GeniusOrigin): string {
  return origin === "operation"
    ? "What you keep never finishes: you keep it running, week after week. A steady rhythm matters more than speed, and a quiet week is news to notice, not a failure."
    : "What you keep has a finish line: every done step moves it closer, and the last step is the point."
}

/**
 * True for a list a keeper can watch: one whose items carry its id. The virtual Next Actions lists (`na-smart-*`) and
 * a folder's All Items list gather items on the fly, so a keeper of one would see nothing.
 */
export const keepableList = (id: string): boolean => !id.startsWith("na-smart-") && !isFolderAllItemsCategoryId(id)

/** Everything a friend could keep, newest-first within each kind. Done, secret and cleared things are left out. */
export function keepChoices(v: Pick<AreaVault, "tasks" | "lists" | "goals" | "objectives" | "habits">): KeepChoice[] {
  const open = v.tasks.filter((t) => !t.completed && !isSecret(t))
  const parents = new Set(v.tasks.map((t) => t.parentTaskId).filter((id): id is string => !!id))
  return [
    ...open.filter((t) => isOperation(t)).map((t) => ({ kind: "operation" as const, id: t.id, title: itemTitleOrUntitled(t) })),
    ...open.filter((t) => !isOperation(t) && !t.parentTaskId && parents.has(t.id)).map((t) => ({ kind: "item" as const, id: t.id, title: itemTitleOrUntitled(t) })),
    ...v.lists.filter((l) => keepableList(l.id)).map((l) => ({ kind: "list" as const, id: l.id, title: l.name })),
    ...v.goals.filter((g) => !g.completed).map((g) => ({ kind: "goal" as const, id: g.id, title: g.title })),
    ...v.objectives.map((o) => ({ kind: "objective" as const, id: o.id, title: o.title })),
    ...v.habits.map((h) => ({ kind: "habit" as const, id: h.id, title: h.name })),
  ]
}

/** What a genius keeps, by name. Ids the vault lost are skipped; a root item is an operation or a project. */
export function keepsOf(g: Genius, v: Pick<AreaVault, "tasks" | "lists" | "goals" | "objectives" | "habits">): KeepChoice[] {
  const b = g.bindings
  const out: KeepChoice[] = []
  for (const id of b.rootItemIds) {
    const t = v.tasks.find((x) => x.id === id)
    if (t && !isSecret(t)) out.push({ kind: isOperation(t) ? "operation" : "item", id, title: itemTitleOrUntitled(t) })
  }
  for (const id of b.listIds) {
    const l = v.lists.find((x) => x.id === id)
    if (l) out.push({ kind: "list", id, title: l.name })
  }
  for (const id of b.goalIds) {
    const x = v.goals.find((y) => y.id === id)
    if (x) out.push({ kind: "goal", id, title: x.title })
  }
  for (const id of b.objectiveIds) {
    const o = v.objectives.find((y) => y.id === id)
    if (o) out.push({ kind: "objective", id, title: o.title })
  }
  for (const id of b.habitIds) {
    const h = v.habits.find((y) => y.id === id)
    if (h) out.push({ kind: "habit", id, title: h.name })
  }
  return out
}

/** One line for a prompt: what it keeps, by kind and name. */
export function keepsLine(keeps: KeepChoice[]): string {
  if (!keeps.length) return "You keep nothing yet."
  return `You keep: ${keeps.map((k) => `the ${KEEP_KIND_LABEL[k.kind].toLowerCase()} “${k.title}”`).join(", ")}.`
}

export const keeps = (g: Genius, target: KeepTarget): boolean => g.bindings[BINDING_FOR[target.kind]].includes(target.id)

/** The genius that keeps this thing: an active one first, then resting. Retired keepers no longer keep. */
export function keeperOf(geniuses: Genius[], target: KeepTarget): Genius | null {
  const all = geniuses.filter((g) => g.status !== "retired" && keeps(g, target))
  return all.find((g) => g.status === "active") ?? all[0] ?? null
}

export function withKeep(b: GeniusBindings, target: KeepTarget): GeniusBindings {
  const key = BINDING_FOR[target.kind]
  return b[key].includes(target.id) ? b : { ...b, [key]: [...b[key], target.id] }
}

export function withoutKeep(b: GeniusBindings, target: KeepTarget): GeniusBindings {
  const key = BINDING_FOR[target.kind]
  return { ...b, [key]: b[key].filter((id) => id !== target.id) }
}

/** A new keeper genius for a card that is not one yet. The charter starts empty: it is yours to write. */
export function keeperDraft(input: { target: KeepTarget; title: string; animalId: string; faceName: string }): Pick<Genius, "name" | "animalId" | "area" | "charter" | "origin" | "bindings"> {
  return {
    name: input.faceName.trim().slice(0, 40) || "Keeper",
    animalId: input.animalId,
    area: input.title.trim().slice(0, 80),
    charter: "",
    origin: KEEP_AS[input.target.kind],
    bindings: withKeep(emptyBindings(), input.target),
  }
}
