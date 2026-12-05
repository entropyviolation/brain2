/**
 * lib/agents/adapters/notes-bimby.ts — The Notes BIMBY, seen as a Blueprint
 *
 * One built pipeline, "Keep a paste and answer from it": READ (code) → KEEP (code) → FIND (code) → ANSWER (local
 * model, or code) → ATTACH (code). Code: `lib/notes-bimby/`. It runs in BIM chat (lanes `notes` and `notes-ask`).
 * The answer is the Doc Ask BIMBY's (`lib/doc-ask-bimby/`), run on the kept doc.
 */

import type { Blueprint, NamedPipeline, PipelineStage } from "../blueprint"

export const NOTES_BIMBY_ID = "notes-bimby"

export const NOTES_BIMBY_STAGES: PipelineStage[] = [
  { id: "read", label: "Read", cost: "code", does: "Reads a pasted page (several lines, a list or a code block, written to “you”), “remember this:” with a paste, “attach that to …”, “what notes have I kept?” and “forget the note about …”." },
  { id: "keep", label: "Keep", cost: "code", does: "Keeps the paste word for word as a doc in Docs → BIM NOTES, titled by the question it answers. Nothing is logged or tracked from it." },
  { id: "find", label: "Find", cost: "code", does: "Scores each kept note on the question's topic words (stems, a few same-meaning words); a cold question needs two words and half of them." },
  { id: "answer", label: "Answer", cost: "local-model", does: "The Doc Ask BIMBY answers from the note's paragraphs with the main chat model, or gives the best paragraphs in code. The note and the paragraphs used go in the fold." },
  { id: "attach", label: "Attach", cost: "code", does: "Links the doc to an item (`about`) and puts the note on the item's Notes log." },
]

export const NOTES_BIMBY_PIPELINES: NamedPipeline[] = [
  { id: "keep-and-answer", name: "Keep a paste and answer from it", does: "Keeps what you paste as a doc and answers questions about it later, in your words, from its own paragraphs.", status: "built", stages: NOTES_BIMBY_STAGES, asTool: "answer-from-notes" },
  { id: "all-docs", name: "Answer from every doc", does: "Finds the answer in any doc in Docs, not only kept notes.", status: "planned", stages: [] },
]

export function notesBimbyBlueprint(): Blueprint {
  return {
    id: NOTES_BIMBY_ID,
    name: "Notes BIMBY",
    owner: "house",
    rev: "1",
    purpose: "Remembers pages you paste into BIM chat (an answer from another chat, a how-to), answers questions about them later, and attaches them to items.",
    senses: ["message"],
    memory: { reads: ["semantic"], writes: ["semantic"] },
    tools: [{ name: "answer-from-notes", writes: false }],
    skills: [],
    models: { ladders: {}, pinned: {}, localOnly: true },
    limits: {},
    door: { proposes: [], surface: "bim-chat" },
    checks: [],
    mind: { kind: "pipeline", stages: NOTES_BIMBY_STAGES, pipelines: NOTES_BIMBY_PIPELINES },
  }
}
