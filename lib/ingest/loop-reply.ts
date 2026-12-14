/**
 * lib/ingest/loop-reply.ts — A reply to an "Open loop:" cue: the loop closes, and the to-dos that were the same errand become one, done
 *
 * Why (2026-12-14, live): BIM said "Open loop: Ada asked you to send the benefits forms asap", and the reply
 * "sent it yesterday" ticked off the loop's own Self-claim item as if it were a to-do, at 11:00 PM today. The
 * real to-dos ("Benefits forms", "Ada forms help") stayed open, and "yesterday" was lost.
 *
 * Now, in code:
 * 1. The loop the cue line names is found among the live loops and your word is kept on it (`decideLoop` → a told
 *    Self-claim, `docs/BRAIN_MODEL_PLAN.md` §10), so it never comes back.
 * 2. The open to-dos that are this errand are gathered: those sharing a strong word of the loop ("benefits",
 *    with "pay check" and "paycheck" read as one word), then those that name the loop's person and share a word
 *    with one already gathered. A Self-claim is never a to-do.
 * 3. More than one: they merge into the one that matched best (`applyItemMerge`, every note and link kept), and
 *    that one is checked off on the day you said ("yesterday"), marked estimated when no clock was said.
 *    One undo step for all of it.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { withCompleted } from "@/lib/completion-status"
import { applyItemMerge, defaultItemMergePlan } from "@/lib/item-merge"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { makeNoteEntry } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { decideLoop } from "@/lib/open-loops/keep"
import { forgetLoopCache, liveLoops } from "@/lib/open-loops/run"
import type { OpenLoop } from "@/lib/open-loops/loops"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { findDay } from "./bim-tell"
import { gatherErrand, loopOfCue, saidDay, type ErrandTask } from "./loop-reply-read"

export { gatherErrand, loopOfCue, saidDay } from "./loop-reply-read"

export interface LoopReplyResult {
  text: string
  route: string
  taskId?: string
}

/** The to-do a loop reply just closed: the work-span lane reads "I was working on that" against it. */
let lastClosed: { taskId: string; title: string; day: string; at: number } | null = null
export function lastLoopClosed(now: Date, withinMs = 60 * 60_000): typeof lastClosed {
  return lastClosed && now.getTime() - lastClosed.at <= withinMs ? lastClosed : null
}
export function resetLoopReplyForTests(): void {
  lastClosed = null
}

const TRACKING_MIRROR = "tracking-entry-"
const isTodo = (t: Task) => !t.completed && !t.hiddenFromTodo && t.type !== CLAIM_TYPE_ID && t.type !== "person" && t.type !== "operation" && !t.id.startsWith(TRACKING_MIRROR) && !!itemTitleOrUntitled(t, "").trim()

const dayLabel = (iso: string, now: Date) => {
  const d = new Date(`${iso}T12:00:00`)
  const nice = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime() - d.getTime()) / 86_400_000)
  return days <= 0 ? `today (${nice})` : days === 1 ? `yesterday (${nice})` : `${nice}`
}

/**
 * A reply to an "Open loop:" line. Null when the quoted line is not a cue, no live loop matches it, or the reply
 * says neither done nor dropped (it then goes on as an ordinary line).
 */
export function replyToLoop(text: string, cue: string, now: Date, how: "done" | "dropped" | null, loops: readonly OpenLoop[] = liveLoops(now)): LoopReplyResult | null {
  if (how !== "done") return null
  const loop = loopOfCue(cue, loops)
  if (!loop) return null
  const day = saidDay(text, now, findDay)
  const all = useTaskStore.getState().tasks
  const errand = gatherErrand(loop, all.filter(isTodo) as ErrandTask[])
  const label = `BIM: done, ${loop.what}`
  let survivor: Task | null = null
  const merged: string[] = []
  runWithoutCompletionPopup(() =>
    withItemWriteSource({ surface: "bim", name: "Loop reply" }, () =>
      runAsAction(label, () => {
        decideLoop(loop, "done", day.at)
        if (!errand.length) return
        const store = useTaskStore.getState()
        const items = errand.map((e) => store.tasks.find((t) => t.id === e.id)).filter((t): t is Task => !!t)
        let keepId = items[0]!.id
        if (items.length > 1) {
          const plan = defaultItemMergePlan(items, store.lists)
          if (plan) {
            store.setTasks(applyItemMerge(store.tasks, plan), { tombstoneIds: plan.discardedIds })
            merged.push(...items.slice(1).map((t) => itemTitleOrUntitled(t)))
          }
        }
        const cur = useTaskStore.getState().tasks.find((t) => t.id === keepId)
        if (!cur) return
        keepId = cur.id
        const note = makeNoteEntry(text.trim(), { now })
        useTaskStore.getState().updateTask({
          ...withCompleted(cur, true),
          completed: true,
          stage: "completed",
          completedDate: day.at,
          completedCertainty: day.clock ? undefined : "estimated",
          noteLog: note ? [...(cur.noteLog ?? []), note] : cur.noteLog,
        } as Task)
        survivor = useTaskStore.getState().tasks.find((t) => t.id === keepId) ?? null
      }),
    ),
  )
  forgetLoopCache()
  const closed = survivor as Task | null
  const lines: string[] = []
  if (closed) {
    const title = itemTitleOrUntitled(closed)
    lastClosed = { taskId: closed.id, title, day: day.iso, at: now.getTime() }
    lines.push(`Done ${dayLabel(day.iso, now)}: ${title}`)
    if (merged.length) lines.push(`Merged into it, the same errand: ${merged.join("; ")}`)
  } else {
    lastClosed = null
    lines.push(`No To Do held it, so nothing was checked off.`)
  }
  lines.push(`Loop closed: ${loop.with ? `${loop.with} ` : ""}${loop.what}`, `Noted on it: ${text.trim()}`, "Undo takes it all back.")
  return { text: lines.join("\n"), route: `REPLY · loop done${merged.length ? ` · merged ${merged.length + 1}` : ""} · code`, ...(closed ? { taskId: closed.id } : {}) }
}
