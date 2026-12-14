/**
 * lib/modas/self-image/place.ts — Code places a proposed self-claim (law 1)
 *
 * `placement` is pure: check the proposal, find the same claim if one exists, and say what to do. A repeat feeds
 * the old claim (new evidence, later `seenLast`) instead of writing a second one; this is Piaget's assimilate.
 * A claim you rejected stays a tombstone, and the same sentence is not written back. `placeClaim` applies the
 * answer through the item door: `addTask` for a new claim, `commitItemEdit` for a fed one.
 */
import { commitItemEdit } from "@/lib/commit-item-edit"
import { useItemTypeStore } from "@/lib/item-type-store"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { offLimitTopics } from "@/lib/correct/plan"
import { contentWords, touches } from "@/lib/correct/words"
import { checkClaim, claimFields, claimKey, evidenceLinks, readClaim, type ClaimItemLike, type ClaimProblem, type ClaimProposal, type SelfClaim } from "@/lib/modas/claim"
import { claimModaKey, SELF, type Moda } from "@/lib/modas/moda-type"
import { ensureSelfModa, currentModas } from "@/lib/modas/moda-run"

export type Placement =
  | { kind: "refused"; problems: ClaimProblem[] }
  | { kind: "tombstone"; id: string }
  | { kind: "new"; fields: ReturnType<typeof claimFields> }
  | { kind: "feed"; id: string; patch: { links: NonNullable<ClaimItemLike["links"]>; attributes: Record<string, unknown> } }
  | { kind: "same"; id: string }

const earlier = (a?: string, b?: string) => (!a ? b : !b ? a : a < b ? a : b)
const later = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b)

/**
 * `modas` turns on the moda checks (M2): a `modaId` that names no moda is refused, and a machine moda cannot be
 * evidence. A `modaId` naming the `self` moda is dropped, so self claims keep the key and shape they had before.
 */
export function placement(existing: readonly ClaimItemLike[], proposal: ClaimProposal, modas?: readonly Moda[]): Placement {
  if (proposal.modaId && modas && claimModaKey(proposal.modaId, modas) === SELF) proposal = { ...proposal, modaId: undefined }
  const problems = checkClaim(proposal, { modas })
  if (problems.length) return { kind: "refused", problems }
  // Readers stop reading a topic you put off limits (§11). Your own correction may still name it.
  if (proposal.by !== "corrected") {
    const claims = existing.map(readClaim).filter((c): c is SelfClaim => !!c)
    const said = `${proposal.title ?? ""} ${proposal.text}`
    if (offLimitTopics(claims).some((t) => touches(contentWords(t.topic), said))) return { kind: "refused", problems: ["off-limits"] }
  }
  const key = claimKey({ me: proposal.me, kind: proposal.kind, index: proposal.index ?? "always", text: proposal.text, modaId: proposal.modaId })
  for (const item of existing) {
    const claim = readClaim(item)
    if (!claim || claimKey(claim) !== key) continue
    if (claim.status === "rejected") return { kind: "tombstone", id: claim.id }
    const have = new Set((item.links ?? []).map((l) => `${l.relation}|${l.targetId}`))
    const added = evidenceLinks(proposal.supportedBy, proposal.refutedBy ?? []).filter((l) => !have.has(`${l.relation}|${l.targetId}`))
    const seenFirst = earlier(claim.seenFirst, proposal.seenFirst)
    const seenLast = later(claim.seenLast, proposal.seenLast)
    if (!added.length && seenFirst === claim.seenFirst && seenLast === claim.seenLast) return { kind: "same", id: claim.id }
    const attributes: Record<string, unknown> = { ...(item.attributes ?? {}) }
    if (seenFirst) attributes[CLAIM_ATTR.seenFirst] = seenFirst
    if (seenLast) attributes[CLAIM_ATTR.seenLast] = seenLast
    return { kind: "feed", id: claim.id, patch: { links: [...(item.links ?? []), ...added], attributes } }
  }
  return { kind: "new", fields: claimFields(proposal) }
}

export const SELF_IMAGE_WRITER: ItemWriteAttribution = { surface: "bim", name: "Self-image" }

let seq = 0

/** Check, dedupe, and write one proposal. Returns what was done; a refused proposal writes nothing. */
export function placeClaim(proposal: ClaimProposal, now = new Date(), attribution: ItemWriteAttribution = SELF_IMAGE_WRITER): Placement & { itemId?: string } {
  useItemTypeStore.getState().seedSelfImageTypes()
  ensureSelfModa(now)
  const tasks = useTaskStore.getState().tasks
  const answer = placement(
    tasks.filter((t) => t.type === CLAIM_TYPE_ID),
    proposal,
    currentModas(),
  )
  if (answer.kind === "feed") {
    commitItemEdit(answer.id, answer.patch, attribution, "derived", [...proposal.supportedBy, ...(proposal.refutedBy ?? [])])
    return { ...answer, itemId: answer.id }
  }
  if (answer.kind !== "new") return answer
  const text = proposal.text.trim()
  const id = `claim-${now.getTime()}-${(seq++).toString(36)}`
  const task: Task = {
    id,
    title: (proposal.title ?? "").trim() || text,
    description: text,
    type: CLAIM_TYPE_ID,
    stage: "list",
    estimatedDuration: 0,
    cognitiveLoad: 1,
    urgency: 1,
    importance: 1,
    dependencies: [],
    context: "@anywhere",
    entropy: 0,
    rewardValue: 0,
    completed: false,
    lists: [],
    allowPartialCompletion: false,
    minimumChunkSize: 0,
    createdAt: now,
    attributes: answer.fields.attributes,
    links: answer.fields.links,
  } as Task
  withItemWriteSource(attribution, () => useTaskStore.getState().addTask(task, attribution))
  return { ...answer, itemId: id }
}
