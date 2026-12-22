/**
 * lib/item-expert-bimby/apply.ts — Write the proposals the person ticked onto the item
 *
 * One undo step, one `commitItemEdit` with surface `item-expert`, so the
 * item's history says the Item Expert wrote it. A note is dated now, or the day it is about when the card has one. A
 * sighting is a Last seen row on that day. A standing note is appended to the Notes attribute. A new
 * step goes under its parent, or at the end. A ticked step is finished the
 * way the step list finishes it (`finishStep`: a parent whose steps are all
 * done is done too). An attribute is set as text, or as a number when the
 * attribute is a number. A folder is added to `watchedFolders` from now, or
 * from 30 days back when `backfill` is on. A link uses the other item when
 * one already has that name, and makes one (a person, a place, or the
 * relation's type) when it does not. A link with a holder is written on that
 * person ("Will lives in Greenwich"), in the same undo step. Adding to a list
 * applies that list's defaults, as dropping the item on it does; a list that is
 * gone by the time of Apply is left out.
 */

import { discardUndo, runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { formatLocalDateKey, formatLocalHhmm } from "@/lib/date-utils"
import { createListItem, itemTitle, withListMembership } from "@/lib/item-utils"
import { registerItemWriteSurface } from "@/lib/item-write-source"
import { resolveItemSchema } from "@/lib/item-types"
import { useItemTypeStore } from "@/lib/item-type-store"
import { addLink, hasLink } from "@/lib/links"
import { LOCATION_TYPE_ID } from "@/lib/location-types"
import { finishStep } from "@/lib/next-step"
import { createPerson, ensurePeopleIKnowList } from "@/lib/people-i-know"
import { presentPersonProfile } from "@/lib/person-profile"
import { PERSON_ATTR, PERSON_TYPE_ID } from "@/lib/person-types"
import { getRelationDef } from "@/lib/relation-registry"
import { useTaskStore } from "@/lib/task-store"
import { addNestedStep } from "@/lib/todo-steps"
import type { AttributeValue, Task, WatchedFolder } from "@/lib/types"
import type { ExpertProposal } from "./propose"
import { matchRelateItem, normRelateName, presentRelateName, relateFrom, typeWord } from "./relate"

registerItemWriteSurface({ id: "item-expert", label: "Item Expert BIMBY" })

export interface ApplyOptions {
  now?: Date
  /** Count folder changes from 30 days back instead of from now. */
  backfill?: boolean
  /** Activity pen for a new folder's Tracking blocks. */
  penId?: string
}

/** The item patch for these proposals. Pure, apart from reading the schema for an attribute's kind. */
export function proposalPatch(item: Task, picks: readonly ExpertProposal[], opts: ApplyOptions = {}): Record<string, unknown> {
  const now = opts.now ?? new Date()
  const patch: Record<string, unknown> = {}
  let steps = item.subtasks
  const notes = [...(item.noteLog ?? [])]
  const attrs: Record<string, AttributeValue> = { ...(item.attributes ?? {}) }
  const folders: WatchedFolder[] = [...(item.watchedFolders ?? [])]
  let links = item.links
  let onLists = [...(item.lists ?? [])]
  let tags = [...(item.tags ?? [])]
  let profile = item.personProfile ? { ...item.personProfile } : undefined
  let interactions = [...(profile?.interactions ?? [])]
  let saws = 0
  let n = 0
  const addFact = (line: string) => {
    const raw = attrs[PERSON_ATTR.notes]
    const prev = typeof raw === "string" ? raw.trim() : ""
    if (prev.split("\n").some((row) => row.toLowerCase() === line.toLowerCase())) return
    attrs[PERSON_ATTR.notes] = prev ? `${prev}\n${line}` : line
    patch.attributes = attrs
  }
  for (const p of picks) {
    if (p.kind === "note" && p.text.trim()) {
      // A note about another day takes that day, as the Notes composer's Day does, and no clock (the clock was now, not then).
      const on = p.on && /^\d{4}-\d{2}-\d{2}$/.test(p.on) && p.on !== formatLocalDateKey(now) ? p.on : null
      notes.push({ id: `note-${now.getTime().toString(36)}-${(n++).toString(36)}`, date: on ?? formatLocalDateKey(now), ...(on ? {} : { time: formatLocalHhmm(now) }), text: p.text.trim() })
      patch.noteLog = notes
    } else if (p.kind === "seen" && p.text.trim() && p.on && /^\d{4}-\d{2}-\d{2}$/.test(p.on)) {
      if (interactions.some((r) => r.saw && r.date === p.on && r.text === p.text.trim())) continue
      interactions.push({ id: `pi-${now.getTime().toString(36)}-${(n++).toString(36)}`, date: p.on, text: p.text.trim(), saw: true })
      saws += 1
    } else if (p.kind === "fact" && p.text.trim()) {
      addFact(p.text.trim())
    } else if (p.kind === "add_step" && p.text.trim()) {
      steps = addNestedStep(steps, p.ref ?? null, { description: p.text.trim() })
      patch.subtasks = steps
    } else if (p.kind === "step_done" && p.ref) {
      steps = finishStep(steps, p.ref, undefined, now)
      patch.subtasks = steps
    } else if (p.kind === "attribute" && p.ref) {
      const def = resolveItemSchema(item, useTaskStore.getState().lists, useItemTypeStore.getState().types).find((d) => d.id === p.ref)
      // Files, images, item links, goals and formulas are not set from words.
      if (def && !["string", "text", "number", "selection", "boolean", "datetime"].includes(def.type)) continue
      const asNumber = Number(p.text.replace(/[, ]/g, ""))
      attrs[p.ref] =
        def?.type === "boolean"
          ? /^(yes|true|done|on|1)$/i.test(p.text.trim())
          : (def?.type === "number" || typeof attrs[p.ref] === "number") && Number.isFinite(asNumber)
            ? asNumber
            : p.text.trim()
      patch.attributes = attrs
    } else if (p.kind === "list_add" && p.ref && !onLists.includes(p.ref)) {
      const list = useTaskStore.getState().lists.find((l) => l.id === p.ref)
      if (!list) continue
      onLists = [...onLists, list.id]
      patch.lists = onLists
      const joined = withListMembership({ ...item, attributes: attrs, lists: onLists }, list, useItemTypeStore.getState().types)
      if (joined.type !== item.type) patch.type = joined.type
      const seeded = Object.entries(joined.attributes ?? {}).filter(([k]) => !(k in attrs))
      for (const [k, v] of seeded) attrs[k] = v as AttributeValue
      if (seeded.length) patch.attributes = attrs
    } else if (p.kind === "list_remove" && p.ref && onLists.includes(p.ref)) {
      onLists = onLists.filter((id) => id !== p.ref)
      patch.lists = onLists
    } else if (p.kind === "tag_add" && p.text.trim() && !tags.some((t) => t.toLowerCase() === p.text.trim().toLowerCase())) {
      tags = [...tags, p.text.trim()]
      patch.tags = tags
    } else if (p.kind === "tag_remove" && tags.includes(p.text)) {
      tags = tags.filter((t) => t !== p.text)
      patch.tags = tags
    } else if (p.kind === "watch_folder" && p.text.trim() && !folders.some((f) => f.path === p.text.trim())) {
      const since = opts.backfill ? new Date(now.getTime() - 30 * 86_400_000) : now
      folders.push({ path: p.text.trim(), since: since.toISOString(), ...(opts.penId ? { penId: opts.penId } : {}) })
      patch.watchedFolders = folders
    } else if (p.kind === "link" && p.ref && p.otherId && p.otherId !== item.id && !p.holderId) {
      const next = addLink(links, p.ref, p.otherId, item.id)
      if (next !== links) {
        links = next
        patch.links = links
      }
    }
  }
  if (saws) {
    const next = presentPersonProfile({ ...(profile ?? {}), interactions })
    if (next) patch.personProfile = next
  }
  return patch
}

/** The person link's edited name, so "Will lives in Greenwich" follows a rename on the card. */
function bindHolders(picks: readonly ExpertProposal[]): ExpertProposal[] {
  const byId = new Map(picks.map((p) => [p.id, p]))
  return picks.map((p) => {
    if (p.kind !== "link" || !p.holderKey) return p
    const host = byId.get(p.holderKey)
    const name = host?.text.trim()
    return name ? { ...p, holder: name } : p
  })
}

/** Find the other item, or make it, as seen from `selfId`. A name shared by two items is left alone. */
function realizeOne(selfId: string, p: ExpertProposal, made: string[]): ExpertProposal | null {
  if (p.kind !== "link") return p
  const self = useTaskStore.getState().tasks.find((t) => t.id === selfId)
  if (!self) return null
  const name = p.text.trim()
  const def = p.ref ? getRelationDef(p.ref) : undefined
  if (!name || !p.ref || def?.archived) return null
  if (def?.fromTypes?.length && !def.fromTypes.includes(self.type ?? "")) return null
  const live = useTaskStore.getState()
  const found = matchRelateItem(name, live.tasks.map(relateFrom), selfId, def?.toTypes)
  // An offer that already names its item by id keeps it, even when two items share the title.
  const named = p.otherId ? live.tasks.find((t) => t.id === p.otherId && itemTitle(t) === name) : undefined
  if (found.ambiguous && !named) return null
  const hit = named ? relateFrom(named) : found.item
  if (hit) {
    const inverse = def?.inverse ?? p.ref
    const other = live.tasks.find((t) => t.id === hit.id)
    const back = other?.links?.some((l) => l.relation === inverse && l.targetId === selfId)
    if (hasLink(self.links, p.ref, hit.id) || back) return null
    return { ...p, otherId: hit.id, text: hit.title || name }
  }
  const type = p.makeType || (def?.toTypes?.length === 1 ? def.toTypes[0]! : "item")
  if (def?.toTypes?.length && !def.toTypes.includes(type)) return null
  const title = presentRelateName(name)
  if (!title || normRelateName(title) === normRelateName(itemTitle(self))) return null
  const task =
    type === PERSON_TYPE_ID
      ? createPerson(title, ensurePeopleIKnowList())
      : ({ ...createListItem(title, []), type: type === "location" ? LOCATION_TYPE_ID : type } as Task)
  useTaskStore.getState().addTask(task, { surface: "item-expert", name: "Item Expert BIMBY" })
  made.push(type === PERSON_TYPE_ID || type === "item" ? title : `${title}, a ${typeWord(type)}`)
  return { ...p, otherId: task.id, text: title }
}

/** Find the other item, or make it. A link with a holder is written on that person, not on the open item. */
function realizeLinks(selfId: string, picks: readonly ExpertProposal[], made: string[]): ExpertProposal[] {
  if (!useTaskStore.getState().tasks.some((t) => t.id === selfId)) return picks.filter((p) => p.kind !== "link")
  const own = picks.filter((p) => p.kind !== "link" || !p.holder)
  const held = picks.filter((p) => p.kind === "link" && p.holder)
  const ready = own.flatMap((p) => {
    const one = realizeOne(selfId, p, made)
    return one ? [one] : []
  })
  const more = held.flatMap((p) => {
    const host = p.holderKey ? ready.find((r) => r.id === p.holderKey && r.kind === "link" && r.otherId) : undefined
    const byName = matchRelateItem(p.holder ?? "", useTaskStore.getState().tasks.map(relateFrom), selfId, [PERSON_TYPE_ID]).item
    const holderId = host?.otherId ?? byName?.id
    if (!holderId) return []
    const one = realizeOne(holderId, { ...p, holder: undefined, holderKey: undefined }, made)
    return one ? [{ ...one, holder: p.holder, holderKey: p.holderKey, holderId }] : []
  })
  return [...ready, ...more]
}

/** Apply the ticked proposals. Returns a short line for the chat. */
export function applyProposals(itemId: string, picks: readonly ExpertProposal[], opts: ApplyOptions = {}): { ok: boolean; message: string } {
  if (!useTaskStore.getState().tasks.some((t) => t.id === itemId)) return { ok: false, message: "The item is gone." }
  const made: string[] = []
  let message = ""
  try {
    runAsAction("Item Expert", () => {
      const ready = realizeLinks(itemId, bindHolders(picks), made)
      const current = useTaskStore.getState().tasks.find((t) => t.id === itemId)
      if (!current) throw new Error("The item is gone.")
      const patch = proposalPatch(current, ready, opts)
      for (const p of ready) {
        if (p.kind !== "link" || !p.holderId || !p.otherId || !p.ref) continue
        const holder = useTaskStore.getState().tasks.find((t) => t.id === p.holderId)
        if (!holder) continue
        const next = addLink(holder.links, p.ref, p.otherId, holder.id)
        if (next !== holder.links) commitItemEdit(holder.id, { links: next }, { surface: "item-expert", name: "Item Expert BIMBY" })
      }
      const undated = ready.filter((p) => p.kind === "seen" && !/^\d{4}-\d{2}-\d{2}$/.test(p.on ?? ""))
      if (!Object.keys(patch).length && !made.length) {
        if (undated.length) message = "Set the day on that sighting first. Nothing was written."
        return
      }
      if (Object.keys(patch).length) commitItemEdit(itemId, patch, { surface: "item-expert", name: "Item Expert BIMBY" })
      const count = (k: ExpertProposal["kind"]) => ready.filter((p) => p.kind === k && (k !== "link" || p.otherId) && (k !== "seen" || /^\d{4}-\d{2}-\d{2}$/.test(p.on ?? ""))).length
      const n = count("link")
      const parts = [
        count("note") ? "a note" : "",
        count("seen") ? `${count("seen")} time${count("seen") === 1 ? "" : "s"} you saw them` : "",
        count("fact") ? `${count("fact")} standing note${count("fact") === 1 ? "" : "s"}` : "",
        count("add_step") ? `${count("add_step")} new step${count("add_step") === 1 ? "" : "s"}` : "",
        count("step_done") ? `${count("step_done")} step${count("step_done") === 1 ? "" : "s"} done` : "",
        count("attribute") ? `${count("attribute")} attribute${count("attribute") === 1 ? "" : "s"}` : "",
        count("list_add") ? `it onto ${count("list_add")} list${count("list_add") === 1 ? "" : "s"}` : "",
        count("list_remove") ? `it off ${count("list_remove")} list${count("list_remove") === 1 ? "" : "s"}` : "",
        count("tag_add") + count("tag_remove") ? "a tag change" : "",
        count("watch_folder") ? "a watched folder" : "",
        n ? (n === 1 ? "a link" : `${n} links`) : "",
      ].filter(Boolean)
      const wrote = parts.length ? `Wrote ${parts.join(", ")}.` : ""
      const born = made.length ? `Made ${made.join(", ")}.` : ""
      const left = undated.length ? "One sighting had no day, so it stayed in the note." : ""
      message = [wrote, born, left].filter(Boolean).join(" ")
    })
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
  if (!message) {
    discardUndo("Item Expert")
    return { ok: false, message: "Nothing to write." }
  }
  return { ok: true, message }
}
