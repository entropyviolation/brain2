/**
 * lib/screentime/work-span-run.ts — Lane `work-span`: app time said to be for a thing becomes Activity blocks on it
 *
 * "The whole time I was on Photoshop and Acrobat yesterday I was working on that (I also said 'finally finished
 * documents')", right after BIM closed a to-do. Code only:
 *
 * 1. "That" is the to-do BIM just closed (`lastLoopClosed`, or the "Done …: <title>" line above); a named thing is
 *    the item whose title holds its words.
 * 2. The apps' Screen Time blocks that day are joined into sittings (`sittingsOn`).
 * 3. Each sitting is painted on the Activity view with the pen the to-do's words name, or a new pen with its name,
 *    linked to the to-do (`taskId`), marked estimated ("pretty much"). A line goes on the to-do's Notes. Quoted words
 *    are found in that day's chat and shown in the fold. One undo step.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { makeNoteEntry } from "@/lib/item-notes"
import { useTaskStore } from "@/lib/task-store"
import { stablePenColor, useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { findDay } from "@/lib/ingest/bim-tell"
import { lastLoopClosed } from "@/lib/ingest/loop-reply"
import { matchActivityPen } from "@/lib/ingest/bim-chat-filing"
import { allBimLines } from "@/lib/ingest/bim-chat-convos"
import { namedApps } from "./app-use"
import { clockOf, lengthOf, quotedLines, readWorkSpan, sittingsOn, type WorkSpanAsk } from "./work-span"

const ACTIVITY = "activity"
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()

export interface WorkSpanReply {
  text: string
  route: string
  evidence?: string[]
  undoLabel?: string
}

/** The day the line names; today when none. */
export function spanDay(text: string, now: Date): string {
  if (/\btoday\b/i.test(text)) return iso(now)
  return findDay(text, now, "past")?.iso ?? iso(now)
}

/** The to-do the time was for: the one just closed, the one the last BIM line closed, or one the words name. */
export function workTarget(ask: WorkSpanAsk, now: Date, lastBim: string | undefined, tasks: readonly Task[] = useTaskStore.getState().tasks): Task | null {
  if (ask.pointsBack) {
    const closed = lastLoopClosed(now)
    if (closed) return tasks.find((t) => t.id === closed.taskId) ?? null
    const done = /^Done(?:\s[^:]*)?:\s*(.+?)(?:\s·\s.*)?$/m.exec(lastBim ?? "")?.[1]
    if (done) return [...tasks].reverse().find((t) => norm(itemTitleOrUntitled(t)) === norm(done)) ?? null
    return null
  }
  const want = norm(ask.forWhat.replace(/^the\s+/i, "")).split(" ").filter((w) => w.length > 2)
  if (!want.length) return null
  return [...tasks].reverse().find((t) => {
    const title = norm(itemTitleOrUntitled(t, ""))
    return title && want.every((w) => title.includes(w))
  }) ?? null
}

/** The lane step. `ready` refreshes Screen Time for the day first. Null leaves the line to the next lane. */
export async function tryWorkSpan(text: string, now: Date, opts: { lastBim?: string; ready?: (date: string) => Promise<unknown> } = {}): Promise<WorkSpanReply | null> {
  const ask = readWorkSpan(text)
  if (!ask) return null
  const apps = namedApps(text, useTimeTrackingStore.getState().scopes)
  if (!apps.length) return null
  const target = workTarget(ask, now, opts.lastBim)
  if (!target) {
    if (!ask.pointsBack) return null
    return { text: `Which to-do was that time on ${apps.map((a) => a.name).join(" and ")} for? Say its name and I'll paint the blocks on it. Nothing filed yet.`, route: "WORK SPAN · which · code" }
  }
  const date = spanDay(text, now)
  if (opts.ready) await Promise.race([opts.ready(date).catch(() => null), new Promise((r) => setTimeout(r, 4000))])
  const sittings = sittingsOn(date, apps, useTimeTrackingStore.getState().entries)
  const title = itemTitleOrUntitled(target)
  const dayName = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  if (!sittings.length) {
    return {
      text: `Screen Time has nothing from ${apps.map((a) => a.name).join(" or ")} on ${dayName}, so I painted nothing for ${title}. ActivityWatch only records while it runs on the Mac.`,
      route: "WORK SPAN · no screen time · code",
    }
  }
  const tt = useTimeTrackingStore.getState()
  const pens = tt.scopes.find((s) => s.id === ACTIVITY)?.pens ?? []
  const named = matchActivityPen(title)
  const label = `BIM: ${title} from Screen Time`
  const total = sittings.reduce((n, s) => n + s.endMin - s.startMin, 0)
  let penName = named ?? title.slice(0, 48)
  let made = false
  runAsAction(label, () => {
    const store = useTimeTrackingStore.getState()
    let penId = pens.find((p) => p.name === penName)?.id
    if (!penId) {
      penId = store.addPen(ACTIVITY, { name: penName, color: stablePenColor(penName) } as never)
      made = true
    }
    for (const s of sittings) {
      store.paintMinutes(date, ACTIVITY, s.startMin, s.endMin, penId, undefined, undefined, "estimated", {
        title,
        notes: `From Screen Time: ${s.apps.join(", ")}. You said: ${text.trim()}`,
        taskId: target.id,
      })
    }
    const cur = useTaskStore.getState().tasks.find((t) => t.id === target.id)
    const note = makeNoteEntry(`Worked ${lengthOf(total)} on ${dayName}, read from Screen Time (${apps.map((a) => a.name).join(", ")}).`, { now })
    if (cur && note) useTaskStore.getState().updateTask({ ...cur, noteLog: [...(cur.noteLog ?? []), note] })
  })
  penName = penName || title
  const said = quotedLines(
    ask.quotes,
    allBimLines().filter((l) => l.who === "you" && l.at.slice(0, 10) <= date && l.text !== text),
  ).slice(-3)
  const lines = [
    `Painted ${sittings.length} block${sittings.length === 1 ? "" : "s"} on Activity → ${penName}${made ? " (a new pen)" : ""}, ${dayName}, for ${title}:`,
    ...sittings.map((s) => `- ${clockOf(s.startMin)}–${clockOf(s.endMin)} (${lengthOf(s.endMin - s.startMin)}, ${s.apps.join(" + ")})`),
    `${lengthOf(total)} in all, marked estimated. Read from Screen Time; each block is linked to the to-do.`,
    ...(said.length ? [`You said it then: “${said.at(-1)!.text.trim().slice(0, 140)}”.`] : ask.quotes.length ? [`I didn't find “${ask.quotes[0]}” in the chat.`] : []),
    "Undo takes it back.",
  ]
  return {
    text: lines.join("\n"),
    route: `WORK SPAN · screen time · ${sittings.length} · code`,
    undoLabel: label,
    evidence: [
      `To do: ${title}`,
      ...sittings.map((s) => `Screen Time ${date} ${clockOf(s.startMin)}–${clockOf(s.endMin)}: ${s.apps.join(", ")}`),
      ...said.map((l) => `Chat ${l.at.slice(0, 16).replace("T", " ")}: ${l.text.trim().slice(0, 160)}`),
    ],
  }
}
