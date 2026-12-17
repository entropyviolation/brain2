/**
 * lib/record-summary/run.ts — One distilled account of a record, and a reply that edits it
 *
 * "Summarize Ada Lovelace" and the GRAPH tab's Summarize key both come here. The pack is everything Brain2
 * holds on that record; with LLM on, the prose model distills it. The next statement in chat is read as an
 * addition to that same record (a Graph card; nothing is saved until Accept).
 */
"use client"

import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { itemTitle } from "@/lib/item-utils"
import { itemNamed } from "@/lib/memory-graph/about"
import { allRelations } from "@/lib/relation-registry"
import { proposeAbout } from "@/lib/graph-bimby/run"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { ItemRecord } from "@/lib/types"
import { packRecord } from "./pack"

const TIMEOUT_MS = 90_000
const SCHEMA = { type: "object", properties: { summary: { type: "string", maxLength: 700 } }, required: ["summary"] }

const SYSTEM = `You distill one record from a person's second brain into the shortest true account of it.
Use only the DOSSIER. Nothing else is known.
Write plain prose they can read and then correct or add to. Speak to them as "you".
Most summarized possible: a few sentences, newest and most specific first, the things that matter.
No headings, bullets, labels, bold, or preamble. Do not say "based on", "the notes say", or "dossier".
Never invent a fact, a date, a feeling, or a plan. If the dossier is thin, one sentence on what is recorded.
JSON only: {"summary":"..."}`

export interface RecordSummary {
  text: string
  route: string
  itemId: string
}

const short = (model: string) => model.replace(/-instruct$/, "").replace(/^qwen3\.5:/, "q3.5 ").replace(/^qwen2\.5:/, "q2.5 ").replace(/^qwen3:/, "q3 ")

function world(item: ItemRecord) {
  const { tasks, lists } = useTaskStore.getState()
  return packRecord({
    item,
    items: tasks,
    lists,
    defs: allRelations().filter((d) => !d.archived),
    rules: useItemTypeStore.getState().relationRules,
    lines: useBimChatStore.getState().lines,
  })
}

function kept(raw: unknown): string | null {
  const said = typeof (raw as { summary?: unknown } | null)?.summary === "string" ? (raw as { summary: string }).summary : ""
  const text = said.replace(/\*\*/g, "").replace(/\s+/g, " ").trim()
  if (text.length < 24) return null
  if (/^\s*[-*•■\d]+[.)]?\s/m.test(text)) return null
  return text
}

async function distill(dossier: string, title: string): Promise<{ text: string; model: string } | null> {
  const crew = await chatCrew().catch(() => null)
  const model = crew ? (crew.prose[0] ?? crew.main) : null
  if (!model) return null
  const call = ollamaCall(model, AbortSignal.timeout(TIMEOUT_MS))
  const out = await call({ system: SYSTEM, user: `RECORD: ${title}\n\nDOSSIER:\n${dossier}`, schema: SCHEMA, maxTokens: 320, temperature: 0.2 }).catch(() => null)
  const text = kept(out)
  return text ? { text, model } : null
}

/** The summary of one record already in hand. */
export async function summarizeItem(item: ItemRecord, opts: { llm: boolean }): Promise<RecordSummary> {
  const packed = world(item)
  if (opts.llm) {
    const model = await distill(packed.dossier, packed.title).catch(() => null)
    if (model) return { text: model.text, route: `RECORD · summary · ${short(model.model)}`, itemId: item.id }
  }
  return { text: packed.fallback, route: "RECORD · summary · code", itemId: item.id }
}

/** The summary of the one record named, or null when none or several match. */
export async function summarizeNamed(name: string, opts: { llm: boolean }): Promise<RecordSummary | null> {
  const item = itemNamed(name, useTaskStore.getState().tasks)
  if (!item) return null
  return summarizeItem(item, opts)
}

/**
 * A statement about the record just summarized, as a Graph card of proposed changes.
 * Null when that record is gone.
 */
export async function editSummarized(itemId: string, text: string, now: Date, opts: { llm: boolean }): Promise<(RecordSummary & { reportId: string }) | null> {
  const item = useTaskStore.getState().tasks.find((t) => t.id === itemId)
  if (!item) return null
  const proposed = await proposeAbout(item, text.trim(), now, opts)
  return { text: proposed.text, route: `RECORD · edit · ${proposed.by}`, itemId: item.id, reportId: proposed.reportId }
}

export function summaryTitle(item: ItemRecord): string {
  return itemTitle(item) || "this"
}
