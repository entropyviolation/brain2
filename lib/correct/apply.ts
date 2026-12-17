/**
 * lib/correct/apply.ts — Apply a correction through the write door, as one undo step
 *
 * `docs/BRAIN_MODEL_PLAN.md` §11 steps 4–5. The changes are worked out again at accept time from the card's fields
 * (you may have changed the kind, topic, or scope), then written with `commitItemEdit` inside one `runAsAction`, so
 * one Undo reverts the card. The line you said is kept as a told Self-claim (`by: corrected`, `held`) that names the
 * claims it changed; an off-limits one carries the topic, which `placeClaim` then refuses to readers.
 *
 * Holds: a tombstone is never written back (`placement`), and a closed claim feeds no present answer. Records a
 * reader made from a changed claim (`derivedRecords`) get their `recheck` note last, in the same undo step, with the
 * told correction among their reasons, so the ledger says which correction reached them.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import { CLAIM_ATTR, CLAIM_TYPE_ID, CORRECTION_KINDS, type CorrectionKind } from "@/lib/modas/claim-type"
import { dayOf, readClaim, type SelfClaim } from "@/lib/modas/claim"
import { placeClaim } from "@/lib/modas/self-image/place"
import { allItemActivity } from "@/lib/item-activity"
import { correctionChanges, derivedRecords, type ClaimChange, type ReasonLedger, type RecordLike } from "./plan"
import { contentWords } from "./words"
import { recordOutcome, type Decision } from "@/lib/modas/learning/outcome"

export const CORRECT_WRITER: ItemWriteAttribution = { surface: "bim", name: "Correct BIMBY" }

export function liveClaims(): SelfClaim[] {
  return useTaskStore
    .getState()
    .tasks.filter((t) => t.type === CLAIM_TYPE_ID)
    .map(readClaim)
    .filter((c): c is SelfClaim => !!c)
}

/** Claim changes and the records made from them, worked out on today's vault. */
export function planCorrection(read: Parameters<typeof correctionChanges>[0], today: string, ids?: readonly string[]): { claims: SelfClaim[]; changes: ClaimChange[]; derived: ClaimChange[] } {
  const claims = liveClaims()
  const changes = correctionChanges(read, claims, today, ids)
  const derived = derivedRecords(changes, useTaskStore.getState().tasks as RecordLike[], allItemActivity() as ReasonLedger, claims, read.kind, today)
  return { claims, changes, derived }
}

export interface CorrectionInput {
  kind: CorrectionKind
  topic: string
  scope?: string
  /** What you said, kept as a told claim. Omitted for a key tap. */
  said?: string
  /** The Stream address of the line said (`message:bim:<id>`). */
  address?: string
  /** Claims to correct. Omitted: match the topic's words now. Off-limits always matches by words. */
  ids?: readonly string[]
}

export interface CorrectionDone {
  ok: boolean
  /** Claims, then the records made from them (`why: "derived"`). */
  changes: ClaimChange[]
  /** The told claim that keeps what you said. */
  saidId?: string
  message: string
}

function writeChanges(changes: readonly ClaimChange[], derivedFrom: readonly string[]): void {
  const tasks = useTaskStore.getState().tasks
  for (const ch of changes) {
    const item = tasks.find((t) => t.id === ch.id)
    if (!item) continue
    const attributes: Record<string, unknown> = { ...(item.attributes ?? {}), ...ch.set }
    // A recheck note goes when the claim is held again; a dependent gets a fresh one.
    commitItemEdit(ch.id, { attributes }, CORRECT_WRITER, "recorded", derivedFrom)
  }
}

/** Count a decision on the sensors the claim needed (M6). Only the rows it supports; never throws. */
export function countClaimOutcome(claim: SelfClaim | undefined, decision: Decision): void {
  if (!claim) return
  const addresses = claim.evidence.filter((l) => l.relation === "supported-by").map((l) => l.targetId)
  recordOutcome({ addresses, decision, modaId: claim.modaId, viaSensors: claim.viaSensors ?? [] })
}

/** Work out and apply one correction. Never throws. */
export function applyCorrection(input: CorrectionInput, now = new Date()): CorrectionDone {
  try {
    if (!(CORRECTION_KINDS as readonly string[]).includes(input.kind)) return { ok: false, changes: [], message: `Unknown correction "${input.kind}".` }
    const today = dayOf(now)
    const topic = input.topic.trim()
    const read = { kind: input.kind, topic, words: contentWords(topic), ...(input.scope?.trim() ? { scope: input.scope.trim() } : {}) }
    if (input.kind === "scoped" && !read.scope) return { ok: false, changes: [], message: "A scoped correction needs the context it holds in." }
    const ids = input.kind === "off-limits" || !input.ids?.length ? undefined : input.ids
    const { claims, changes, derived } = planCorrection(read, today, ids)
    if (!changes.length && input.kind !== "off-limits") return { ok: true, changes, message: "Nothing to change: no claim that holds today matches." }
    const reasons = input.address ? [input.address] : changes.filter((c) => c.why === "matched").map((c) => c.id)
    let saidId: string | undefined
    runAsAction(`Correct: ${input.kind} ${topic}`, () => {
      writeChanges(changes, reasons)
      placeSaid()
      // Last, so each mark comes after the correction it follows from, and names it.
      writeChanges(derived, saidId ? [...reasons, saidId] : reasons)
    })
    function placeSaid() {
      if (!input.said?.trim()) return
      const matched = changes.filter((c) => c.why === "matched")
      const me = claims.find((c) => c.id === matched[0]?.id)?.me ?? "spiritual"
      const placed = placeClaim(
        {
          title: `Corrected (${input.kind}): ${topic}`,
          text: input.said.trim(),
          me,
          kind: input.kind === "off-limits" ? "values" : "pattern",
          order: "said",
          by: "corrected",
          supportedBy: reasons.length ? reasons : [`correct:${topic}`],
          seenFirst: today,
          seenLast: today,
        },
        now,
        CORRECT_WRITER,
      )
      saidId = placed.itemId
      if (!saidId) return
      const item = useTaskStore.getState().tasks.find((t) => t.id === saidId)
      const set: Record<string, unknown> = { [CLAIM_ATTR.correction]: input.kind, [CLAIM_ATTR.status]: "held", [CLAIM_ATTR.corrects]: matched.map((c) => c.id) }
      if (input.kind === "off-limits") set[CLAIM_ATTR.offTopic] = topic
      if (read.scope) set[CLAIM_ATTR.etc] = `holds ${read.scope}`
      commitItemEdit(saidId, { attributes: { ...(item?.attributes ?? {}), ...set } }, CORRECT_WRITER, "recorded", reasons)
    }
    // A `wrong` correction is a miss on the sensors the matched claims needed; changed and scoped are not (M6).
    if (input.kind === "wrong") for (const c of changes.filter((c) => c.why === "matched")) countClaimOutcome(claims.find((x) => x.id === c.id), "wrong")
    const n = changes.length
    const off = input.kind === "off-limits" ? ` Readers stop reading "${topic}".` : ""
    const made = derived.length ? ` ${derived.length} record${derived.length === 1 ? "" : "s"} made from ${n === 1 ? "it" : "them"} marked to recheck.` : ""
    return { ok: true, changes: [...changes, ...derived], ...(saidId ? { saidId } : {}), message: `${n} claim${n === 1 ? "" : "s"} changed.${made}${off}` }
  } catch (e) {
    return { ok: false, changes: [], message: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * The one-tap form (§11): Right holds a claim (proposed → held, recheck cleared); Wrong makes it a tombstone and
 * sends what stands on it back to proposed. One undo step each.
 */
export function markClaim(id: string, mark: "right" | "wrong", now = new Date()): CorrectionDone {
  const claim = liveClaims().find((c) => c.id === id)
  if (!claim) return { ok: false, changes: [], message: "No such claim." }
  if (mark === "wrong") return applyCorrection({ kind: "wrong", topic: claim.title, ids: [id] }, now)
  const item = useTaskStore.getState().tasks.find((t) => t.id === id)
  if (!item) return { ok: false, changes: [], message: "No such claim." }
  const attributes: Record<string, unknown> = { ...(item.attributes ?? {}), [CLAIM_ATTR.status]: "held" }
  delete attributes[CLAIM_ATTR.recheck]
  runAsAction(`Right: ${claim.title}`, () => commitItemEdit(id, { attributes }, CORRECT_WRITER, "recorded", [id]))
  countClaimOutcome(claim, "right")
  return { ok: true, changes: [], message: "Held." }
}

/** Turn reading back on for an off-limits topic: the correction that set it becomes a tombstone. One undo step. */
export function liftOffLimits(correctionId: string): boolean {
  const item = useTaskStore.getState().tasks.find((t) => t.id === correctionId)
  if (!item) return false
  runAsAction("Correct: read again", () => commitItemEdit(correctionId, { attributes: { ...(item.attributes ?? {}), [CLAIM_ATTR.status]: "rejected" } }, CORRECT_WRITER, "recorded", [correctionId]))
  return true
}
