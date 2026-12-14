/**
 * lib/selves/act.ts — The Mirror's three keys
 *
 * **Revise the aim** writes a told claim in your words (`placeClaim`). **Back the aim** makes a plan: a To Do for
 * this week that names the aim, written with its reason (`derivedFrom` the Mirror line). **Not now** puts the line
 * off. Each is one undo step. Revising the aim is as good as meeting it (James's ratio), so the keys are equal.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import { dayOf } from "@/lib/modas/claim"
import { placeClaim } from "@/lib/modas/self-image/place"
import type { MirrorLine } from "./mirror"
import { SNOOZE_DAYS, useSelvesStore } from "./store"

export const MIRROR_WRITER: ItemWriteAttribution = { surface: "bim", name: "Mirror" }

/** The told claim a revision writes. Pure, so tests read it. */
export function revisionProposal(line: MirrorLine, said: string, now: Date) {
  const day = dayOf(now)
  return {
    title: said.trim(),
    text: said.trim(),
    me: line.me,
    face: "told" as const,
    kind: line.kind === "lean" ? ("values" as const) : line.claimKind,
    order: "said" as const,
    by: "told" as const,
    supportedBy: [`mirror:${line.id}@${day}`],
    seenFirst: day,
    seenLast: day,
    ...(line.claimId ? { etc: `revised from the Mirror line on ${line.claimId}` } : {}),
  }
}

export function reviseAim(line: MirrorLine, said: string, now = new Date()): { ok: boolean; id?: string; message: string } {
  if (!said.trim()) return { ok: false, message: "Say the aim in your words first." }
  let id: string | undefined
  let message = ""
  runAsAction(`Mirror: revise ${line.aim}`, () => {
    const placed = placeClaim(revisionProposal(line, said, now), now, MIRROR_WRITER)
    id = placed.itemId
    message = placed.kind === "refused" ? `Not written: ${placed.problems.join(", ")}.` : "Told claim written."
  })
  return { ok: !!id, ...(id ? { id } : {}), message }
}

export function backAim(line: MirrorLine, now = new Date()): { ok: boolean; id: string } {
  const task = createScheduledTodoTask({ description: line.aim.slice(0, 140), period: "week", date: now })
  const reasons = [`mirror:${line.id}@${dayOf(now)}`, ...(line.claimId ? [line.claimId] : [])]
  runAsAction(`Mirror: back ${line.aim}`, () => {
    withItemWriteSource(MIRROR_WRITER, () => useTaskStore.getState().addTask(task, MIRROR_WRITER))
    // The reason rides on the ledger line (law 2): which Mirror line, and the claim it read.
    commitItemEdit(task.id, { attributes: { ...(task.attributes ?? {}), mirrorLine: line.id } }, MIRROR_WRITER, "recorded", reasons)
  })
  return { ok: true, id: task.id }
}

export function notNow(line: MirrorLine, now = new Date()): string {
  const until = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + SNOOZE_DAYS))
  useSelvesStore.getState().snooze(line.id, until)
  return until
}
