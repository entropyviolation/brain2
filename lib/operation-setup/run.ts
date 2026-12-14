/**
 * lib/operation-setup/run.ts — Propose a setup card, and apply it as one undo
 *
 * The lane shows the card and writes nothing. Accept (the report card, or
 * "yes set it up") calls `applyOperationSetup`, which creates or fills the
 * operation through `operation-actions` inside one `runAsAction`. Dismiss and
 * correct record an Experience for `operation-bimby` and do not write the vault.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { withItemWriteSource } from "@/lib/item-write-source"
import { itemTitle } from "@/lib/item-utils"
import { isExtraOperationPanel, type ExtraOperationPanelId } from "@/lib/operation-extra-panels"
import { readStatus } from "@/lib/ops-bimby/status"
import { opsNamed } from "@/lib/ops-bimby/run"
import {
  addOperationListTask,
  addPhase,
  applyOperationPreset,
  createOperation,
  setHomeNotes,
  setOperationBrief,
  setStage,
  toggleExtraOperationPanel,
  toggleOperationPanel,
} from "@/components/Operations/operation-actions"
import { useReportStore } from "@/lib/report-bimby/store"
import { fieldValue, type Effect } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import type { OperationPanelId, OperationStage } from "@/lib/operation-types"
import type { OperationPanelSpec } from "@/lib/operation-panel-spec"
import type { SetupCard } from "./card"
import { answerQuestion } from "./clarify"
import { recordSetupCorrection, recordSetupDismiss } from "./lesson"
import { planSetup, type SetupPlan } from "./plan"
import { packIdOf, PACK_PRESET, type PackId, type SetupAnswers } from "./types"

export interface SetupReply {
  text: string
  route: string
  reportId?: string
  choices?: { label: string; text: string }[]
  undoLabel?: string
  evidence?: string[]
}

const HOLD_MS = 30 * 60_000
const ACCEPT = /^(?:yes[, ]+)?(?:set it up|accept)[.!]?\s*$/i
const DISMISS = /^(?:no|nope|dismiss|never mind|nevermind|cancel|don'?t set it up)[.!]?\s*$/i
const CORRECT = /^(?:no,|actually\b|correction:)\s*([\s\S]+)/i

type Hold =
  | { kind: "pack"; at: number; dump: string }
  | { kind: "clarify"; at: number; dump: string; pack: PackId; answers: SetupAnswers; questionId: "files" | "gifts" | "stages" | "vendors" }
  | { kind: "card"; at: number; card: SetupCard; planId: string; effectId: string }

let hold: Hold | null = null
let seq = 0

export function resetOperationSetupForTests(): void {
  hold = null
}

const say = (text: string, route: string, extra: Partial<SetupReply> = {}): SetupReply => ({ text, route: `OPS-SETUP · ${route} · code`, ...extra })

function fresh(now: Date): void {
  if (hold && now.getTime() - hold.at > HOLD_MS) hold = null
}

function propose(plan: SetupPlan, dump: string, now: Date, answers: SetupAnswers): SetupReply {
  if (plan.kind === "ask") {
    const question = plan.questions?.[0]
    if (plan.pack && question) hold = { kind: "clarify", at: now.getTime(), dump, pack: plan.pack, answers, questionId: question.id }
    else hold = { kind: "pack", at: now.getTime(), dump }
    return say(plan.ask, "ask", { choices: plan.choices })
  }
  const ids = putCard(plan.card, plan.text, now)
  hold = { kind: "card", at: now.getTime(), card: plan.card, ...ids }
  return say(plan.text, plan.card.pack, { reportId: ids.planId, evidence: plan.text.split("\n").slice(0, 8) })
}

function putCard(card: SetupCard, text: string, now: Date): { planId: string; effectId: string } {
  const n = `${now.getTime().toString(36)}-${++seq}`
  const effectId = `setup-${n}`
  const planId = `setup-plan-${n}`
  const effect: Effect = {
    id: effectId,
    kind: "operation-setup",
    title: card.edit?.detail ?? `Set up ${card.name}`,
    reasoning: text.split("\n"),
    evidence: [],
    fields: [
      { key: "name", label: "Name", type: "text", value: card.name },
      { key: "status", label: "Status", type: "text", value: card.after.status },
      { key: "said", label: "You said", type: "text", value: card.said.slice(0, 500) },
    ],
    status: "pending",
    ref: JSON.stringify(card),
  }
  useReportStore.getState().put({
    id: planId,
    text: card.said,
    at: now.toISOString(),
    trace: ["Operation setup, in code. Nothing is written until you accept."],
    effects: [effect],
  })
  return { planId, effectId }
}

/** The card on an effect, with the name and status fields as they are now. */
export function cardFromEffect(effect: Effect): SetupCard | null {
  if (!effect.ref) return null
  try {
    const card = JSON.parse(effect.ref) as SetupCard
    const name = fieldValue(effect, "name")
    const status = fieldValue(effect, "status")
    if (name) card.name = name
    if (typeof status === "string") card.after = { ...card.after, status }
    return card
  } catch {
    return null
  }
}

function continueHold(line: string, now: Date): SetupReply | null {
  if (!hold) return null
  if (hold.kind === "pack") {
    const pack = packIdOf(line)
    if (!pack) return null
    const plan = planSetup(hold.dump, { pack })
    return plan ? propose(plan, hold.dump, now, {}) : null
  }
  if (hold.kind === "clarify") {
    const got = answerQuestion(hold.questionId, line)
    if (!got) return null
    const answers = { ...hold.answers, ...got }
    const plan = planSetup(hold.dump, { pack: hold.pack, answers })
    return plan ? propose(plan, hold.dump, now, answers) : null
  }
  return null
}

function acceptHeld(now: Date): SetupReply | null {
  if (hold?.kind !== "card") return null
  const held = hold
  const done = applyOperationSetup(held.card, now)
  useReportStore.getState().setStatus(held.planId, held.effectId, done.ok ? "applied" : "failed", done.message)
  hold = null
  return say(done.message, "accept", { reportId: held.planId, ...(done.undoLabel ? { undoLabel: done.undoLabel } : {}) })
}

function dismissHeld(): SetupReply | null {
  if (hold?.kind !== "card") return null
  const held = hold
  recordSetupDismiss(held.card.said, held.card.name)
  useReportStore.getState().setStatus(held.planId, held.effectId, "rejected", "Set aside.")
  hold = null
  return say("Set aside. Nothing was written.", "dismiss", { reportId: held.planId })
}

function correctHeld(line: string, now: Date): SetupReply | null {
  if (hold?.kind !== "card") return null
  const held = hold
  const should = CORRECT.exec(line)?.[1]?.trim() || line
  recordSetupCorrection(held.card.said, held.card.name, should)
  useReportStore.getState().setStatus(held.planId, held.effectId, "rejected", "Corrected.")
  hold = null
  const plan = planSetup(`${held.card.said}\n${should}`)
  if (!plan) return say(`Noted: ${should}`, "correct")
  return propose(plan, `${held.card.said}\n${should}`, now, {})
}

/**
 * Lane body. A setup dump, a status paragraph, or a retune becomes a card.
 * "yes set it up" applies the card that is waiting. Anything else is left
 * for the lanes after this one.
 */
export function tryOperationSetup(text: string, now: Date): SetupReply | null {
  const line = text.trim()
  if (!line) return null
  fresh(now)
  if (hold?.kind === "card" && ACCEPT.test(line)) return acceptHeld(now)
  if (hold?.kind === "card" && DISMISS.test(line)) return dismissHeld()
  if (hold?.kind === "card" && CORRECT.test(line)) return correctHeld(line, now)
  const continued = continueHold(line, now)
  if (continued) return continued
  const plan = planSetup(line)
  if (!plan) return null
  return propose(plan, line, now, {})
}

function stageOf(status: string): OperationStage | null {
  if (!status.trim()) return null
  if (/\bplanning\b/i.test(status)) return "planning"
  const read = readStatus(status)
  if (read.stage !== "active") return read.stage
  if (read.phases.length) return "active"
  return null
}

function titled(name: string): boolean {
  const key = name.trim().toLowerCase()
  return useTaskStore.getState().tasks.some((task) => !task.completed && itemTitle(task).toLowerCase() === key)
}

const HOUSE_OFF: Record<string, OperationPanelId> = {
  phases: "phases",
  "to do": "tasks",
  tasks: "tasks",
  parts: "parts",
  board: "parts",
  timeline: "timeline",
  days: "timeline",
  locations: "locations",
  places: "locations",
  plan: "plan",
  resources: "resources",
  log: "log",
  queue: "queue",
}

function enableSpec(operationId: string, spec: OperationPanelSpec): void {
  if (isExtraOperationPanel(spec.instrument)) toggleExtraOperationPanel(operationId, spec.instrument, true)
  if (spec.instrument === "board" || spec.panelId === "parts") toggleOperationPanel(operationId, "parts", true)
  if (spec.instrument === "days" || spec.panelId === "timeline") toggleOperationPanel(operationId, "timeline", true)
  if (spec.instrument === "places" || spec.panelId === "locations") toggleOperationPanel(operationId, "locations", true)
  if (spec.instrument === "prose" || spec.panelId === "plan") toggleOperationPanel(operationId, "plan", true)
  if (spec.instrument === "clock" || spec.panelId === "log") toggleOperationPanel(operationId, "log", true)
  if (spec.binding.grouping === "phases" || spec.panelId === "phases") toggleOperationPanel(operationId, "phases", true)
  if (spec.binding.grouping === "tasks" || spec.panelId === "tasks") toggleOperationPanel(operationId, "tasks", true)
}

function turnOff(operationId: string, title: string): void {
  const key = title.trim().toLowerCase()
  const house = HOUSE_OFF[key]
  if (house) toggleOperationPanel(operationId, house, false)
  if (isExtraOperationPanel(key)) toggleExtraOperationPanel(operationId, key as ExtraOperationPanelId, false)
}

function writeSpecs(operationId: string, specs: OperationPanelSpec[]): void {
  const store = useTaskStore.getState()
  const op = store.tasks.find((task) => task.id === operationId)
  if (!op) return
  store.updateTask({ ...op, attributes: { ...(op.attributes ?? {}), operationPanelSpecs: JSON.stringify(specs) } })
}

function operations(): { id: string }[] {
  return useTaskStore.getState().tasks.filter((task) => task.type === "operation" && !task.completed)
}

/** An operation to fill. Null when a retune has no hub to land on (nothing is written). */
function existingOperation(card: SetupCard): string | null {
  if (card.operationId && useTaskStore.getState().tasks.some((task) => task.id === card.operationId)) return card.operationId
  const exact = opsNamed(card.name).find((task) => itemTitle(task).toLowerCase() === card.name.toLowerCase())
  if (exact) return exact.id
  if (card.pack === "retune") {
    const all = operations()
    return all.length === 1 ? all[0]!.id : null
  }
  return null
}

/**
 * Write the card: the operation, its brief, panels, phases, to-dos, and waiting
 * notes. One undo step. Safe to run again: an operation and a row of the same
 * name are kept, not doubled.
 */
export function applyOperationSetup(card: SetupCard, _now = new Date()): { ok: boolean; message: string; undoLabel?: string; operationId?: string } {
  const existing = existingOperation(card)
  if (card.pack === "retune" && !existing) return { ok: false, message: "Name the operation first." }
  const label = `Operation setup: ${card.name}`
  try {
    let operationId = ""
    withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () =>
      runAsAction(label, () => {
        operationId =
          existing ??
          createOperation(card.name, { presetId: card.pack === "blank" ? "blank" : PACK_PRESET[card.pack as PackId] }).id
        if (card.pack !== "retune") {
          const preset = card.pack === "blank" ? "blank" : PACK_PRESET[card.pack]
          if (card.after.specs.some((spec) => spec.instrument !== "brief") || card.pack !== "blank") applyOperationPreset(operationId, preset)
        }
        for (const spec of card.after.specs) enableSpec(operationId, spec)
        if (card.edit?.kind === "off") turnOff(operationId, card.name)
        if (card.after.status) setOperationBrief(operationId, card.after.status)
        const stage = stageOf(card.after.status)
        if (stage) setStage(operationId, stage)
        for (const phase of card.after.phases) if (!titled(phase)) addPhase(operationId, phase)
        for (const todo of card.after.todos) if (!titled(todo)) addOperationListTask(operationId, todo)
        for (const line of card.after.waiting) setHomeNotes(operationId, `Waiting: ${line}`)
        writeSpecs(operationId, card.after.specs)
      }),
    )
    return { ok: true, message: `Set up ${card.name}. One undo takes it back.`, undoLabel: label, operationId }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not set that up." }
  }
}
