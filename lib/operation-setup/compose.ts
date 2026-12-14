/**
 * lib/operation-setup/compose.ts — Panel specs for a pack, tuned by what was heard
 *
 * Instruments come from `operationPackSpecs`. An id outside the closed set is
 * not a spec: the caller asks. Bindings only use fields the spec parser keeps.
 */

import {
  houseOperationPanelSpec,
  operationInstrumentId,
  operationPackSpecs,
  type OperationInstrumentId,
  type OperationPanelSpec,
} from "@/lib/operation-panel-spec"
import type { FileKind, Heard, PackId, SetupAnswers, SetupChoice } from "./types"
import { PACK_PRESET } from "./types"

const INSTRUMENT_CHOICES: SetupChoice[] = (
  ["brief", "bound-list", "library", "board", "people", "shop", "waiting", "deadlines", "days", "places", "prose", "clock", "docs", "chat", "queue"] as const
).map((id) => ({ label: id, text: id }))

export function unknownInstrumentQuestion(name: string): { ask: string; choices: SetupChoice[] } {
  return {
    ask: `${name} is not an instrument I can draw. Which of these should it be?`,
    choices: INSTRUMENT_CHOICES,
  }
}

/** A spec, or a question when the instrument id is not in the closed set. */
export function specOrAsk(instrument: string, title: string, binding: OperationPanelSpec["binding"] = {}):
  | { spec: OperationPanelSpec }
  | { ask: string; choices: SetupChoice[] } {
  const id = operationInstrumentId(instrument)
  if (!id) return unknownInstrumentQuestion(title || instrument)
  return { spec: { instrument: id, title: title.trim() || id, binding } }
}

function withBinding(spec: OperationPanelSpec, binding: OperationPanelSpec["binding"]): OperationPanelSpec {
  return { ...spec, binding: { ...spec.binding, ...binding } }
}

function libraryTitle(heard: Heard, fallback: string): string {
  if (heard.fileKind === "audio") return "Demos"
  if (heard.fileKind === "image") return fallback === "Library" ? "Photos" : fallback
  return fallback
}

/**
 * Specs for the pack, then the answers that change a binding. Travel on a
 * bureaucracy pack adds Days and Places. Notes instead of files drops Library.
 */
export function compose(pack: PackId, heard: Heard, answers: SetupAnswers = {}): OperationPanelSpec[] {
  const base = operationPackSpecs(PACK_PRESET[pack]) ?? []
  let specs = base.map((spec) => ({ ...spec, binding: { ...spec.binding } }))
  if (answers.files === "notes") specs = specs.filter((spec) => spec.instrument !== "library")
  const kind: FileKind | null = answers.files === "files" ? heard.fileKind ?? "file" : heard.fileKind
  if (kind) {
    const title = libraryTitle(heard, "Library")
    const found = specs.find((spec) => spec.instrument === "library")
    if (found) {
      found.title = found.title === "Library" || found.title === "Research" ? title === "Demos" || title === "Photos" ? title : found.title : found.title
      if (heard.fileKind === "audio") found.title = "Demos"
      found.binding = { ...found.binding, fileKind: kind }
    } else if (answers.files === "files") {
      specs.push({ instrument: "library", title, binding: { fileKind: kind } })
    }
  }
  if (answers.gifts === "plain") {
    specs = specs.map((spec) =>
      spec.instrument === "people"
        ? { instrument: "bound-list" as const, title: "People", binding: { grouping: "people", gifts: false } }
        : spec,
    )
  } else if (answers.gifts === "gifts" || pack === "gift") {
    specs = specs.map((spec) => (spec.instrument === "people" ? withBinding(spec, { gifts: true }) : spec))
  }
  const stages = answers.stages ?? heard.stages
  if (stages) {
    specs = specs.map((spec) => (spec.instrument === "board" ? withBinding(spec, { stageOrder: stages }) : spec))
  }
  if (pack === "bureaucracy" && heard.travel) {
    for (const id of ["timeline", "locations"] as const) {
      if (!specs.some((spec) => spec.panelId === id)) specs.push(houseOperationPanelSpec(id))
    }
  }
  return specs
}

export function instrumentsOf(specs: readonly OperationPanelSpec[]): OperationInstrumentId[] {
  return specs.map((spec) => spec.instrument)
}
