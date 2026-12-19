/**
 * lib/lists-helper/apply.ts — Write an approved plan, and take it back (through a Port)
 *
 * Before anything is written the call is planned again against the data as it is now. If the effect is not the
 * exact one the person approved (`signature`), nothing is written and the helper says so. Edits go through
 * one bulk write (`Port.commitMany`) and each item still gets its History line, written by the Lists BIMBY. A merge uses the
 * same bulk replace as the Lists merge. One undo restores the old values, the pre-merge rows, and removes what
 * was added. Before and after the write `guard.ts` checks the plan and the result, and a journal survives a crash.
 */

import type { Task } from "@/lib/types"
import { refusal, verification, writeJournal } from "./guard"
import { mergedTasks, runTool } from "./tools"
import type { Plan, Port, ToolCall, Undo } from "./types"

export type ApplyOutcome = { ok: true; done: string; undo: Undo } | { ok: false; reason: string }

export function applyPlan(port: Port, call: ToolCall, approved: Plan): ApplyOutcome {
  const fresh = runTool(port.world(), call, { now: port.now(), isDismissed: port.isDismissed })
  if (fresh.kind !== "plan") return { ok: false, reason: "Things changed since I made that plan, and there is nothing left to do. I wrote nothing." }
  if (fresh.plan.signature !== approved.signature) {
    return { ok: false, reason: `Things changed since I made that plan (${fresh.plan.total} items now, not ${approved.total}). I wrote nothing. Ask again to see the new plan.` }
  }
  const plan = fresh.plan
  const refused = refusal(plan)
  if (refused) return { ok: false, reason: refused }
  const undo: Undo = { label: plan.title, patches: [], rows: [], created: [], tombstoned: [] }
  const countBefore = port.world().tasks.length
  // Journal first: if the window dies mid-write, the old values are still on hand to put back.
  writeJournal({ label: plan.title, at: port.now().toISOString(), patches: plan.changes.map((c) => ({ id: c.id, before: c.before })), created: (plan.creates ?? []).map((c) => c.id) })

  // A new list, folder, or item type goes in first so the changes have somewhere to land.
  if (plan.setup) {
    const { type, list, folder, fileInFolderId, repin } = plan.setup
    undo.made = {}
    if (repin) {
      const was = port.world().lists.find((l) => l.id === repin.id)
      if (was) {
        undo.repinned = was
        port.updateList(repin)
      }
    }
    if (type) {
      port.addType(type)
      undo.made.typeId = String(type.id)
    }
    if (list) {
      port.addList(list)
      undo.made.listId = list.id
      if (plan.tool === "list-setup") undo.made.listFills = true
    }
    if (folder) {
      port.addFolder(folder)
      undo.made.folderId = folder.id
    } else if (list && fileInFolderId) {
      port.fileList(fileInFolderId, list.id)
    }
  }

  // A doc update may add a column to the list (its Status); undo puts the old attributes back.
  if (plan.listAttrs) {
    const was = port.world().lists.find((l) => l.id === plan.listAttrs!.before.id)
    if (was) {
      undo.reattributed = { listId: was.id, itemAttributes: was.itemAttributes }
      port.updateList({ ...was, itemAttributes: plan.listAttrs.after.itemAttributes })
    }
  }

  // A list setup changes only the list fields it names; undo puts each back (null = it was absent).
  if (plan.listEdit) {
    const was = port.world().lists.find((l) => l.id === plan.listEdit!.before.id)
    if (was) {
      const bag = was as unknown as Record<string, unknown>
      const next = { ...bag }
      undo.listEdited = { listId: was.id, before: {} }
      for (const k of plan.listEdit.keys) {
        undo.listEdited.before[k] = bag[k] ?? null
        const v = (plan.listEdit.after as unknown as Record<string, unknown>)[k]
        if (v === undefined) delete next[k]
        else next[k] = v
      }
      port.updateList(next as unknown as typeof was)
    }
  }

  // The other list an auto-list op fills: only its rules and columns change; undo puts each back.
  if (plan.otherListEdit) {
    const was = port.world().lists.find((l) => l.id === plan.otherListEdit!.before.id)
    if (was) {
      const bag = was as unknown as Record<string, unknown>
      const next = { ...bag }
      undo.otherListEdited = { listId: was.id, before: {} }
      for (const k of plan.otherListEdit.keys) {
        undo.otherListEdited.before[k] = bag[k] ?? null
        next[k] = (plan.otherListEdit.after as unknown as Record<string, unknown>)[k]
      }
      port.updateList(next as unknown as typeof was)
    }
  }

  // A view feature only changes the list's Default view; undo puts the old one back.
  if (plan.listView) {
    const was = port.world().lists.find((l) => l.id === plan.listView!.before.id)
    if (was) {
      undo.relisted = was
      port.updateList({ ...was, defaultView: plan.listView.after.defaultView })
    }
  }

  const all = [...(plan.merge ? [plan.merge] : []), ...(plan.merges ?? [])]
  if (all.length) {
    const world = port.world()
    const touched = new Set(all.flatMap((m) => [m.survivorId, ...m.discardedIds]))
    const next = mergedTasks(world.tasks, plan)
    const nextById = new Map(next.map((t) => [t.id, t]))
    // Every row the merge replaced, dropped, or retargeted, as it was.
    undo.rows = world.tasks.filter((t) => touched.has(t.id) || nextById.get(t.id) !== t)
    undo.tombstoned = all.flatMap((m) => m.discardedIds)
    port.replaceTasks(next, undo.tombstoned)
  }
  // A merged survivor comes back whole from `undo.rows`; its patch's "before" is the merged row, so it is not replayed.
  const restoredWhole = new Set(undo.rows.map((r) => r.id))
  for (const change of plan.changes) if (!restoredWhole.has(change.id)) undo.patches.push({ id: change.id, before: change.before })
  // One write for the whole plan. Item by item re-saves the entire store each time and freezes on a thousand.
  port.commitMany(plan.changes.map((c) => ({ id: c.id, patch: c.patch })))
  // Links go in after the item writes, so a "future only" link already sees today's items opted out.
  for (const link of plan.links ?? []) {
    port.addListLink(link.sourceListId, link.targetListId)
    ;(undo.linked ??= []).push(link)
  }
  // Items have moved off the folded lists, so they can go. Undo puts them back where they were filed.
  if (plan.dropLists?.length) {
    undo.removedLists = []
    for (const { list, folderId } of plan.dropLists) {
      port.removeList(list.id)
      undo.removedLists.push({ list, folderId })
    }
  }
  for (const item of plan.creates ?? []) {
    port.addItem(item)
    undo.created.push(item.id)
  }
  const after = port.world()
  const problem =
    verification(plan, after.tasks, countBefore) ??
    (plan.dropLists?.find((d) => after.lists.some((l) => l.id === d.list.id)) ? "a folded list is still there." : null) ??
    (plan.listAttrs && JSON.stringify(after.lists.find((l) => l.id === plan.listAttrs!.after.id)?.itemAttributes ?? null) !== JSON.stringify(plan.listAttrs.after.itemAttributes ?? null) ? "the list's attributes did not take the change." : null) ??
    (plan.listEdit && plan.listEdit.keys.find((k) => JSON.stringify((after.lists.find((l) => l.id === plan.listEdit!.after.id) as unknown as Record<string, unknown> | undefined)?.[k] ?? null) !== JSON.stringify((plan.listEdit!.after as unknown as Record<string, unknown>)[k] ?? null)) ? "the list's settings did not take the change." : null) ??
    (plan.listView && JSON.stringify(after.lists.find((l) => l.id === plan.listView!.after.id)?.defaultView ?? null) !== JSON.stringify(plan.listView.after.defaultView ?? null) ? "the list's Default view did not take the change." : null) ??
    (plan.setup?.list && !after.lists.some((l) => l.id === plan.setup!.list!.id) ? `the new list "${plan.setup.list.name}" is missing.` : null) ??
    (plan.otherListEdit && JSON.stringify(after.lists.find((l) => l.id === plan.otherListEdit!.after.id)?.membershipRules ?? null) !== JSON.stringify(plan.otherListEdit.after.membershipRules ?? null) ? `"${plan.otherListEdit.before.name}" did not take the auto-add rule.` : null) ??
    ((plan.links ?? []).find((k) => !(after.lists.find((l) => l.id === k.sourceListId)?.linkedTargetListIds ?? []).includes(k.targetListId)) ? "the list link did not take." : null)
  if (problem) {
    undoPlan(port, undo)
    writeJournal(null)
    return { ok: false, reason: `The write did not come out right (${problem}) so I put everything back. Nothing was lost.` }
  }
  writeJournal(null)
  return { ok: true, done: doneText(plan), undo }
}

function doneText(plan: Plan): string {
  if (plan.tool === "doc-update") {
    const folded = (plan.merges ?? []).reduce((n, m) => n + m.discardedIds.length, 0)
    return `Updated ${plan.changes.length} ${plan.changes.length === 1 ? "item" : "items"} from the doc${plan.creates?.length ? `, added ${plan.creates.length} new` : ""}${folded ? `, merged ${folded} duplicates` : ""}. Each has a dated note saying what the doc said. Say "undo" to take it all back.`
  }
  if (plan.tool === "paste-items") {
    const made = plan.creates?.length ?? 0
    const merged = plan.changes.length
    return `Added ${made} pasted ${made === 1 ? "item" : "items"} to "${plan.title.split('"')[1] ?? "the list"}"${merged ? `, and merged ${merged} that were already there` : ""}. Say "undo" to take it all back.`
  }
  if (plan.tool === "add-books") {
    const made = plan.creates?.length ?? 0
    const noted = plan.changes.length
    return `Added ${made} ${made === 1 ? "thing" : "things"} to "${plan.title.split('"')[1] ?? "the list"}"${noted ? `, and noted ${noted} already there` : ""}. Say "undo" to take it all back.`
  }
  if (plan.tool === "list-link") return `${plan.title}: done.${plan.changes.length ? ` ${plan.changes.length} ${plan.changes.length === 1 ? "item" : "items"} changed.` : ""} Say "undo" to take it back.`
  if (plan.tool === "log-event") return `${plan.title}: noted. Say "undo" to take it back.`
  if (plan.tool === "list-setup") return `${plan.title}: done. ${plan.changes.length ? `${plan.changes.length} ${plan.changes.length === 1 ? "item" : "items"} got a value. ` : ""}Say "undo" to take it all back.`
  if (plan.tool === "view-feature") return `${plan.title.replace(/^Add /, "Added ").replace(/^Remove /, "Removed ")}. Open the list in Default view to use it. Say "undo" to take it back.`
  if (plan.merge) return `Merged. ${plan.merge.discardedIds.length} folded into "${plan.title.split('"')[1] ?? "the survivor"}". Say "undo" to bring them back.`
  if (plan.tool === "merge-lists") return `Merged ${plan.dropLists?.length ?? 0} ${plan.dropLists?.length === 1 ? "list" : "lists"} into "${plan.title.split('"')[1] ?? "one list"}", ${plan.changes.length} ${plan.changes.length === 1 ? "item" : "items"} edited${plan.setup?.type ? `, item type "${plan.setup.type.name}" made` : ""}. Say "undo" to bring it all back.`
  if (plan.tool === "shopping-list") return `${plan.setup?.list ? `Made the list "${plan.setup.list.name}" with` : "Added"} ${plan.changes.length} ${plan.changes.length === 1 ? "thing" : "things"} from your buy lists${plan.creates?.length ? ` and ${plan.creates.length} new must-have${plan.creates.length === 1 ? "" : "s"}` : ""}. Say "undo" to take it all back.`
  if (plan.setup?.list) return `Made the list "${plan.setup.list.name}" and added ${plan.total} ${plan.total === 1 ? "item" : "items"} to it. Say "undo" to take it all back.`
  if (plan.tool === "collect-items") return `Added ${plan.total} ${plan.total === 1 ? "item" : "items"} to the list. Say "undo" to take them off again.`
  if (plan.tool === "retype-items" && plan.setup?.type) return `Made the item type "${plan.setup.type.name}" and applied it to ${plan.total} ${plan.total === 1 ? "item" : "items"}${plan.setup.repin ? `; "${plan.setup.repin.name}" now pins it` : ""}. Say "undo" to take it all back.`
  if (plan.tool === "retype-items" && plan.setup?.repin) return `Done: ${plan.total} ${plan.total === 1 ? "item" : "items"} changed and "${plan.setup.repin.name}" pins the new type. Say "undo" to put them back.`
  if (plan.creates) return `Added ${plan.creates.length}. Say "undo" to remove them.`
  return `Done: ${plan.total} ${plan.total === 1 ? "item" : "items"} changed. Say "undo" to put them back.`
}

/** Put back what `applyPlan` changed. Items edited since are restored to their old values for the fields it touched only. */
export function undoPlan(port: Port, undo: Undo): string {
  let restored = 0
  // Folded lists come back first, so the old list memberships have somewhere to point.
  for (const { list, folderId } of undo.removedLists ?? []) {
    if (!port.world().lists.some((l) => l.id === list.id)) port.addList(list)
    if (folderId && port.world().folders?.some((f) => f.id === folderId)) port.fileList(folderId, list.id)
  }
  if (undo.rows.length) {
    const byId = new Map(undo.rows.map((r) => [r.id, r]))
    port.untombstone(undo.tombstoned)
    const world = port.world()
    const seen = new Set<string>()
    const next: Task[] = world.tasks.map((t) => {
      seen.add(t.id)
      return byId.get(t.id) ?? t
    })
    for (const row of undo.rows) if (!seen.has(row.id)) next.push(row)
    port.replaceTasks(next, [])
    restored += undo.rows.length
  }
  const present = new Set(port.world().tasks.map((t) => t.id))
  const back = undo.patches.filter((p) => present.has(p.id))
  restored += port.commitMany(back.map((p) => ({ id: p.id, patch: p.before })))
  for (const id of undo.created) {
    if (!port.world().tasks.some((t) => t.id === id)) continue
    port.removeItem(id)
    restored++
  }
  if (undo.listEdited) {
    const now = port.world().lists.find((l) => l.id === undo.listEdited!.listId)
    if (now) {
      const next = { ...(now as unknown as Record<string, unknown>) }
      for (const [k, v] of Object.entries(undo.listEdited.before)) {
        if (v === null) delete next[k]
        else next[k] = v
      }
      port.updateList(next as unknown as typeof now)
      restored++
    }
  }
  for (const link of undo.linked ?? []) port.removeListLink(link.sourceListId, link.targetListId)
  if (undo.otherListEdited) {
    const now = port.world().lists.find((l) => l.id === undo.otherListEdited!.listId)
    if (now) {
      const next = { ...(now as unknown as Record<string, unknown>) }
      for (const [k, v] of Object.entries(undo.otherListEdited.before)) {
        if (v === null) delete next[k]
        else next[k] = v
      }
      port.updateList(next as unknown as typeof now)
    }
  }
  if (undo.relisted) {
    const now = port.world().lists.find((l) => l.id === undo.relisted!.id)
    if (now) {
      port.updateList({ ...now, defaultView: undo.relisted.defaultView })
      restored++
    }
  }
  if (undo.reattributed) {
    const now = port.world().lists.find((l) => l.id === undo.reattributed!.listId)
    if (now) port.updateList({ ...now, itemAttributes: undo.reattributed.itemAttributes })
  }
  if (undo.repinned) {
    const now = port.world().lists.find((l) => l.id === undo.repinned!.id)
    if (now) port.updateList({ ...now, itemTypeId: undo.repinned.itemTypeId, itemTypeIds: undo.repinned.itemTypeIds })
  }
  const kept: string[] = []
  if (undo.made) {
    const { listId, folderId, typeId } = undo.made
    // A list someone has used since keeps its items, so it stays; an empty one made here goes.
    const used = listId && !undo.made.listFills ? port.world().tasks.some((t) => (t.lists ?? []).includes(listId)) : false
    if (listId && !used) port.removeList(listId)
    else if (listId) kept.push("the new list, because items are on it now")
    if (folderId && !used) port.removeFolder(folderId)
    else if (folderId) kept.push("the new folder")
    if (typeId && !used) port.removeType(typeId)
    else if (typeId) kept.push("the new item type")
  }
  const keptText = kept.length ? ` Kept ${kept.join(", ")}.` : ""
  return `Undone: ${restored} ${restored === 1 ? "item" : "items"} put back (${undo.label}).${keptText}`
}
