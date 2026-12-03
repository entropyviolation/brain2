/**
 * lib/list-build-bimby/run.ts — The List Build BIMBY: make a list, a type, items, and attributes from one BIM line
 *
 * Lane `list-build`. Code only, so it works with LLM off. One undo step. Saying the same line again adds only
 * what is missing. A list you don't have is made only when the line says to create one.
 */

import * as actionHistory from "@/lib/action-history"
import { attachLatestUndoHooks, peekUndoLabel, runAsAction } from "@/lib/action-history"

const discardUndo: (label: string) => boolean =
  typeof (actionHistory as { discardUndo?: (label: string) => boolean }).discardUndo === "function"
    ? (actionHistory as { discardUndo: (label: string) => boolean }).discardUndo
    : () => false
import { isSystemItemType } from "@/lib/item-types"
import { createListItem, withListMembership } from "@/lib/item-utils"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { AttributeDefinition, ItemTypeDefinition, List, Task } from "@/lib/types"
import { slugId } from "@/components/Lists/attributes/helpers"
import { withItemWriteSource } from "@/lib/item-write-source"
import type { ListShow } from "@/lib/list-show-bimby/run"
import { readBuild, type AttrKind, type BuildAttr, type BuildPlan } from "./parse"

const LIST_COLOR = "#3B82F6"

export interface BuildReply {
  text: string
  route: string
  kind: "lists"
  undoLabel?: string
  show?: ListShow
}

const SPOKEN: Record<AttrKind, string> = {
  string: "text",
  number: "number",
  boolean: "yes/no",
  datetime: "date",
}

function quote(name: string): string {
  return `“${name}”`
}

function plural(name: string): string {
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`
  if (/(?:s|x|z|ch|sh)$/i.test(name)) return `${name}es`
  return `${name}s`
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function titleOf(t: Task): string {
  return (t.title ?? t.description ?? "").trim()
}

function defsFor(attrs: BuildAttr[]): AttributeDefinition[] {
  return attrs.map((a) => ({ id: slugId(a.name), name: a.name, type: a.type }))
}

function mergeDefs(existing: AttributeDefinition[] | undefined, defs: AttributeDefinition[]): AttributeDefinition[] {
  const have = new Set((existing ?? []).map((a) => a.id))
  return [...(existing ?? []), ...defs.filter((d) => !have.has(d.id))]
}

function findType(name: string): ItemTypeDefinition | undefined {
  const id = slugId(name)
  return useItemTypeStore.getState().types.find((t) => t.id === id || sameName(t.name, name))
}

function freshTypeId(name: string): string {
  const base = slugId(name) || "type"
  const taken = new Set(useItemTypeStore.getState().types.map((t) => t.id as string))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}_${n}`)) n++
  return `${base}_${n}`
}

function freshListId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  const base = `list-${slug || "new"}`
  const { lists, removedListIds } = useTaskStore.getState()
  const taken = new Set([...lists.map((l) => l.id), ...removedListIds])
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

function findList(name: string): List | undefined {
  return useTaskStore.getState().lists.find((l) => sameName(l.name, name))
}

function titlesPhrase(titles: string[]): string {
  if (titles.length === 1) return quote(titles[0]!)
  if (titles.length === 2) return `${quote(titles[0]!)} and ${quote(titles[1]!)}`
  const run = titles.every((t, i) => {
    const m = /^(.*)\s+(\d+)$/.exec(t)
    if (!m) return false
    if (i === 0) return true
    const prev = /^(.*)\s+(\d+)$/.exec(titles[i - 1]!)
    return !!prev && prev[1] === m[1] && Number(m[2]) === Number(prev[2]) + 1
  })
  if (run) return `${titles[0]} through ${titles[titles.length - 1]}`
  const shown = titles.slice(0, 4).map(quote)
  const tail = titles.length > 4 ? `, and ${titles.length - 4} more` : ""
  return `${shown.join(", ").replace(/, ([^,]+)$/, " and $1")}${tail}`
}

function attrPhrase(attrs: BuildAttr[], which: "added" | "had"): string {
  if (!attrs.length) return ""
  const bits = attrs.map((a) => `${SPOKEN[a.type]} attribute ${quote(a.name)}`)
  const joined = bits.length === 1 ? bits[0]! : `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}`
  return which === "added" ? joined : `already had ${joined}`
}

interface Done {
  list: List | null
  madeList: boolean
  missingList: boolean
  typeName: string | null
  madeType: boolean
  usedBuiltin: boolean
  addedAttrs: BuildAttr[]
  hadAttrs: BuildAttr[]
  addedTitles: string[]
  hadTitles: string[]
}

function report(d: Done): string {
  if (d.missingList) return `No list is named ${quote(d.list?.name ?? "")}.`
  const lines: string[] = []
  if (d.madeList && d.list) lines.push(`Made the list ${quote(d.list.name)}.`)
  else if (d.list && !d.addedTitles.length && (d.addedAttrs.length || d.madeType)) lines.push(`${quote(d.list.name)}.`)
  if (d.madeType && d.typeName) lines.push(`Item type ${d.typeName}.`)
  else if (d.usedBuiltin && d.typeName) lines.push(`${d.typeName} is a built-in type, so the attribute is on the list.`)
  if (d.addedAttrs.length) lines.push(`Added ${attrPhrase(d.addedAttrs, "added")}.`)
  if (d.hadAttrs.length && !d.addedAttrs.length) lines.push(`${attrPhrase(d.hadAttrs, "had")}.`.replace(/^./, (c) => c.toUpperCase()))
  if (d.addedTitles.length) {
    const where = d.list && !d.madeList ? ` to ${quote(d.list.name)}` : ""
    lines.push(`Added ${titlesPhrase(d.addedTitles)}${where}.`)
  }
  if (d.hadTitles.length && !d.addedTitles.length) lines.push(`Already had ${titlesPhrase(d.hadTitles)}.`)
  const changed = d.madeList || d.madeType || d.addedAttrs.length > 0 || d.addedTitles.length > 0
  if (!changed) {
    if (d.list) return `${quote(d.list.name)} already has all of that.`
    if (d.typeName) return `Item type ${d.typeName} already has all of that.`
    return "That already has all of that."
  }
  lines.push("Send undo to reverse it.")
  return lines.join(" ")
}

function apply(plan: BuildPlan): Done {
  const done: Done = {
    list: null,
    madeList: false,
    missingList: false,
    typeName: plan.typeName,
    madeType: false,
    usedBuiltin: false,
    addedAttrs: [],
    hadAttrs: [],
    addedTitles: [],
    hadTitles: [],
  }

  if (plan.listName && plan.listMode === "use" && !findList(plan.listName)) {
    done.missingList = true
    done.list = { id: "", name: plan.listName, color: LIST_COLOR, createdAt: new Date() }
    return done
  }

  const defs = defsFor(plan.attributes)
  let type = plan.typeName ? findType(plan.typeName) : undefined
  const builtin = !!type && isSystemItemType(type)
  if (plan.typeName && !type) {
    const id = freshTypeId(plan.typeName)
    type = {
      id,
      name: plan.typeName,
      pluralName: plural(plan.typeName),
      itemLabel: plan.typeName.toLowerCase(),
      color: LIST_COLOR,
      attributes: defs,
      ...(defs.length ? { displayedAttributes: defs.map((d) => d.id) } : {}),
      detailPanels: ["details"],
    }
    useItemTypeStore.getState().addType(type)
    done.madeType = true
    done.addedAttrs = [...plan.attributes]
  } else if (type && plan.attributes.length) {
    if (builtin) {
      done.usedBuiltin = true
    } else {
      const have = new Set((type.attributes ?? []).map((a) => a.id))
      const fresh = defs.filter((d) => !have.has(d.id))
      done.addedAttrs = plan.attributes.filter((a) => fresh.some((d) => d.id === slugId(a.name)))
      done.hadAttrs = plan.attributes.filter((a) => !fresh.some((d) => d.id === slugId(a.name)))
      if (fresh.length) {
        useItemTypeStore.getState().updateType({
          ...type,
          attributes: mergeDefs(type.attributes, fresh),
          ...(type.displayedAttributes?.length
            ? { displayedAttributes: [...new Set([...type.displayedAttributes, ...fresh.map((d) => d.id)])] }
            : {}),
        })
        type = findType(type.name) ?? type
      }
    }
  }

  const typeId = type?.id
  let list = plan.listName ? findList(plan.listName) : undefined
  // On the list as well as the type, so the column stays if the type registry is re-seeded.
  const listAttrs = defs
  if (plan.listName && !list) {
    list = {
      id: freshListId(plan.listName),
      name: plan.listName,
      color: LIST_COLOR,
      description: "",
      createdAt: new Date(),
      order: useTaskStore.getState().lists.length,
      scheduleable: false,
      ...(typeId ? { itemTypeId: typeId, itemTypeIds: [typeId] } : {}),
      ...(listAttrs.length ? { itemAttributes: listAttrs } : {}),
    }
    useTaskStore.getState().addList(list)
    done.madeList = true
    if (plan.attributes.length && !done.addedAttrs.length) done.addedAttrs = [...plan.attributes]
  } else if (list) {
    const next: List = { ...list }
    let touch = false
    if (typeId && !next.itemTypeId) {
      next.itemTypeId = typeId
      next.itemTypeIds = [...new Set([...(next.itemTypeIds ?? []), typeId])]
      touch = true
    }
    if (listAttrs.length) {
      const merged = mergeDefs(next.itemAttributes, listAttrs)
      const gained = plan.attributes.filter((a) => {
        const id = slugId(a.name)
        return merged.some((d) => d.id === id) && !(list!.itemAttributes ?? []).some((e) => e.id === id)
      })
      if (merged.length !== (next.itemAttributes?.length ?? 0)) {
        next.itemAttributes = merged
        touch = true
        if (!done.addedAttrs.length && gained.length) done.addedAttrs = gained
      } else if (builtin && !done.hadAttrs.length) {
        done.hadAttrs = [...plan.attributes]
      }
    }
    if (touch) useTaskStore.getState().updateList(next)
    list = useTaskStore.getState().lists.find((l) => l.id === next.id) ?? next
  }
  done.list = list ?? null

  if (list && plan.titles.length) {
    const existing = useTaskStore.getState().tasks.filter((t) => (t.lists ?? []).includes(list.id))
    for (const title of plan.titles) {
      const old = existing.find((t) => sameName(titleOf(t), title))
      if (old) {
        done.hadTitles.push(title)
        continue
      }
      const values: Record<string, string> = {}
      for (const a of plan.attributes) if (a.type === "string") values[slugId(a.name)] = ""
      let item = createListItem(title, [list.id])
      item = {
        ...item,
        ...(typeId ? { type: typeId } : {}),
        ...(Object.keys(values).length ? { attributes: values } : {}),
        ...(defs.length ? { itemAttributeDefinitions: defs } : {}),
      }
      item = withListMembership(item, list, useItemTypeStore.getState().types)
      useTaskStore.getState().addTask(item)
      done.addedTitles.push(title)
    }
  }
  if (list && defs.length) stampItems(list.id, null, defs, plan.attributes, done)
  else if (!list && typeId && defs.length && !builtin) stampItems(null, typeId, defs, plan.attributes, done)
  return done
}

/** Attributes on items already on the list (or of the type, when the line named no list). */
function stampItems(listId: string | null, typeId: string | null, defs: AttributeDefinition[], attrs: BuildAttr[], done: Done): void {
  const tasks = useTaskStore.getState().tasks.filter((t) => (listId ? (t.lists ?? []).includes(listId) : t.type === typeId))
  let stamped = 0
  for (const t of tasks) if (stampOne(t, defs)) stamped++
  if (stamped && !done.addedAttrs.length) {
    const fresh = attrs.filter((a) => defs.some((d) => d.id === slugId(a.name)))
    if (fresh.length) done.addedAttrs = fresh
  }
}

function stampOne(t: Task, defs: AttributeDefinition[]): boolean {
  if (!defs.length) return false
  const have = new Set((t.itemAttributeDefinitions ?? []).map((d) => d.id))
  const fresh = defs.filter((d) => !have.has(d.id) && !(t.attributes && d.id in t.attributes))
  if (!fresh.length) return false
  const attributes = { ...(t.attributes ?? {}) }
  for (const d of fresh) if (d.type === "string" && attributes[d.id] == null) attributes[d.id] = ""
  useTaskStore.getState().updateTask({
    ...t,
    attributes,
    itemAttributeDefinitions: mergeDefs(t.itemAttributeDefinitions, fresh),
  })
  return true
}

/** Read the line and do it. Null when it is not a build command. */
export function tryListBuild(text: string): BuildReply | null {
  const read = readBuild(text)
  if (!read) return null
  if (!read.ok) return { text: read.say, route: "BUILD · list · code", kind: "lists" }

  const typesBefore = useItemTypeStore.getState().types
  const listsBefore = useTaskStore.getState().lists
  const tasksBefore = useTaskStore.getState().tasks
  const label = `BIM: build ${read.plan.listName ?? read.plan.typeName ?? "list"}`
  let done!: Done
  runAsAction(label, () => {
    done = withItemWriteSource({ surface: "bim", name: "list build" }, () => apply(read.plan))
  })
  const typesAfter = useItemTypeStore.getState().types
  const listsAfter = useTaskStore.getState().lists
  const wrote = typesBefore !== typesAfter || listsBefore !== listsAfter || tasksBefore !== useTaskStore.getState().tasks
  if (!wrote) discardUndo(label)
  else if (peekUndoLabel() === label) {
    // The task snapshot restores items. Lists and item types sit outside it, so the same step puts them back.
    attachLatestUndoHooks({
      onUndo: () => {
        if (typesBefore !== typesAfter) useItemTypeStore.setState({ types: typesBefore })
        if (listsBefore !== listsAfter) useTaskStore.setState({ lists: listsBefore })
      },
      onRedo: () => {
        if (typesBefore !== typesAfter) useItemTypeStore.setState({ types: typesAfter })
        if (listsBefore !== listsAfter) useTaskStore.setState({ lists: listsAfter })
      },
    })
  }

  const changed = wrote && !done.missingList
  const route = done.list ? "BUILD · list · code" : "BUILD · type · code"
  return {
    text: report(done),
    route,
    kind: "lists",
    ...(changed ? { undoLabel: label } : {}),
    ...(done.list && !done.missingList ? { show: { title: done.list.name, listIds: [done.list.id] } } : {}),
  }
}
