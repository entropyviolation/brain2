/**
 * lib/ingest/bim-chat-filing.ts — Lines BIM files as its own executor commands
 *
 * Split out of `bim-chat.ts` on 2026-12-03. To-dos said in plain words (`keepTodos`, spelling mended by the main
 * model), and the day-stream grammar's pieces (`grammarLine`), each sent as a typed command so `undo` works.
 */
import { useHabitsStore } from "@/lib/habits-store"
import { habitNamedByStop, sinceDate, type GrammarPiece } from "./bim-grammar"
import { runAsAction } from "@/lib/action-history"
import { calendarDayDiff } from "@/lib/countdown"
import { parseLocalDate, toLocalCalendarDate } from "@/lib/date-utils"
import { useTaskStore } from "@/lib/task-store"
import { applyTell, weekdayLabel } from "./apply-tell"
import { stampMustBeDoneBefore } from "./apply-bulk"
import { applyTodoLater } from "./apply-todos"
import { findDay } from "./bim-tell"
import type { ApplyResult } from "./types"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { takeTidy, TODO_TIDY_SCHEMA, TODO_TIDY_SYSTEM, type KeepTodo } from "./bim-keep"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { ingestIncomingAsync } from "./executor"
import type { IngestIntentKind } from "./types"
import { BIM_CHAT_SOURCE, type BimLine, bimLine, bimReplyText, executorSend } from "./bim-chat-line"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "bim", name: "bim chat filing filing" } as const

/** Your To Do words with the spelling mended by the main model, each fix checked (`takeTidy`). No model: your words. */
export async function tidyTodos(said: string[], llm: boolean): Promise<string[]> {
  const plain = takeTidy(said, null)
  if (!llm) return plain
  try {
    const crew = await chatCrew()
    if (!crew) return plain
    const out = await ollamaCall(crew.main, AbortSignal.timeout(25_000))({
      model: crew.main,
      system: TODO_TIDY_SYSTEM,
      user: said.map((s, i) => `${i + 1}. ${s}`).join("\n"),
      schema: TODO_TIDY_SCHEMA,
      maxTokens: 60 + said.length * 40,
      temperature: 0,
    })
    return takeTidy(said, out)
  } catch {
    return plain
  }
}

/**
 * "to do later X to do later Y" (`parseKeepTodos`): each To Do through the executor's own `todo today`, sent as if on
 * its day, so the To Do pin works as for a typed command. `undo` takes back the last one.
 */
export async function keepTodos(todos: KeepTodo[], now: Date, llm: boolean): Promise<BimLine> {
  const names = await tidyTodos(todos.map((t) => t.what), llm)
  const done: string[] = []
  const failed: string[] = []
  let kind: BimLine["kind"]
  for (const [i, t] of todos.entries()) {
    const day = new Date(now)
    day.setDate(day.getDate() + t.dayOffset)
    const result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `todo today: ${names[i]}`, receivedAt: day.toISOString() }, day)
    kind = result.kind
    ;(result.status === "ok" ? done : failed).push(`${names[i]}${t.dayOffset ? " (tomorrow)" : ""}`)
  }
  const where = todos.every((t) => t.dayOffset) ? "tomorrow's To Do" : "your To Do"
  const lines = [`Added ${done.length} to ${where}:`, ...done.map((d) => `• ${d}`)]
  if (failed.length) lines.push("", `Could not add: ${failed.join("; ")}`)
  const fixed = names.some((n, i) => n.toLowerCase() !== todos[i]!.what.toLowerCase())
  if (fixed) lines.push("", "Spelling fixed from what you typed.")
  return bimLine(lines.join("\n"), { status: failed.length && !done.length ? "error" : "ok", kind, route: `KEEP · to do ×${todos.length} · code${fixed ? " · spelling" : ""}` })
}

/** An Activity pen the words name ("clean house" → the pen "Cleaning"), so a new wording does not make a new pen. */
export function activityPenName(what: string): string {
  return matchActivityPen(what) ?? what
}

/** The Activity pen the words name, only when one already exists. */
export function matchActivityPen(what: string): string | null {
  const pens = useTimeTrackingStore.getState().scopes.find((s) => s.id === "activity")?.pens ?? []
  const said = what.toLowerCase()
  const stem = (w: string) => w.replace(/(?:ing|ed|s)$/, "")
  const saidStems = said.split(/\s+/).map(stem)
  const hit =
    pens.find((p) => p.name.trim().toLowerCase() === said) ??
    pens.find((p) => {
      const name = p.name.trim().toLowerCase()
      return name.length >= 3 && (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(said) || (!name.includes(" ") && saidStems.includes(stem(name))))
    })
  return hit?.name ?? null
}

/** The executor command for one piece of a day-stream line, and the moment it is sent as. */
export function grammarCommand(piece: GrammarPiece, now: Date): { text: string; at: Date } {
  switch (piece.kind) {
    case "todo": {
      // A To Do with no day is filed by `grammarLine` (`applyTodoLater`); as a command it is today's.
      const day = new Date(now)
      day.setDate(day.getDate() + (piece.dayOffset ?? 0))
      return { text: `todo today: ${piece.what}`, at: day }
    }
    case "want":
      return { text: `needed: ${piece.what}`, at: now }
    case "intake":
      return { text: `intake ${piece.cls}: ${piece.what}`, at: now }
    case "start":
      return { text: `currently ${activityPenName(piece.what)}`, at: piece.since ? sinceDate(piece.since, now) : now }
    case "stop":
      return { text: `stopped ${activityPenName(piece.what)}`, at: now }
    case "did": {
      const outfit = /\b(?:outfit|clothes)\b/i.test(piece.what) || /^changed into\b/i.test(piece.what)
      return { text: outfit ? `log: ${piece.what}` : `now: | ${piece.what}`, at: now }
    }
    case "habit":
      return { text: `did: ${piece.what}${piece.note ? ` -- ${piece.note}` : ""}`, at: now }
    case "rest":
      return { text: `log: ${piece.what}`, at: now }
    case "plan":
      // Filed by `grammarLine` as a Plan event when its day reads; a day that does not read keeps the words.
      return { text: `log: ${piece.what}`, at: now }
  }
}

/** The day a "before monday" / "by dec 9" To Do or its event names, as YYYY-MM-DD. Null when it does not read. */
function dueIso(day: string, now: Date): string | null {
  return findDay(day, now, "future", { bareWeekday: true })?.iso ?? null
}

/**
 * "need to go shopping before monday": the To Do, due Sunday (`deadline`) and done before Monday (`mustBeDoneBefore`).
 * "by monday" is due Monday. On today's To Do when the day is three days off or less, else a To Do with no day. Undo takes it.
 */
async function dueTodo(piece: Extract<GrammarPiece, { kind: "todo" }>, iso: string, now: Date): Promise<{ result: ApplyResult; text: string }> {
  const due = parseLocalDate(iso)!
  const near = calendarDayDiff(now, due) <= 3
  const result = near
    ? await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: `todo today: ${piece.what}`, receivedAt: now.toISOString() }, now)
    : runAsAction("BIM: to do", () => applyTodoLater(piece.what, now))
  // `deadline` is the last day to do it (a task shows on its deadline's To Do); `mustBeDoneBefore` is the day after.
  const before = new Date(due)
  if (piece.by) before.setDate(before.getDate() + 1)
  const last = new Date(before)
  last.setDate(last.getDate() - 1)
  for (const id of (result.status === "ok" ? result.itemIds : undefined) ?? []) {
    const task = useTaskStore.getState().tasks.find((t) => t.id === id)
    if (task) withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask({ ...stampMustBeDoneBefore(task, toLocalCalendarDate(before)), deadline: toLocalCalendarDate(last) }))
  }
  const when = `${piece.by ? "by" : "before"} ${weekdayLabel(iso, now)}`
  return { result, text: result.status === "ok" ? `${near ? "To do today" : "To do"}: ${piece.what} (${when})` : bimReplyText(result) }
}

/**
 * The day-stream grammar (`bim-grammar.ts`): each part of the line through the executor as BIM's own command, so
 * `undo` and the pins work as for a typed one. A stop with nothing open to stop is a Tracking event at the send
 * time instead ("done with shower"), and a log line only if that fails too.
 */
export async function grammarLine(pieces: GrammarPiece[], now: Date): Promise<BimLine> {
  const said: string[] = []
  const kinds: string[] = []
  let status: BimLine["status"] = "ok"
  let kind: IngestIntentKind | undefined
  for (const piece of pieces) {
    // "before monday (hanukkah at our house)": a due To Do, and what that day is on the Plan.
    const dueDay = piece.kind === "todo" && piece.before ? dueIso(piece.before, now) : piece.kind === "plan" ? dueIso(piece.day, now) : null
    if (piece.kind === "todo" && dueDay) {
      const filed = await dueTodo(piece, dueDay, now)
      if (filed.result.status !== "ok") status = filed.result.status
      kind ??= filed.result.kind
      kinds.push("todo")
      said.push(filed.text)
      continue
    }
    if (piece.kind === "plan" && dueDay) {
      const planned = runAsAction("BIM: planned", () => applyTell({ kind: "event", title: piece.what[0]!.toUpperCase() + piece.what.slice(1), date: dueDay }, now))
      if (planned) {
        kinds.push("plan")
        said.push(planned.text)
        continue
      }
    }
    // "need to X" with no day said: a To Do with no day, not today's. One undo step, like a typed command.
    if (piece.kind === "todo" && piece.dayOffset === null) {
      const result = runAsAction("BIM: to do", () => applyTodoLater(piece.what, now))
      if (result.status !== "ok") status = result.status
      kind ??= result.kind
      kinds.push("todo")
      said.push(bimReplyText(result))
      continue
    }
    const cmd = grammarCommand(piece, now)
    let result = await ingestIncomingAsync({ source: BIM_CHAT_SOURCE, text: cmd.text, receivedAt: cmd.at.toISOString() }, cmd.at)
    if (piece.kind === "stop" && result.status !== "ok") {
      const said = piece.said ?? `done with ${piece.what}`
      result = await executorSend(`now: | ${said}`, now)
      if (result.status !== "ok") result = await executorSend(`log: ${said}`, now)
    }
    if (result.status !== "ok") status = result.status
    kind ??= result.kind
    kinds.push(piece.kind === "stop" && result.kind !== "stopped-activity" ? (result.kind === "now-capture" ? "did" : "log") : piece.kind === "did" && result.kind === "event-log" ? "log" : piece.kind)
    said.push(bimReplyText(result))
    // "finished unfollow 50 for day": the stop also checks off the daily habit it names.
    if (piece.kind === "stop") {
      const daily = useHabitsStore.getState().tasks.filter((t) => !t.frequency || t.frequency === "daily").map((t) => t.name)
      const habit = habitNamedByStop(piece.what, !!piece.daily, daily)
      if (habit) {
        const done = await executorSend(`did: ${habit}`, now)
        if (done.status === "ok") {
          kinds.push("habit")
          said.push(bimReplyText(done))
        }
      }
    }
  }
  const lanes = [...new Set(kinds)].join(", ")
  return bimLine(said.join("\n"), { status, ...(kind ? { kind } : {}), route: `GRAMMAR · ${lanes} · code` })
}
