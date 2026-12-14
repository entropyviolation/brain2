/**
 * lib/operation-setup/card.ts — One before → after description
 *
 * The card is what gets accepted. It lists panels, the brief, phases, to-dos,
 * and waiting. It does not write.
 */

import type { OperationPanelSpec } from "@/lib/operation-panel-spec"
import { PACK_LABEL, type PackId } from "./types"
import type { Fleshed } from "./flesh"

export interface SetupCard {
  name: string
  pack: PackId | "retune"
  said: string
  before: { panels: string[]; status: string }
  after: {
    panels: string[]
    specs: OperationPanelSpec[]
    status: string
    phases: string[]
    todos: string[]
    waiting: string[]
    vendors: string[]
    dates: string[]
  }
  /** Set when this card is a retune of a hub that already exists. */
  edit?: { kind: "add" | "rename" | "off"; detail: string }
  operationId?: string
}

const LOCKED_BEFORE = ["Home", "Docs", "BIMBY"]

function panelLine(spec: OperationPanelSpec): string {
  const bits = [spec.title]
  if (spec.binding.gifts) bits.push("gifts")
  if (spec.binding.fileKind) bits.push(spec.binding.fileKind)
  if (spec.binding.stageOrder) bits.push(spec.binding.stageOrder === "ordered" ? "in order" : spec.binding.stageOrder === "any" ? "any order" : "no stages")
  if (spec.binding.grouping && spec.instrument === "bound-list" && spec.title === "People") bits.push("plain list")
  return bits.length > 1 ? `${bits[0]} (${bits.slice(1).join(", ")})` : bits[0]!
}

export function describeCard(input: {
  name: string
  pack: PackId | "retune"
  said: string
  specs: OperationPanelSpec[]
  fleshed: Fleshed
  vendors?: string[]
  dates?: string[]
  beforePanels?: string[]
  beforeStatus?: string
  edit?: SetupCard["edit"]
  operationId?: string
}): { card: SetupCard; text: string } {
  const beforePanels = input.beforePanels?.length ? input.beforePanels : LOCKED_BEFORE
  const specs = input.specs.map((spec) => ({ ...spec, binding: { ...spec.binding } }))
  const card: SetupCard = {
    name: input.name,
    pack: input.pack,
    said: input.said.trim(),
    before: { panels: beforePanels, status: input.beforeStatus ?? "" },
    after: {
      panels: specs.map(panelLine),
      specs,
      status: input.fleshed.status,
      phases: input.fleshed.phases,
      todos: input.fleshed.todos,
      waiting: input.fleshed.waiting,
      vendors: input.vendors ?? [],
      dates: input.dates ?? [],
    },
    ...(input.edit ? { edit: input.edit } : {}),
    ...(input.operationId ? { operationId: input.operationId } : {}),
  }
  const lines = [
    input.pack === "retune" ? input.edit?.detail ?? "Retune" : `${PACK_LABEL[input.pack]} — ${input.name}`,
    `Before: ${beforePanels.join(", ")}${card.before.status ? `. ${card.before.status}` : ""}.`,
    `After: ${card.after.panels.join(", ") || "(no panels)"}.`,
  ]
  if (input.edit?.kind === "off") lines[2] = `After: ${input.edit.detail}.`
  if (card.after.status) lines.push(`Status: ${card.after.status}`)
  if (card.after.phases.length) lines.push(`Phases: ${card.after.phases.join("; ")}`)
  if (card.after.todos.length) lines.push(`To do: ${card.after.todos.join("; ")}`)
  if (card.after.waiting.length) lines.push(`Waiting: ${card.after.waiting.join("; ")}`)
  if (card.after.vendors.length) lines.push(`Vendors: ${card.after.vendors.join(", ")}`)
  if (card.after.dates.length) lines.push(`Dates: ${card.after.dates.join(", ")}`)
  lines.push("Nothing is saved until you accept.")
  return { card, text: lines.join("\n") }
}
