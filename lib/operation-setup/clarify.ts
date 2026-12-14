/**
 * lib/operation-setup/clarify.ts — At most three questions, and only ones that change a panel
 *
 * A question the dump already answered is skipped. A fourth question is dropped
 * until the person says to keep going. The lane asks them one at a time.
 */

import type { OperationInstrumentId } from "@/lib/operation-panel-spec"
import type { Heard, PackId, SetupAnswers, SetupChoice, StageOrder } from "./types"

export type QuestionId = "files" | "gifts" | "stages" | "vendors"

export interface SetupQuestion {
  id: QuestionId
  ask: string
  choices: SetupChoice[]
}

const FILES: SetupQuestion = {
  id: "files",
  ask: "Files to drop, or just notes?",
  choices: [
    { label: "Files", text: "files" },
    { label: "Notes", text: "notes" },
  ],
}

const GIFTS: SetupQuestion = {
  id: "gifts",
  ask: "People with gifts, or a plain list?",
  choices: [
    { label: "Gifts", text: "gifts" },
    { label: "Plain list", text: "plain" },
  ],
}

const STAGES: SetupQuestion = {
  id: "stages",
  ask: "Stages in order, any order, or no stages?",
  choices: [
    { label: "In order", text: "ordered" },
    { label: "Any order", text: "any" },
    { label: "No stages", text: "none" },
  ],
}

const VENDORS: SetupQuestion = {
  id: "vendors",
  ask: "One vendor list, or several?",
  choices: [
    { label: "One list", text: "one" },
    { label: "Several", text: "several" },
  ],
}

export function clarifyQuestions(
  text: string,
  heard: Heard,
  pack: PackId,
  instruments: readonly OperationInstrumentId[],
  answers: SetupAnswers = {},
): { questions: SetupQuestion[]; stopped: boolean } {
  const all: SetupQuestion[] = []
  const has = (id: OperationInstrumentId) => instruments.includes(id)
  if (has("library") && !answers.files && !heard.files && !heard.notes) all.push(FILES)
  const peopleMatter = pack === "gift" || has("people") || heard.people.length > 0 || heard.peopleMentioned
  if (peopleMatter && pack !== "gift" && !answers.gifts && !heard.gifts && (heard.people.length > 0 || heard.peopleMentioned)) {
    all.push(GIFTS)
  }
  if (has("board") && !answers.stages && !heard.stages) all.push(STAGES)
  if (has("shop") && !answers.vendors && heard.vendors.length === 0 && /\b(?:buy|shop|vendor|store)\b/i.test(text)) all.push(VENDORS)
  return { questions: all.slice(0, 3), stopped: all.length > 3 }
}

export function answerQuestion(id: QuestionId, text: string): SetupAnswers | null {
  const key = text.trim().toLowerCase()
  if (id === "files" && (key === "files" || key === "notes")) return { files: key }
  if (id === "gifts" && (key === "gifts" || key === "plain" || key === "plain list")) return { gifts: key === "plain list" ? "plain" : key }
  if (id === "stages" && (key === "ordered" || key === "any" || key === "none" || key === "in order" || key === "any order" || key === "no stages")) {
    const stages: StageOrder = key === "in order" ? "ordered" : key === "any order" ? "any" : key === "no stages" ? "none" : (key as StageOrder)
    return { stages }
  }
  if (id === "vendors" && (key === "one" || key === "several" || key === "one list")) return { vendors: key === "one list" ? "one" : key }
  return null
}
