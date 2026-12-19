/**
 * lib/operation-bimby/run.ts — One turn with the Operation BIMBY, and its saved threads
 *
 * The BIMBY in an operation's BIMBY tab. It knows the whole operation
 * (`world.ts`) and writes what the person tells it, in one undo step a turn:
 * to-dos marked done (with how sure the time is), part stages moved up, and a
 * work sitting on the operation's log. A long paste is classified first
 * (`paste.ts`): a work log is filed as time blocks, a plan is a card, and
 * notes, a resource, or an update are kept. Code reads what it can be sure of
 * (`read.ts`) and answers phase, what's-left, time and status questions by
 * counting (`answer.ts`). The local model (`chatCrew`, as BIM chat finds it) is
 * asked only for other questions and for "done" words code could not place.
 * What was written is listed by code, never by the model.
 *
 * Threads are kept per operation in localStorage (`brain2-operation-bimby-threads`), 60 lines each,
 * and a copy is posted to `/api/bimby-threads` for the nightly loop.
 */

import { discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCall } from "@/lib/bim-flow/ollama"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { withCompleted } from "@/lib/completion-status"
import { parseLocalDate } from "@/lib/date-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { isSecret } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { pushSideThread } from "@/lib/bimby-side-sync"
import { persistKey } from "@/lib/storage-keys"
import { useTaskStore } from "@/lib/task-store"
import { operationTime } from "@/lib/operation-links"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { FieldEstimate, Task } from "@/lib/types"
import { logTime, renameOperation, setPartCurrentStage } from "@/components/Operations/operation-actions"
import { planSummary, readPastedPlan } from "@/lib/plan-paste-bimby/run"
import { applyKeptPaste, applyWorkLog } from "./file-paste"
import { applyStatusUpdate } from "./status-update-apply"
import { applyBudgetTell, applyTodoTell } from "./tell-apply"
import { readBudgetTell, readTodoTell } from "./tell"
import { readRenameAsk } from "./rename"
import { applyCompound } from "./work-now-apply"
import type { ChatLine } from "./work-now"
import { allBimLines } from "@/lib/ingest/bim-chat-convos"
import { classifyPaste } from "./paste"
import { codeAnswer } from "./answer"
import { checkReply, dropWriteClaims, OP_SCHEMA, opPrompt, type OpLine } from "./ask"
import { askChoices, readQuestion, readTell, type Tell, type When, type WorkSitting } from "./read"
import { applyOptimalPanels } from "./panels-apply"
import { readOptimalPanelsAsk } from "./panels"
import { hours, operationWorld, type OpWorld } from "./world"

export const THREADS_KEY = persistKey("operation-bimby-threads")
export const MAX_THREAD = 60
export const DONE_BASIS = "Told to the Operation BIMBY; time estimated"

let seq = 0
export const lineId = (who: string) => `${who === "you" ? "y" : "b"}-${Date.now().toString(36)}-${(seq++).toString(36)}`

export function liveWorld(operationId: string, now = new Date()): OpWorld | null {
  const { tasks, lists } = useTaskStore.getState()
  const op = tasks.find((t) => t.id === operationId)
  if (!op) return null
  const { scopes, entries } = useTimeTrackingStore.getState()
  const time = operationTime(op, tasks, scopes, entries)
  return operationWorld(op, tasks, lists, now, { total: time.total, days: time.days.length, sources: time.sources })
}

// ---------------------------------------------------------------- writes

function whenWords(when: When): string {
  if (when.certainty === "unknown") return "time unknown"
  if (when.certainty === "exact") return "just now"
  return `${when.phrase || "on"} ${when.date}, time estimated`
}

/** Noon on the day told (never later than now), or now when the day is not known. */
function stampFor(when: When, now: Date): Date {
  if (!when.date || when.certainty === "exact") return now
  const day = parseLocalDate(when.date)
  if (!day) return now
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12)
  return noon.getTime() > now.getTime() ? now : noon
}

function doneTask(task: Task, when: When, now: Date): Task {
  const estimate: FieldEstimate = { field: "completedDate", kind: "anchor", basis: DONE_BASIS, generatedAt: now.toISOString() }
  return {
    ...withCompleted(task, true),
    completed: true,
    stage: "completed",
    completedDate: stampFor(when, now),
    completedCertainty: when.certainty,
    ...(when.certainty === "estimated" ? { estimates: [...(task.estimates ?? []).filter((e) => e.field !== "completedDate"), estimate] } : {}),
  }
}

export interface OpWrites {
  done: { id: string; why: string }[]
  stageUps: { partId: string; stage: string }[]
  when: When
  work: (WorkSitting & { minutes: number; notes: string }) | null
}

/** Write everything in one undo step. Returns what was written, a line each, or [] when nothing changed. */
export function applyWrites(world: OpWorld, w: OpWrites, now = new Date()): { wrote: string[]; undoLabel?: string } {
  const label = `Operation BIMBY: ${world.title}`
  const wrote: string[] = []
  const store = () => useTaskStore.getState()
  const anything = w.done.length || w.stageUps.length || w.work
  if (!anything) return { wrote }
  const undoHold = holdUndo(label)
  // Told after the fact, often many at once: points and archive run as usual, but no review popup per to-do.
  withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, () =>
    runWithoutCompletionPopup(() => runAsAction(label, () => {
      const groups = new Map<string, string[]>()
      for (const d of w.done) {
        const task = store().tasks.find((t) => t.id === d.id)
        if (!task || task.completed) continue
        store().updateTask(doneTask(task, w.when, now))
        const title = world.todos.find((t) => t.id === d.id)?.title ?? task.description
        groups.set(d.why, [...(groups.get(d.why) ?? []), title])
      }
      for (const [why, titles] of groups) wrote.push(`Done (${whenWords(w.when)}), ${why}: ${titles.join("; ")}`)
      for (const up of w.stageUps) {
        const part = world.parts.find((p) => p.id === up.partId)
        if (!part?.storesStage) continue
        setPartCurrentStage(world.id, up.partId, up.stage)
        wrote.push(`${part.title} reached ${up.stage}`)
      }
      if (w.work) {
        logTime(world.id, { durationMinutes: w.work.minutes, date: w.work.date, notes: w.work.notes, activityLabel: "Told to the Operation BIMBY" })
        wrote.push(`Work logged on ${w.work.date}: ${w.work.rough ? "about " : ""}${hours(w.work.minutes)}${w.work.rough && w.work.length ? ` (you said “${w.work.length}”)` : ""}`)
      }
    })),
  )
  if (!wrote.length) discardUndo(label)
  else undoHold.commit()
  return wrote.length ? { wrote, undoLabel: label } : { wrote }
}

// ---------------------------------------------------------------- a turn

/** BIM chat lines on this page, or none where BIM chat is not loaded. */
function chatLines(): ChatLine[] {
  try {
    return allBimLines().map((l) => ({ who: l.who, text: l.text, at: l.at }))
  } catch {
    return []
  }
}

export interface OpModel {
  call: ModelCall | null
  ladder: string[]
}

/**
 * The model for the Plan Paste BIMBY's pass over a pasted plan, or why there is none.
 * A secret operation goes to no model while chat secrets are off.
 */
export async function planPolishModel(operationId: string): Promise<OpModel & { why?: string }> {
  const op = useTaskStore.getState().tasks.find((t) => t.id === operationId)
  if (op && isSecret(op) && !secretsShown("chat")) return { call: null, ladder: [], why: "This operation is secret and chat secrets are off, so no model read the plan." }
  return liveModel()
}

async function liveModel(): Promise<OpModel> {
  const crew = await chatCrew().catch(() => null)
  return crew ? { call: ollamaCall(crew.main, undefined, { fresh: true }), ladder: [crew.main] } : { call: null, ladder: [] }
}

/** What code will write, said before the model is asked, so the model does not repeat it. */
function preview(world: OpWorld, tell: Tell): string[] {
  const out: string[] = []
  if (tell.done.length) out.push(`${tell.done.length} to-dos marked done: ${tell.done.map((d) => world.todos.find((t) => t.id === d.id)?.title).join("; ")}`)
  if (tell.work?.minutes) out.push(`A work sitting logged on ${tell.work.date}, ${hours(tell.work.minutes)}`)
  return out
}

function workNotes(said: string, work: WorkSitting): string {
  return work.rough && work.length ? `${said.trim()} (length is a guess from “${work.length}”)` : said.trim()
}

/** One answer, with its writes done. Never throws: a down model leaves the code reading and answers. */
export async function askOperationBimby(input: {
  operationId: string
  thread: readonly OpLine[]
  said: string
  model?: OpModel
  now?: Date
  /** BIM chat lines, for when work began. Default: the page's BIM chat. */
  chat?: readonly ChatLine[]
}): Promise<OpLine> {
  const now = input.now ?? new Date()
  const started = Date.now()
  const at = now.toISOString()
  const world = liveWorld(input.operationId, now)
  if (!world) return { id: lineId("bimby"), who: "bimby", text: "This operation is gone.", at, by: "code" }
  const said = input.said.trim()
  // "Create and populate the optimal panels" reads what this operation already
  // holds and turns those panels on. A question only answers.
  const panels = readOptimalPanelsAsk(said)
  if (panels) {
    const filed = applyOptimalPanels(world.id, now, panels === "do")
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code from the rows this operation already holds. A panel turns on where those rows live. The brief fills a deadline or a phase only while that instrument is empty.",
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
    }
  }
  // "Rename it to X :) also I'm working on this now (see bim chat)": the rename is a key to tap, and the
  // work clock starts where BIM chat says the work began.
  const compound = applyCompound(world, said, input.chat ?? chatLines(), now)
  if (compound) {
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: compound.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: compound.thought,
      ...(compound.wrote.length ? { wrote: compound.wrote, undoLabel: compound.undoLabel } : {}),
      ...(compound.choices.length ? { choices: compound.choices } : {}),
    }
  }
  // "Change the name of the operation to 'Holiday Reel'": one undo step, the list and Docs folder follow.
  const rename = readRenameAsk(said)
  if (rename) {
    const label = `Operation BIMBY: rename ${world.title}`
    const same = rename.trim() === world.title.trim()
    if (!same) runAsAction(label, () => withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, () => renameOperation(world.id, rename)))
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: same ? `It is already called “${rename}”.` : `Renamed “${world.title}” to “${rename}”. Its to-do list and Docs folder follow the name. Undo takes it back.`,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code as a rename.",
      ...(same ? {} : { wrote: [`Name: ${world.title} → ${rename}`], undoLabel: label }),
    }
  }
  // A status update with headed sections: done lines tick, next and needed lines become to-dos
  // under phases, risks go on their step, costs go on the budget list.
  const kind = classifyPaste(said)
  if (kind === "status") {
    const filed = applyStatusUpdate(world, said, now)
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code as a status update. Each line by its section: done lines tick the to-dos they name, a line that says it did not finish is Blocked, next / still needed / optional lines are to-dos under a phase each (one already there gets the note), a risk is a note on its step, costs are rows on the budget list, and the whole paste is kept.",
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
      ...(filed.choices ? { choices: filed.choices } : {}),
    }
  }
  // A long paste is a log, a plan, an update, a resource, or notes. A log is filed.
  // A plan is a card. The others are kept on the notes. A short line falls through.
  if (kind === "log" || kind === "note" || kind === "resource" || kind === "update") {
    const filed = kind === "log" ? applyWorkLog(world, said, now) : applyKeptPaste(world, kind, said, now)
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: kind === "log"
        ? "Read by code as a work log: clocked lines are sittings. Each range is a time block with its note, and a matching open to-do is marked done at that time."
        : `Read by code as ${kind === "note" ? "notes" : `a ${kind}`}. Kept on the operation. Not broken into to-dos.`,
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
    }
  }
  // A pasted plan document is broken into items on a card. Nothing is written until File.
  // A paste that only looked like a plan, and has nothing to file, is kept as notes.
  const plan = kind === "plan" ? readPastedPlan(said, now) : null
  if (kind === "plan" && !plan) {
    const filed = applyKeptPaste(world, "note", said, now)
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code as notes. It had the shape of a plan and nothing to file as items.",
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
    }
  }
  if (plan) {
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: planSummary(plan),
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code (Plan Paste BIMBY): sections, tables, dated rows, lists and sentences. The local model then reads each section to tidy titles, add missed work and untick non-work; every change is checked against the plan's words.",
      plan,
      planPicked: plan.items.map((i) => i.id),
    }
  }
  // A conversational line that names new to-dos or corrects the budget: read by
  // code, so it works with the model off and never refuses. The line is kept on
  // the Notes, a "by …" deadline is filed, and a cost the line names becomes a
  // Budget row. The model is not asked.
  const budgetTell = readBudgetTell(said, world)
  if (budgetTell) {
    const filed = applyBudgetTell(world, budgetTell, now)
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code as a budget correction: each clause with a dollar amount named a Budget row (or made one) and said it is paid, free, or expected. The money question is still answered by counting the rows.",
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
    }
  }
  const todoTell = readTodoTell(said, world, now)
  if (todoTell) {
    const filed = applyTodoTell(world, todoTell, now)
    return {
      id: lineId("bimby"),
      who: "bimby",
      text: filed.text,
      at,
      by: "code",
      ms: Date.now() - started,
      thought: "Read by code as to-dos: the line split into steps on sentence ends and verb conjunctions, a \"by …\" deadline filed where it named a real day, and the whole line kept on the Notes. Nothing was invented.",
      ...(filed.wrote.length ? { wrote: filed.wrote, undoLabel: filed.undoLabel } : {}),
    }
  }
  const tell = readTell(said, world, now)
  const question = tell.question ?? readQuestion(said)
  const code = question ? codeAnswer(question, world, said) : null
  const nothingRead = !tell.done.length && !tell.work && !tell.asks.length && !code
  const wantModel = tell.loose.length > 0 || question === "other" || nothingRead

  let modelText = ""
  let modelDone: string[] = []
  let cites: string[] = code?.cites ?? []
  let thought = ""
  let by: OpLine["by"] = "code"
  let modelName: string | undefined
  const op = useTaskStore.getState().tasks.find((t) => t.id === world.id)
  if (wantModel) {
    if (op && isSecret(op) && !secretsShown("chat")) thought = "This operation is secret and chat secrets are off, so no model saw it."
    else {
      const model = input.model ?? (await liveModel())
      const skip = new Set([...tell.done.map((d) => d.id), ...tell.asks.map((a) => a.partId)])
      const prompt = opPrompt(world, input.thread, said, preview(world, tell))
      for (const name of model.call ? model.ladder : []) {
        try {
          const raw = await model.call!({ model: name, ...prompt, schema: OP_SCHEMA, maxTokens: 700, temperature: 0.2 })
          const c = checkReply(raw, world, said, skip)
          if (c.ok) {
            const kept = dropWriteClaims(c.value.answer)
            modelText = kept.text
            if (kept.dropped.length) c.value.thought = `${c.value.thought} Dropped a sentence that said something was changed: only code writes.`.trim()
            modelDone = c.value.done
            cites = [...new Set([...cites, ...c.value.cites])]
            thought = c.value.thought
            by = "model"
            modelName = name
            break
          }
          thought = `${name}: ${c.why}.`
        } catch (error) {
          thought = `${name}: ${error instanceof Error ? error.message : String(error)}.`
        }
      }
      if (!model.call) thought = "No local model is on, so code read this alone."
    }
  }

  const work = tell.work?.minutes ? { ...tell.work, minutes: tell.work.minutes, notes: workNotes(said, tell.work) } : null
  const done = [...tell.done, ...modelDone.filter((id) => !tell.done.some((d) => d.id === id)).map((id) => ({ id, why: "from your words" }))]
  const { wrote, undoLabel } = applyWrites(world, { done, stageUps: tell.stageUps, when: tell.when, work }, now)

  const text: string[] = []
  const choices: { label: string; text: string }[] = []
  const doneCount = wrote.filter((l) => l.startsWith("Done")).reduce((n, l) => n + l.split(";").length, 0)
  if (doneCount) text.push(`Marked ${doneCount} to-do${doneCount === 1 ? "" : "s"} done, ${whenWords(tell.when)}.`)
  if (work) text.push(`Logged ${work.rough ? "about " : ""}${hours(work.minutes)} on ${work.date}, with your words as its note.`)
  if (tell.work && !tell.work.minutes) {
    text.push(`About how long did you work on ${tell.work.date}?`)
    const day = tell.work.phrase || tell.work.date
    for (const h of [1, 2, 3, 4]) choices.push({ label: `${h} h`, text: `worked ${h} hour${h === 1 ? "" : "s"} ${day}` })
  }
  for (const ask of tell.asks) {
    const part = world.parts.find((p) => p.id === ask.partId)
    const open = part ? part.stages.filter((s) => world.todos.some((t) => !t.done && t.partId === part.id && t.stage?.toLowerCase() === s.toLowerCase())) : []
    text.push(`How far did you get on ${ask.part}?${open.length ? ` Open: ${open.join(", ")}.` : ""}`)
    if (!choices.length) choices.push(...askChoices(world, ask, tell.when))
  }
  if (code) text.push(code.text)
  if (modelText) text.push(modelText)
  else if (by === "model" && !wrote.length) text.push("I did not change anything from that. I can rename this operation (“change the name of this operation to …”), mark to-dos done, log work, and file a pasted status update.")
  else if (tell.loose.length && !doneCount) text.push(`I could not tell which to-dos “${tell.loose[0]}” finishes. Name the part and stage, like “disc clean done”.`)
  if (!text.length) {
    const fallback = codeAnswer("status", liveWorld(world.id, now) ?? world)!
    text.push("I did not find anything to change in that. I can mark to-dos done (“all mockups done”), log work (“worked 2 hours yesterday”), and answer about phases, what's left and time.", fallback.text)
    cites = fallback.cites
  }

  return {
    id: lineId("bimby"),
    who: "bimby",
    text: text.join("\n"),
    at,
    by,
    ...(modelName ? { model: modelName } : {}),
    ms: Date.now() - started,
    ...(cites.length ? { cites } : {}),
    ...(thought || code ? { thought: [code ? "Counted from the operation by code." : "", thought].filter(Boolean).join(" ") } : {}),
    ...(wrote.length ? { wrote, undoLabel } : {}),
    ...(choices.length ? { choices } : {}),
  }
}

// ---------------------------------------------------------------- threads

function readAll(): Record<string, OpLine[]> {
  try {
    const raw = localStorage.getItem(THREADS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

export function loadThread(operationId: string): OpLine[] {
  const lines = readAll()[operationId]
  const kept = Array.isArray(lines) ? lines.filter((l) => l && typeof l.text === "string") : []
  if (kept.length) pushSideThread("operation", operationId, kept)
  return kept
}

export function saveThread(operationId: string, lines: readonly OpLine[]): void {
  try {
    const all = readAll()
    if (lines.length) all[operationId] = lines.slice(-MAX_THREAD)
    else delete all[operationId]
    localStorage.setItem(THREADS_KEY, JSON.stringify(all))
  } catch {
    // Storage full or off: the thread lives while the tab is open.
  }
  pushSideThread("operation", operationId, lines)
}
