/**
 * lib/correct/run.ts — The Correct BIMBY's lane body: a correction line becomes one card
 *
 * BIM chat's `self-correct` lane calls `tryCorrect`. A line that reads as a correction (`read.ts`) and touches a
 * claim that holds today (`plan.ts`) becomes a card in the Report store with one `claim` effect: every change listed
 * before → after in its reasons, and the kind, topic, and scope as fields you can change. Nothing is written until
 * Accept, and Accept is one undo step (`apply.ts`). A line that touches no claim is left to the other lanes, except
 * off-limits, which always gets its card: the topic itself is the change. Records a reader made from the claims
 * (`derivedRecords`) are listed as "Made from it" and get a recheck note on accept.
 */
"use client"

import { useReportStore } from "@/lib/report-bimby/store"
import { fieldValue, type Effect, type ReportPlan } from "@/lib/report-bimby/types"
import type { Applied } from "@/lib/report-bimby/apply"
import { CORRECTION_KINDS, type CorrectionKind } from "@/lib/modas/claim-type"
import { dayOf } from "@/lib/modas/claim"
import { applyCorrection, planCorrection } from "./apply"
import { readCorrection } from "./read"

export interface CorrectReply {
  text: string
  route: string
  reportId?: string
}

const SAYS: Record<CorrectionKind, string> = {
  wrong: "reads as wrong: it was never so. The claim is kept as a tombstone so it is not read back.",
  changed: "reads as changed: it was so, and is not now. The claim is closed today and kept in history; the reader that made it was right.",
  scoped: "reads as scoped: it holds only in a context.",
  "off-limits": "reads as off limits: readers stop reading this topic, and claims on it go private.",
}

/** The Stream address of the line you just sent, when it is in the open chat. */
async function addressOf(text: string): Promise<string | undefined> {
  try {
    const { useBimChatStore } = await import("@/lib/ingest/bim-chat")
    const lines = useBimChatStore.getState().lines
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i]!
      if (l.who === "you" && l.text.trim() === text.trim()) return `message:bim:${l.id}`
    }
  } catch {
    /* no chat store (Node) */
  }
  return undefined
}

let seq = 0

export async function tryCorrect(text: string, now: Date): Promise<CorrectReply | null> {
  const read = readCorrection(text)
  if (!read) return null
  const { changes, derived } = planCorrection(read, dayOf(now))
  const matched = changes.filter((c) => c.why === "matched")
  if (!matched.length && read.kind !== "off-limits") return null
  const address = await addressOf(text)
  const effect: Effect = {
    id: `correct-${now.getTime().toString(36)}-${++seq}`,
    kind: "claim",
    title: read.kind === "scoped" ? `Correct: "${read.topic}" holds ${read.scope}` : `Correct (${read.kind}): ${read.topic}`,
    reasoning: [
      `"${text.trim()}" ${SAYS[read.kind]}`,
      ...changes.map((c) => `${c.why === "stands-on" ? "Stands on it: " : ""}${c.before} → ${c.after}`),
      ...derived.map((c) => `Made from it: ${c.before} → ${c.after}`),
      ...(read.kind === "off-limits" && !matched.length ? ["No claim holds this topic yet; readers will not place one."] : []),
      "Your words are kept as a told claim. One Undo reverts the whole card.",
    ],
    evidence: address ? [address] : [],
    fields: [
      { key: "kind", label: "Kind", type: "select", value: read.kind, options: [...CORRECTION_KINDS] },
      { key: "topic", label: "Topic", type: "text", value: read.topic },
      { key: "scope", label: "Holds in", type: "text", value: read.scope ?? "" },
      { key: "said", label: "You said", type: "text", value: text.trim() },
    ],
    status: "pending",
    about: matched.map((c) => c.id),
    ...(address ? { ref: address } : {}),
  }
  const plan: ReportPlan = { id: `correct-${now.getTime().toString(36)}-${seq}`, text, at: now.toISOString(), trace: [`Correct BIMBY: ${read.kind}, topic "${read.topic}", ${matched.length} matched, ${changes.length - matched.length} standing on them, ${derived.length} records made from them.`], effects: [effect] }
  useReportStore.getState().put(plan)
  const n = changes.length
  return {
    text: `${n ? `${n} claim${n === 1 ? "" : "s"} would change` : "No claim holds this yet"}${derived.length ? `, and ${derived.length} record${derived.length === 1 ? "" : "s"} made from ${n === 1 ? "it" : "them"} would be marked to recheck` : ""}. This ${SAYS[read.kind]} Nothing is saved until you accept.`,
    route: `CORRECT · ${read.kind} · code`,
    reportId: plan.id,
  }
}

/** The Report card's accept for a `claim` effect: its fields as they are now. */
export function applyClaimEffect(effect: Effect, now = new Date()): Applied {
  const kind = fieldValue(effect, "kind") as CorrectionKind
  const done = applyCorrection(
    {
      kind,
      topic: fieldValue(effect, "topic"),
      scope: fieldValue(effect, "scope"),
      said: fieldValue(effect, "said"),
      ...(effect.ref ? { address: effect.ref } : {}),
      ...(effect.about?.length ? { ids: effect.about } : {}),
    },
    now,
  )
  return { ok: done.ok, message: done.message }
}
