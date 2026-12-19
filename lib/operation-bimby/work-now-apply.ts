/**
 * lib/operation-bimby/work-now-apply.ts — A line with "working on this now" and/or a rename among other asks
 *
 * "change name of this operation to 'Holiday Reel' :) also I'm working on this now and have been for a bit
 * (see bim chat)". Code only:
 *
 * 1. A rename said together with other asks is done, in the same undo step as the rest. Why (2026-12-18):
 *    it was only proposed as a key, and the model's reply then said the name had changed when it had not.
 * 2. "Working on this now" starts the live work clock ("Working on this now", `lib/operation-work-session.ts`)
 *    at the start told ("for 2 hours", "since 11:50"), else at the start read from BIM chat
 *    (`startFromChat`), and grows its Activity block up to now. It keeps running until you stop it, and the
 *    stop writes the time log and the Done row as any sitting does. A live clock on another operation stops
 *    where this one starts. With no start found it asks when you began, with keys. One undo step.
 */

import { runAsAction } from "@/lib/action-history"
import { withItemWriteSource } from "@/lib/item-write-source"
import { renameOperation } from "@/components/Operations/operation-actions"
import { startWorkingOnOperation, stopWorkingOnOperation, tickWorkSession } from "@/lib/operation-work-session"
import { useWorkSessionStore } from "@/lib/work-session-store"
import type { OpWorld } from "./world"
import { readRenameAsk } from "./rename"
import { readWorkingNow, splitClauses, startFromChat, type ChatLine } from "./work-now"

export interface CompoundTurn {
  text: string
  thought: string
  wrote: string[]
  undoLabel?: string
  choices: { label: string; text: string }[]
}

const clockOf = (d: Date) => {
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}
const lengthOf = (ms: number) => {
  const min = Math.max(0, Math.round(ms / 60_000))
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`
}
const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/**
 * What this line asks that the compound turn takes: a rename among other asks, and "working on this now".
 * Null when it is neither (or a rename said alone, which `run.ts` does at once).
 */
export function readCompound(said: string, now: Date): { renameTo: string | null; working: ReturnType<typeof readWorkingNow> } | null {
  const line = said.trim()
  if (!line || line.length > 400) return null
  const clauses = splitClauses(line)
  const working = readWorkingNow(line, now)
  const renameTo = clauses.length > 1 ? (clauses.map(readRenameAsk).find(Boolean) ?? null) : null
  if (!working && !renameTo) return null
  return { renameTo, working }
}

export function applyCompound(
  world: OpWorld,
  said: string,
  chat: readonly ChatLine[],
  now = new Date(),
): CompoundTurn | null {
  const ask = readCompound(said, now)
  if (!ask) return null
  const text: string[] = []
  const thought: string[] = []
  const wrote: string[] = []
  const choices: CompoundTurn["choices"] = []
  let undoLabel: string | undefined

  const renameTo = ask.renameTo && ask.renameTo.trim() !== world.title.trim() ? ask.renameTo.trim() : null
  if (ask.renameTo && !renameTo) text.push(`It is already called “${ask.renameTo}”.`)
  let renamed = false
  const doRename = () => {
    if (!renameTo || renamed) return
    renameOperation(world.id, renameTo)
    renamed = true
  }

  const working = ask.working
  if (working) {
    const live = useWorkSessionStore.getState().session
    const open = world.todos.filter((t) => !t.done).map((t) => t.title)
    const fromChat = working.start ? null : startFromChat(chat, { names: [world.title, ...(ask.renameTo ? [ask.renameTo] : [])], todos: open }, now)
    const start = working.start ?? fromChat?.at ?? (working.lookBack ? null : now)
    if (live?.operationId === world.id) {
      const since = new Date(live.startedAt)
      text.push(`The clock has been running on this since ${clockOf(since)} (${lengthOf(now.getTime() - since.getTime())}).`)
      if (start && since.getTime() - start.getTime() > 5 * 60_000) text.push(`${fromChat ? "BIM chat has you on it" : "You said you started"} at ${clockOf(start)}. Stop the clock and log the earlier part, or change the block on Activity.`)
      thought.push("A live clock was already on this operation, so nothing new was started.")
    } else if (!start) {
      text.push("When did you start on this? I found no line in BIM chat today that names it as something you were doing.")
      for (const [label, words] of [["30 min ago", "30 minutes"], ["1 h ago", "1 hour"], ["2 h ago", "2 hours"]] as const) {
        choices.push({ label, text: `I'm working on this now, for ${words}` })
      }
      choices.push({ label: "From now", text: "I'm working on this now" })
      thought.push("No start was said and none was found in BIM chat, so it asks.")
    } else {
      undoLabel = `Operation BIMBY: working on ${world.title}`
      let begin = start
      runAsAction(undoLabel, () =>
        withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, () => {
          doRename()
          // A live clock on another operation stops where this one starts, so the two never overlap.
          if (live) {
            const otherStart = Date.parse(live.startedAt)
            if (otherStart > begin.getTime()) begin = new Date(Math.min(otherStart, now.getTime()))
            stopWorkingOnOperation(begin)
            wrote.push(`Stopped the clock on ${live.title} at ${clockOf(begin)}`)
          }
          startWorkingOnOperation(world.id, begin)
          tickWorkSession(now)
        }),
      )
      const so = lengthOf(now.getTime() - begin.getTime())
      const from = working.start ? `you said “${working.phrase}”` : fromChat ? `your BIM chat line at ${clockOf(fromChat.at)}: “${clip(fromChat.text)}”` : "now"
      wrote.push(`Working on this since ${clockOf(begin)} (${so} so far), from ${working.start ? "your words" : fromChat ? "BIM chat" : "now"}`)
      text.push(
        begin.getTime() === now.getTime()
          ? "Started the clock on this now. It runs until you stop it."
          : `Started the clock on this at ${clockOf(begin)}, from ${from}. That is ${so} so far, painted on Activity, and the block grows until you stop it. Stopping writes the time log.`,
      )
      if (begin.getTime() !== start.getTime()) text.push(`It starts at ${clockOf(begin)}, not ${clockOf(start)}, where the clock on ${live?.title} began.`)
      thought.push(working.start ? `Start read from your words (${working.phrase}).` : fromChat ? "Start read from BIM chat: the earliest of your lines in the latest run that names this operation or an open to-do and says it is being done now." : "Started now.")
    }
  }
  // A rename with no clock started this turn: its own undo step.
  if (renameTo && !renamed) {
    undoLabel ??= `Operation BIMBY: rename ${world.title}`
    runAsAction(undoLabel, () => withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, doRename))
  }
  if (renamed) wrote.push(`Name: ${world.title} → ${renameTo}`)
  if (renameTo) {
    text.unshift(`Renamed “${world.title}” to “${renameTo}”. Its to-do list and Docs folder follow the name.`)
    thought.unshift("A rename said with other asks is done in the same undo step.")
  }
  return { text: text.join("\n"), thought: `Read by code. ${thought.join(" ")}`, wrote, choices, ...(undoLabel ? { undoLabel } : {}) }
}
